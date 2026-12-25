// The ranker: "which card do I use right here?"
import { idx, catChain, catLabel, merchantById, getData } from './data.js';
import { walletCards, allCards } from './catalog.js';
import { quarterKey, toDate } from './dates.js';
import { resolve } from './parse.js';
import { benefitsFor } from './benefits.js';
import { money, cents, num, rateLabel, rateShort, isCashProgram, perPeriod, periodLabel } from './format.js';

const EPS = 1e-9;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// How each category reads in a sentence.
const CAT_PHRASE = {
  dining: 'at restaurants', groceries: 'on groceries', gas: 'on gas', ev_charging: 'on EV charging', travel: 'on travel',
  flights: 'on flights', hotels: 'on hotels', car_rental: 'on rental cars', transit: 'on transit and parking',
  rideshare: 'on rides like Uber and Lyft', streaming: 'on streaming', drugstores: 'at drugstores', online_retail: 'on online shopping',
  wholesale: 'at warehouse clubs', home_improvement: 'at home improvement stores', entertainment: 'on entertainment',
  phone_internet: 'on phone and internet bills', utilities: 'on utilities', department_stores: 'at department stores',
  fitness: 'at gyms', other: 'on everything',
};
const CAT_NOUN = {
  dining: 'dining', groceries: 'groceries', gas: 'gas', ev_charging: 'EV charging', travel: 'travel', flights: 'a flight',
  hotels: 'a hotel', car_rental: 'a car rental', transit: 'transit', rideshare: 'a ride', streaming: 'streaming',
  drugstores: 'a drugstore', online_retail: 'online shopping', wholesale: 'a warehouse club', home_improvement: 'home improvement',
  entertainment: 'entertainment', phone_internet: 'a phone/internet bill', utilities: 'a utility bill',
  department_stores: 'a department store', fitness: 'fitness', other: 'a regular purchase',
};
// Bare topic words for sentences like "dining is your top category" / "Starbucks counts as dining".
const TOPIC = {
  dining: 'dining', groceries: 'groceries', gas: 'gas', ev_charging: 'EV charging', travel: 'travel', flights: 'flights',
  hotels: 'hotels', car_rental: 'car rentals', transit: 'transit', rideshare: 'rideshare', streaming: 'streaming',
  drugstores: 'drugstores', online_retail: 'online shopping', wholesale: 'warehouse clubs', home_improvement: 'home improvement',
  entertainment: 'entertainment', phone_internet: 'phone & internet', utilities: 'utilities', department_stores: 'department stores',
  fitness: 'fitness', other: 'everyday spending',
};
export const catPhrase = c => CAT_PHRASE[c] || `on ${catLabel(c).toLowerCase()}`;
const catNoun = c => CAT_NOUN[c] || catLabel(c).toLowerCase();
export const topic = c => TOPIC[c] || catLabel(c).toLowerCase();

const PORTAL_NAME = { amex: 'Amex Travel', chase: 'Chase Travel', capitalone: 'Capital One Travel', citi: 'Citi Travel', bilt: 'Bilt Travel', usbank: 'U.S. Bank Travel', wellsfargo: 'Wells Fargo travel', bankofamerica: 'Bank of America Travel Center', discover: 'the Discover travel portal' };
export function issuerKey(issuer) {
  const s = String(issuer || '').toLowerCase().replace(/[^a-z]/g, '');
  if (s.includes('americanexpress') || s === 'amex') return 'amex';
  if (s.includes('chase')) return 'chase';
  if (s.includes('capitalone')) return 'capitalone';
  if (s.includes('citi')) return 'citi';
  if (s.includes('bilt')) return 'bilt';
  if (s.includes('usbank')) return 'usbank';
  if (s.includes('wellsfargo')) return 'wellsfargo';
  if (s.includes('bankofamerica')) return 'bankofamerica';
  return s;
}
const portalName = card => PORTAL_NAME[issuerKey(card.issuer)] || `${card.issuer || 'the card'}'s travel site`;
const NETWORK = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover' };
const listJoin = arr => arr.length <= 1 ? (arr[0] || '') : arr.slice(0, -1).join(', ') + (arr.length > 2 ? ',' : '') + ' and ' + arr[arr.length - 1];

const asArr = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
function normCap(cap, defPeriod = 'year') {
  if (cap == null) return null;
  if (typeof cap === 'number') return { amount: cap, period: defPeriod };
  if (typeof cap === 'object' && Number(cap.amount) > 0) return { amount: Number(cap.amount), period: cap.period || defPeriod, appliesTo: cap.appliesTo };
  return null;
}

/** Program, unit and cents-per-point for a card under the user's settings. */
export function valuation(card, state) {
  const P = idx().programs;
  const program = P[card.program] || null;
  const cash = isCashProgram(card.program) || card.program === 'CASH' || (!program && card.cashBack);
  const s = (state && state.settings) || {};
  if (cash) return { program, unit: '%', cpp: 1 };
  let cpp = s.valuation === 'travel' ? (program && program.travelCpp) : (program && program.cashCpp);
  if (card.cpp != null && !program) cpp = Number(card.cpp);
  const override = s.cpp && s.cpp[card.program];
  if (override != null && Number(override) > 0) cpp = Number(override);
  if (!(cpp > 0)) cpp = Number(card.cpp) > 0 ? Number(card.cpp) : 1;
  return { program, unit: 'x', cpp };
}

// ---------- synthesized rules: rotating, chooseCategory, topCategory ----------
function rotatingInfo(card, item, date) {
  if (!card.rotating) return null;
  const I = idx();
  const R = I.rotating[card.rotating];
  const qk = quarterKey(date);
  const override = item && item.rotatingOverride && item.rotatingOverride[qk];
  const Q = R && R.quarters && R.quarters[qk];
  let cats = [], merchants = [], known = false, label = '';
  if (Array.isArray(override) && override.length) {
    for (const x of override) (I.merchById[x] && !I.catById[x] ? merchants : cats).push(x);
    known = true; label = 'your categories';
  } else if (Q && Q.known !== false && (asArr(Q.cats).length || asArr(Q.merchants).length)) {
    cats = asArr(Q.cats); merchants = asArr(Q.merchants); known = true; label = Q.label || '';
  }
  const rate = Number((Q && Q.rate) || (R && R.rate) || 5);
  const cap = normCap((Q && Q.cap) || (R && R.cap), (Q && Q.capPeriod) || (R && R.capPeriod) || 'quarter');
  const activation = !!(R && R.activation);
  const exclude = asArr(Q && Q.excludeMerchants).concat(asArr(R && R.excludeMerchants));
  const stack = !!((Q && (Q.stack || Q.stacks)) || (R && (R.stack || R.stacks)));
  // Activation: an explicit "no" turns the bonus off; once the deadline passes, the bonus counts only if the user confirmed it.
  const activateBy = (Q && Q.activateBy) || null;
  const confirmed = item && item.activated ? item.activated[qk] : undefined;
  const pastDeadline = !!(activateBy && date > toDate(activateBy));
  const inactive = activation && (confirmed === false || (pastDeadline && confirmed !== true));
  return { qk, known, cats, merchants, rate, cap, activation, label, exclude, stack, activateBy, confirmed, pastDeadline, inactive, name: (R && R.name) || '' };
}

function choiceList(item, i) {
  if (!item) return [];
  if (Array.isArray(item.choices) && item.choices[i] != null && item.choices[i] !== '') return asArr(item.choices[i]).filter(Boolean);
  if (i === 0) return asArr(item.choice).filter(Boolean);
  if (i === 1) return asArr(item.choice2).filter(Boolean);
  return [];
}

/** The user-pickable bonus-category groups on a card, for the Wallet "choose category" control.
 *  [{ index, key:'choice'|'choice2'|..., type:'choose'|'top', options, rate, picks, cap, note, default, current:[...] }] */
export function choiceGroups(card, item) {
  const out = [];
  const groups = [...asArr(card.chooseCategory), ...asArr(card.chooseCategory2)];
  groups.forEach((g, i) => {
    if (!g || !g.options) return;
    out.push({ index: i, key: `choices.${i}`, type: 'choose', options: g.options, rate: g.rate,
      picks: g.picks || g.count || 1, cap: normCap(g.cap, 'quarter'), note: g.note || '', default: g.default || null, current: choiceList(item, i) });
  });
  if (card.topCategory && card.topCategory.options) {
    const t = card.topCategory;
    out.push({ index: 0, key: 'choices.0', type: 'top', options: t.options, rate: t.rate, picks: 1, cap: normCap(t.cap, 'month'), note: t.note || '', default: null, current: choiceList(item, 0) });
  }
  return out;
}

const expandCovers = (g, picks) => [...new Set(picks.flatMap(p => [p, ...asArr(g.alsoCovers && g.alsoCovers[p])]))];

function synthRules(card, item, date) {
  const rules = [];
  const rot = rotatingInfo(card, item, date);
  if (rot && rot.known && !rot.inactive) {
    if (rot.cats.length) rules.push({ cats: rot.cats, rate: rot.rate, cap: rot.cap, after: 1, exclude: rot.exclude, _src: 'rotating', _stack: rot.stack });
    if (rot.merchants.length) rules.push({ merchants: rot.merchants, rate: rot.rate, cap: rot.cap, after: 1, exclude: rot.exclude, _src: 'rotating', _stack: rot.stack });
  }
  [...asArr(card.chooseCategory), ...asArr(card.chooseCategory2)].forEach((g, i) => {
    if (!g || !g.options) return;
    let picks = choiceList(item, i).filter(c => g.options.includes(c));
    let assumedDefault = false;
    if (!picks.length && g.default && g.options.includes(g.default)) { picks = [g.default]; assumedDefault = true; }
    picks = picks.slice(0, g.picks || g.count || picks.length);
    if (picks.length) rules.push({ cats: expandCovers(g, picks), rate: g.rate, cap: normCap(g.cap, 'quarter'), after: g.after, _src: 'choice', _picks: picks, _group: g, _assumedDefault: assumedDefault });
  });
  const tc = card.topCategory;
  if (tc && tc.options) {
    const picks = choiceList(item, 0).filter(c => tc.options.includes(c));
    if (picks.length) rules.push({ cats: expandCovers(tc, picks.slice(0, 1)), rate: tc.rate, cap: normCap(tc.cap, 'month'), after: tc.after, _src: 'top' });
    else rules.push({ cats: tc.options, rate: tc.rate, cap: normCap(tc.cap, 'month'), after: tc.after, _src: 'top', _assumed: true });
  }
  return { rules, rot };
}

// ---------- matching ----------
function ruleCats(r) { return r.cats ? asArr(r.cats) : r.cat ? [r.cat] : []; }

/** Specificity level of a rule for this query: 0 merchant, 1 exact category, 2 parent, … ; null = no match. */
function ruleLevel(r, merchantId, chain) {
  const excl = asArr(r.exclude).concat(asArr(r.excludeMerchants));
  if (merchantId && excl.includes(merchantId)) return null;
  if (r.merchants && asArr(r.merchants).length) return merchantId && asArr(r.merchants).includes(merchantId) ? 0 : null;
  const cs = ruleCats(r);
  let best = null;
  for (const c of cs) {
    const i = chain.indexOf(c);
    if (i >= 0 && (best === null || i + 1 < best)) best = i + 1;
  }
  return best;
}

const REQ = { prime: 'prime', apple_pay: 'applePay', applepay: 'applePay' };
function requirementCheck(r, settings) {
  const reqs = asArr(r.requires);
  const unmet = [], unknown = [];
  for (const q of reqs) {
    const key = REQ[q];
    if (key) { if (!settings[key]) unmet.push(q); }
    else unknown.push(q);
  }
  return { ok: unmet.length === 0, unmet, unknown };
}

function portalAllowed(card, q) {
  if (!q.portal) return false;
  const iss = q.portalIssuer || (typeof q.portal === 'string' ? q.portal : null);
  return !iss || issuerKey(card.issuer) === iss;
}

const REQ_TEXT = {
  prime: { tip: 'if you have Amazon Prime (turn on Prime in More)', caveat: 'Needs an Amazon Prime membership' },
  apple_pay: { tip: 'if you pay with Apple Pay', caveat: 'Only when you pay with Apple Pay' },
};
function prettyReq(q) {
  return ({ activation: 'You need to activate this bonus', enroll: 'You need to enroll first', boa_preferred: 'Needs Bank of America Preferred Rewards', preferred_rewards: 'Needs Bank of America Preferred Rewards' })[q]
    || `Needs: ${String(q).replace(/_/g, ' ')}`;
}

/** Score one card for a query. Exported for the importer and wallet-gap analysis. */
export function scoreCard(card, item, q, state) {
  const settings = (state && state.settings) || {};
  const date = toDate(q.date);
  const m = merchantById(q.merchantId);
  const merchantId = m ? m.id : (q.merchantId || null);
  const category = q.category || (m && m.cat) || 'other';
  const chain = catChain(category);
  const { program, unit, cpp } = valuation(card, state);
  const caveats = [], tips = [];
  let needsSetup = null;

  const { rules: synth, rot } = synthRules(card, item, date);
  const all = [...(card.earn || []).map(r => ({ ...r, _src: 'earn' })), ...synth];

  // classify each rule
  let chosen = null, chosenLevel = Infinity;
  const blocked = []; // matched but ineligible (portal / requirement) → tips
  const eligible = [];
  for (const r of all) {
    if (!(Number(r.rate) > 0)) continue;
    const level = ruleLevel(r, merchantId, chain);
    if (level == null) continue;
    const req = requirementCheck(r, settings);
    const isPortal = r.via === 'portal';
    if (isPortal && !portalAllowed(card, q)) { blocked.push({ r, level, why: 'portal' }); continue; }
    if (!req.ok) { blocked.push({ r, level, why: 'req', req }); continue; }
    eligible.push({ r, level, req });
  }
  // stacking rotating bonus ("5% + the card's 3% dining = 7%"): add the card's own bonus above 1x
  for (const e of eligible) {
    if (e.r._src !== 'rotating' || !e.r._stack) continue;
    const own = eligible.filter(o => o.r._src === 'earn' && o.r.via !== 'portal' && o.level <= e.level && !ruleCats(o.r).includes('other'))
      .reduce((mx, o) => Math.max(mx, Number(o.r.rate)), 1);
    if (own > 1) e.r = { ...e.r, rate: Number(e.r.rate) + own - 1, after: own, _stacked: own };
  }
  // most specific level wins; within a level, highest rate
  for (const e of eligible) {
    if (e.level < chosenLevel || (e.level === chosenLevel && Number(e.r.rate) > Number(chosen.r.rate) + EPS)) { chosen = e; chosenLevel = e.level; }
  }
  if (!chosen) chosen = { r: { cat: 'other', rate: 1, _src: 'implicit' }, level: chain.length, req: { unknown: [] } };
  const rule = chosen.r;
  const rate = Number(rule.rate);
  const cpd = unit === '%' ? rate : rate * cpp;

  // matchedBy
  let matchedBy;
  if (rule._src === 'rotating') matchedBy = 'rotating';
  else if (rule._src === 'choice') matchedBy = 'choice';
  else if (rule._src === 'top') matchedBy = 'top';
  else if (rule.via === 'portal') matchedBy = 'portal';
  else if (chosen.level === 0) matchedBy = 'merchant';
  else if (rule._src === 'implicit' || ruleCats(rule).includes('other') && chosen.level === chain.length) matchedBy = 'base';
  else if (chosen.level === 1) matchedBy = 'category';
  else matchedBy = 'parent';

  // value for amount (with cap blending)
  let cap = normCap(rule.cap, rule._src === 'rotating' ? 'quarter' : 'year');
  if (cap && cap.appliesTo && !chain.includes(cap.appliesTo)) cap = null;
  const afterRate = rule.after != null ? Number(rule.after) : 1;
  let value;
  const amount = Number(q.amount);
  if (amount > 0) {
    let pts;
    if (cap && amount > cap.amount) pts = cap.amount * rate + (amount - cap.amount) * afterRate;
    else pts = amount * rate;
    value = Math.round((unit === '%' ? pts : pts * cpp)) / 100;
  }

  // caveats
  const rs = r => unit === '%' ? `${num(r)}%` : `${num(r)}x`;
  if (cap) {
    const per = rule._src === 'rotating' ? 'this quarter' : perPeriod(cap.period) || 'a year';
    const group = rule.capGroup || (rule._group && rule._group.capGroup);
    let shared = '';
    if (group) {
      const names = [];
      const thisCats = new Set(ruleCats(rule));
      for (const o of [...(card.earn || []), ...[...asArr(card.chooseCategory), ...asArr(card.chooseCategory2)].map(g => ({ ...g, cats: g.options }))]) {
        if (o === rule || o.capGroup !== group) continue;
        if (o.merchants && asArr(o.merchants).length) { for (const mid of asArr(o.merchants)) { const mm = merchantById(mid); if (mm && mid !== merchantId) names.push(mm.name); } continue; }
        for (const c of (o.options ? (rule._src === 'choice' ? [] : ['your chosen category']) : ruleCats(o))) if (!thisCats.has(c)) names.push(TOPIC[c] || c);
      }
      const uniq = [...new Set(names)].filter(n => n !== topic(category));
      if (uniq.length) shared = ` (one limit shared with ${listJoin(uniq.slice(0, 4))})`;
    }
    caveats.push(`${rs(rate)} only on the first ${money(cap.amount)} ${rule._src === 'rotating' ? 'you spend in bonus categories ' + per : 'you spend ' + per}${shared}, then ${rs(afterRate)}`);
  }
  if (rule._src === 'rotating' && rot && rot.activation && rot.confirmed !== true && !(item && item.rotatingOverride && item.rotatingOverride[rot.qk])) {
    const by = rot.activateBy ? toDate(rot.activateBy) : null;
    const byText = by ? `${MONTHS[by.getMonth()]} ${by.getDate()}` : '';
    if (by && date > by) caveats.push(`Only if you activated this quarter's bonus in the ${card.issuer || 'card'} app by ${byText}`);
    else caveats.push(`Activate this quarter's bonus in the ${card.issuer || 'card'} app${byText ? ` by ${byText}` : ''} if you haven't`);
  }
  if (rule._src === 'top' && rule._assumed) {
    caveats.push(`${rs(rate)} only if ${topic(category)} is your top spending category this billing cycle${cap ? ` (first ${money(cap.amount)})` : ''} — set your usual category on this card in Wallet`);
    needsSetup = { type: 'choice', cardId: card.id };
  }
  if (rule._src === 'choice' && rule._assumedDefault) {
    caveats.push(`Assuming your bonus category is still ${topic(rule._picks[0])} (the default) — change it in Wallet`);
  }
  for (const u of (chosen.req && chosen.req.unknown) || []) caveats.push(prettyReq(u));
  for (const u of asArr(rule.requires)) if (u === 'apple_pay' || u === 'applepay') caveats.push(REQ_TEXT.apple_pay.caveat);
  if (rule.via === 'portal') caveats.push(`Only when you book through ${rule.portal || portalName(card)}`);

  if (rot && !rot.known) {
    caveats.push("This quarter's 5% categories aren't announced yet — tap to set them");
    needsSetup = needsSetup || { type: 'rotating', cardId: card.id, quarter: rot.qk };
  }
  if (rot && rot.known && rot.inactive && rot.confirmed === undefined &&
      (chain.some(c => rot.cats.includes(c)) || (merchantId && rot.merchants.includes(merchantId)))) {
    tips.push(`Earns ${rot.rate}x here if you activated this quarter's bonus — confirm it on this card in Wallet`);
    needsSetup = needsSetup || { type: 'activate', cardId: card.id, quarter: rot.qk };
  }
  // chooseCategory without a pick, and the query category is one of the options
  [...asArr(card.chooseCategory), ...asArr(card.chooseCategory2)].forEach((g, i) => {
    if (!g || !g.options) return;
    const picks = choiceList(item, i).filter(c => g.options.includes(c));
    const covered = g.options.flatMap(o => [o, ...asArr(g.alsoCovers && g.alsoCovers[o])]);
    if (!picks.length && !g.default && chain.some(c => c !== 'other' && covered.includes(c)) && rate < Number(g.rate)) {
      caveats.push(`Pick ${topic(category)} as this card's bonus category to get ${rs(Number(g.rate))} here — tap the card in Wallet`);
      needsSetup = needsSetup || { type: 'choice', cardId: card.id };
    }
  });

  // tips: better rules we didn't apply
  for (const b of blocked) {
    const br = Number(b.r.rate);
    const bcpd = unit === '%' ? br : br * cpp;
    if (bcpd <= cpd + EPS) continue;
    let t;
    if (b.why === 'portal') t = `${rs(br)} if you book through ${b.r.portal || portalName(card)}`;
    else {
      const u = b.req.unmet[0];
      t = `${rs(br)} ${REQ_TEXT[u] ? REQ_TEXT[u].tip : 'if you meet: ' + String(u).replace(/_/g, ' ')}`;
    }
    if (!tips.includes(t)) tips.push(t);
  }

  // network acceptance
  let excluded = false;
  const accepts = m && asArr(m.accepts);
  if (accepts && accepts.length && card.network && !accepts.includes(card.network)) {
    excluded = true;
    const nets = accepts.map(n => NETWORK[n] || n);
    caveats.unshift(`${m.name} only takes ${listJoin(nets)}${m.notes && /store/i.test(m.notes) ? ' in store' : ''}, so this ${NETWORK[card.network] || card.network} card won't work here`);
  }

  return {
    cardId: card.id, card, item, rate, unit, cpp, centsPerDollar: excluded ? 0 : Math.round(cpd * 1000) / 1000,
    rawCentsPerDollar: cpd, value: excluded ? (amount > 0 ? 0 : undefined) : value, rule, matchedBy, category, merchantId,
    program: card.program, headline: rateLabel(rate, card.program), caveats, tips, excluded, needsSetup,
    assumed: !!rule._assumed,
  };
}

function nameOf(r) { return (r.item && r.item.nickname) || r.card.short || r.card.name; }

function whyFor(r, m, isWinner) {
  const name = nameOf(r);
  if (r.excluded) return r.caveats[0];
  const X = rateShort(r.rate, r.card.program);
  const valueBit = r.unit === '%' ? `${cents(r.centsPerDollar)} back for every $1` : `about ${cents(r.centsPerDollar)} back for every $1`;
  const cat = r.category;
  let core;
  switch (r.matchedBy) {
    case 'merchant': core = `it earns ${X} at ${m ? m.name : 'this store'}`; break;
    case 'rotating': core = `${m && r.rule.merchants ? m.name : topic(cat)} is one of this quarter's bonus categories, so it earns ${X}`; break;
    case 'choice': core = r.rule._assumedDefault ? `${topic(r.rule._picks[0])} is its bonus category, so it earns ${X}` : `you picked ${topic((r.rule._picks || []).find(p => expandCovers(r.rule._group || {}, [p]).some(c => catChain(cat).includes(c))) || cat)} as its bonus category, so it earns ${X}`; break;
    case 'top': core = r.assumed ? `it earns ${X} on your top spending category each month` : `${topic(cat)} is your set bonus category, so it earns ${X}`; break;
    case 'portal': core = `it earns ${X} when you book through ${(r.rule && r.rule.portal) || portalName(r.card)}`; break;
    case 'base': core = r.rate > 1 ? `it earns ${X} on everything` : `it earns its standard ${X}`; break;
    case 'parent': {
      const pc = ruleCats(r.rule).find(c => catChain(cat).includes(c)) || 'travel';
      core = m ? `${m.name} counts as ${topic(pc)}, so it earns ${X}` : `it earns ${X} on all ${topic(pc)}, including ${topic(cat)}`;
      break;
    }
    default:
      core = m ? `${m.name} counts as ${topic(cat)}, so it earns ${X}` : `it earns ${X} ${catPhrase(cat)}`;
  }
  const amt = r.value != null && r.value > 0 ? ` That's about ${money(r.value, { cents: r.value < 100 })} back on this purchase.` : '';
  if (isWinner) return `Use your ${name} — ${core}, ${valueBit}.${amt}`;
  return `${name}: ${core.replace(/^it /, '')}, ${valueBit}.${amt}`;
}

function compare(a, b) {
  if (a.excluded !== b.excluded) return a.excluded ? 1 : -1;
  const d = b.rawCentsPerDollar - a.rawCentsPerDollar;
  if (Math.abs(d) > EPS) return d;
  const fa = Number(a.card.foreignFee) > 0 ? 1 : 0, fb = Number(b.card.foreignFee) > 0 ? 1 : 0;
  if (fa !== fb) return fa - fb;
  const af = (Number(a.card.annualFee) || 0) - (Number(b.card.annualFee) || 0);
  if (af) return af;
  return (a.caveats.length - b.caveats.length) || String(a.card.name).localeCompare(String(b.card.name));
}

/** Rank the wallet for a purchase. */
export function rank(query = {}, state = {}) {
  const q = { ...query, date: query.date || new Date() };
  const m = merchantById(q.merchantId);
  const results = walletCards(state).map(({ item, card }) => scoreCard(card, item, q, state));
  results.sort(compare);
  // benefit hits ("You still have $10 Uber Cash this month")
  if (q.merchantId || q.category) {
    const hits = benefitsFor(state, { merchantId: q.merchantId, category: q.category }, q.date);
    for (const h of hits) {
      const r = results.find(x => x.cardId === h.item.cardId && x.benefitHit == null);
      if (!r) continue;
      const exact = !!(q.merchantId && (h.benefit.merchants || []).includes(q.merchantId));
      r.benefitHit = {
        benefit: h.benefit, remaining: h.remaining, status: h, exact,
        text: exact
          ? `You still have ${money(h.remaining)} of ${h.benefit.name} ${periodLabel(h.benefit.period)}`
          : `If it qualifies, you have ${money(h.remaining)} of ${h.benefit.name} left ${periodLabel(h.benefit.period)}`,
      };
    }
  }
  results.forEach((r, i) => { r.why = whyFor(r, m, i === 0 && !r.excluded); });
  return results;
}

/** Parse free text and rank: { resolution, results }. */
export function bestFor(text, state, opts = {}) {
  const resolution = resolve(text);
  const results = rank({
    category: resolution.category, merchantId: resolution.merchantId, amount: opts.amount != null ? opts.amount : resolution.amount,
    portal: resolution.portal ? (resolution.portalIssuer || true) : false, portalIssuer: resolution.portalIssuer, date: opts.date,
  }, state);
  return { resolution, results };
}

const DEFAULT_EVERYDAY = ['dining', 'groceries', 'gas', 'online_retail', 'travel', 'drugstores', 'streaming', 'rideshare', 'entertainment', 'other'];
export function everydayCategories() {
  const I = idx();
  const list = (I.everyday && I.everyday.length ? I.everyday : DEFAULT_EVERYDAY).filter(c => !I.categories.length || I.catById[c]);
  return list.slice(0, 12);
}

// A top-category card with no category set (e.g. Citi Custom Cash) "wins" every option category on
// paper but only pays 5% in ONE of them. For overviews (cheat sheet, gaps) let it keep only the
// category where its lead is biggest; the next card takes the others.
function dedupeAssumed(rows, getList, setBan) {
  for (let iter = 0; iter < 6; iter++) {
    const wins = new Map();
    rows.forEach((row, i) => {
      const list = getList(row);
      const top = list[0];
      if (!top || !top.assumed) return;
      const next = list.find(r => r.cardId !== top.cardId);
      const margin = top.rawCentsPerDollar - (next ? next.rawCentsPerDollar : 0);
      if (!wins.has(top.cardId)) wins.set(top.cardId, []);
      wins.get(top.cardId).push({ i, margin });
    });
    let changed = false;
    for (const [cardId, ws] of wins) {
      if (ws.length < 2) continue;
      ws.sort((a, b) => b.margin - a.margin);
      for (const w of ws.slice(1)) { setBan(rows[w.i], cardId); changed = true; }
    }
    if (!changed) break;
  }
}

/** Best card per everyday category for the home grid and lock-screen wallpaper. */
export function cheatSheet(state, opts = {}) {
  const rows = everydayCategories().map(category => ({ category, res: rank({ category, date: opts.date }, state).filter(r => !r.excluded) }));
  dedupeAssumed(rows, row => row.res, (row, cardId) => { row.res = row.res.filter(r => !(r.cardId === cardId && r.assumed)); });
  return rows.map(({ category, res }) => {
    const b = res[0];
    const cat = idx().catById[category];
    return {
      category, label: cat ? cat.label : catLabel(category), icon: (cat && cat.icon) || category,
      best: b ? { cardId: b.cardId, card: b.card, item: b.item, headline: b.headline, centsPerDollar: b.centsPerDollar, rate: b.rate, unit: b.unit, caveats: b.caveats, why: b.why, assumed: b.assumed } : null,
      runnerUp: res[1] ? { cardId: res[1].cardId, headline: res[1].headline, centsPerDollar: res[1].centsPerDollar } : null,
    };
  });
}

/** Where a card the user doesn't have would add meaningful value (informational, no affiliate links). */
export function walletGaps(state, opts = {}) {
  const owned = new Set(((state && state.wallet) || []).map(w => w.cardId));
  const candidates = allCards({ custom: [] }).filter(c => !owned.has(c.id) && !c.custom && !c.discontinued && c.available !== false);
  const minGain = opts.minGain != null ? opts.minGain : 10;
  const rows = [];
  for (const category of everydayCategories()) {
    if (category === 'other') continue;
    const mine = rank({ category, date: opts.date }, state).filter(r => !r.excluded)[0] || null;
    const list = candidates
      .map(card => scoreCard(card, { cardId: card.id }, { category, date: opts.date }, state))
      .filter(r => r.matchedBy !== 'rotating' && !(r.needsSetup && r.needsSetup.type === 'rotating')) // quarterly / guessed — don't recommend
      .sort(compare);
    rows.push({ category, mine, list });
  }
  dedupeAssumed(rows, row => row.list, (row, cardId) => { row.list = row.list.filter(r => r.cardId !== cardId); });
  const gaps = [];
  for (const { category, mine, list } of rows) {
    const best = list[0];
    if (!best) continue;
    const cur = mine ? mine.rawCentsPerDollar : 0;
    const gain = Math.round((best.rawCentsPerDollar - cur) * 10);
    if (gain < minGain) continue;
    const fee = Number(best.card.annualFee) || 0;
    gaps.push({
      category, label: catLabel(category),
      currentBest: mine ? { cardId: mine.cardId, headline: mine.headline, centsPerDollar: mine.centsPerDollar } : null,
      suggestion: { cardId: best.cardId, card: best.card, headline: best.headline, centsPerDollar: best.centsPerDollar, gainPer1000: gain, caveats: best.caveats, annualFee: fee },
      note: `A card like the ${best.card.short || best.card.name} (${best.headline} ${catPhrase(category)}) would add about ${money(gain)} for every $1,000 you spend on ${topic(category)}${fee ? ` — it has a ${money(fee)} annual fee` : ' — no annual fee'}.`,
    });
  }
  return gaps.sort((a, b) => b.suggestion.gainPer1000 - a.suggestion.gainPer1000);
}

export { getData };
