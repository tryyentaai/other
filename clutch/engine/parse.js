// Free-text → { merchant | category } resolver.
// Handles typed queries ("dinner", "$120 at whole foods", "uber eats 40",
// "booking a hotel on chase travel") and bank-statement noise
// ("SQ *BLUE BOTTLE 0423", "TST* CHIPOTLE 1234 AUSTIN TX", "PAYPAL *NETFLIX").
import { idx, memo, norm, squash, catLabel } from './data.js';
import { levenshtein, fuzzBudget, titleCase } from './text.js';

// Extra everyday synonyms (on top of CATEGORIES[].synonyms from data).
export const EXTRA_SYNONYMS = {
  dining: ['dinner', 'lunch', 'breakfast', 'brunch', 'restaurant', 'takeout', 'take out', 'carryout', 'food', 'eat', 'eating out', 'eating',
    'coffee', 'coffee shop', 'cafe', 'bar', 'drinks', 'pizza', 'burger', 'burgers', 'sushi', 'tacos', 'food delivery', 'fast food', 'dining', 'diner', 'bakery'],
  groceries: ['grocery', 'groceries', 'supermarket', 'grocery store', 'food shopping', 'grocery shopping'],
  gas: ['gas', 'gas station', 'fuel', 'petrol', 'fill up', 'gasoline', 'diesel'],
  ev_charging: ['ev charging', 'ev charger', 'charging station', 'supercharger', 'charging my car', 'ev'],
  travel: ['travel', 'trip', 'vacation', 'cruise', 'travel agency', 'tour'],
  flights: ['flight', 'airfare', 'plane ticket', 'airline', 'airline ticket', 'plane', 'flying', 'fly'],
  hotels: ['hotel', 'motel', 'resort', 'lodging', 'inn', 'hotel room', 'vacation rental'],
  car_rental: ['rental car', 'car rental', 'rent a car', 'renting a car'],
  transit: ['train', 'metro', 'bus', 'parking', 'toll', 'ferry', 'transit', 'commute', 'subway', 'light rail', 'amtrak ticket'],
  rideshare: ['rideshare', 'ride share', 'taxi', 'cab', 'ride'],
  streaming: ['streaming', 'streaming service', 'music subscription', 'tv subscription'],
  drugstores: ['pharmacy', 'drugstore', 'drug store', 'prescription', 'medicine'],
  online_retail: ['online shopping', 'online', 'shopping online', 'ecommerce', 'online order'],
  wholesale: ['warehouse club', 'wholesale', 'wholesale club', 'bulk store'],
  home_improvement: ['hardware store', 'home improvement', 'lumber', 'hardware'],
  entertainment: ['movie', 'movies', 'cinema', 'concert', 'tickets', 'theater', 'theatre', 'show', 'bowling', 'theme park', 'amusement park', 'museum', 'zoo', 'sporting event'],
  phone_internet: ['phone bill', 'cell phone', 'cell phone bill', 'internet', 'wifi', 'cable', 'cable bill', 'wireless bill'],
  utilities: ['electric bill', 'electricity', 'water bill', 'power bill', 'utilities', 'utility', 'utility bill', 'gas bill'],
  department_stores: ['department store', 'mall'],
  fitness: ['gym', 'fitness', 'yoga', 'workout', 'pilates', 'gym membership', 'fitness club'],
};

// Travel-portal phrases → issuer key (null = generic portal).
const PORTALS = [
  [/\b(chase travel|chase portal|ultimate rewards (?:portal|travel)|chase ultimate rewards)\b/, 'chase'],
  [/\b(amex travel|american express travel|amextravel|amex portal)\b/, 'amex'],
  [/\b(capital one travel|cap one travel|capitalone travel|c1 travel|capital one portal)\b/, 'capitalone'],
  [/\b(citi travel|citi portal|thankyou travel|citi thank you travel)\b/, 'citi'],
  [/\b(bilt travel|bilt portal)\b/, 'bilt'],
  [/\b(through|thru|via|on|using|in) (?:the |my |a )?(?:travel )?portal\b|\btravel portal\b|\bthe portal\b/, true],
];

// Bank statement prefixes ("SQ *", "TST* ", "PAYPAL *") and noise phrases.
const PREFIX_RE = /^(?:sq|tst|sp|pp|paypal|pypl|dd|ic|in|gglpay|google|goog|aplpay|apple pay|pos|py|bt|fs|ec|sms|clv|wpy|ckp|par|lsp|pmt|cke)\s*\*\s*/i;
const NOISE_RES = [
  /\bpurchase authorized on \d{1,2}\/\d{1,2}\b/gi,
  /\b(?:pos|debit|credit|checkcard|check card|card) (?:purchase|debit|pymt|payment)\b/gi,
  /\b(?:recurring|point of sale|pos|visa direct|debit card|card purchase|checkcard)\b/gi,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,         // dates
  /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g,           // phone numbers
  /#\s*\d+/g,                                     // store numbers "#1234"
  /\b(?:store|str|ste|unit|loc|location)\s*#?\s*\d+\b/gi,
  /\bx{2,}\d+\b/gi,                               // masked card numbers
  /\bpending\b/gi,
];

function stripNoise(s) {
  for (const re of NOISE_RES) s = s.replace(re, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

export function cleanStatement(text) {
  const orig = String(text || '').replace(/\s+/g, ' ').trim();
  let s = orig;
  for (let i = 0; i < 2; i++) s = s.replace(PREFIX_RE, '');
  const out = stripNoise(s);
  // "PAYPAL *" on its own: the prefix IS the merchant
  if (!/[a-z]/i.test(out)) return stripNoise(orig);
  return out;
}

// ---------- indexes ----------
const singular = w => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const singularPhrase = p => p.split(' ').map(singular).join(' ');

function merchantTerms(I) {
  const terms = [];
  for (const m of I.merchants) {
    const seen = new Set();
    const add = (t, type) => {
      const n = norm(t);
      if (!n || seen.has(n)) return;
      seen.add(n);
      terms.push({ m, n, sq: n.replace(/ /g, ''), toks: n.split(' '), type });
    };
    add(m.name, 'name');
    add(String(m.id).replace(/-/g, ' '), 'id');
    for (const a of m.aliases || []) add(a, 'alias');
  }
  // longer first so "uber eats" beats "uber", "costco gas" beats "costco"
  terms.sort((a, b) => b.n.length - a.n.length);
  return terms;
}

function categoryTerms(I) {
  const out = [];
  const seen = new Set();
  const add = (cat, t, weight) => {
    const n = singularPhrase(norm(t));
    if (!n || !cat) return;
    const key = cat + '|' + n;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ cat, n, sq: n.replace(/ /g, ''), weight });
  };
  for (const c of I.categories) {
    add(c.id, c.label, 1);
    add(c.id, c.id.replace(/_/g, ' '), 1);
    for (const s of c.synonyms || []) add(c.id, s, 1);
  }
  const known = new Set(I.categories.map(c => c.id));
  for (const [cat, list] of Object.entries(EXTRA_SYNONYMS)) {
    if (known.size && !known.has(cat)) continue;
    for (const s of list) add(cat, s, 0.98);
  }
  out.sort((a, b) => b.n.length - a.n.length);
  return out;
}

const getMerchantTerms = () => memo('parse.merchantTerms', merchantTerms);
const getCategoryTerms = () => memo('parse.categoryTerms', categoryTerms);

// find token sequence `needle` in `hay` (arrays); returns start index or -1
function findSeq(hay, needle) {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

// ---------- amount extraction ----------
const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?';
function toNum(intPart, dec) { return parseFloat(intPart.replace(/,/g, '') + (dec ? '.' + dec : '')); }

function extractAmount(text, statementLike) {
  let s = text;
  let amount;
  const pats = [
    new RegExp('[$]\\s?' + NUM, 'i'),
    new RegExp('\\b' + NUM + '\\s?(?:dollars?|bucks|usd)\\b', 'i'),
    new RegExp('\\b' + NUM + '\\s?[$]', 'i'),
  ];
  for (const re of pats) {
    const m = re.exec(s);
    if (m) {
      amount = toNum(m[1], m[2]);
      s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim();
      break;
    }
  }
  return { amount, rest: s, statementLike };
}

function isStatementLike(raw) {
  const letters = raw.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length > 0.7 || /\*/.test(raw) || /#\s*\d/.test(raw);
}

// ---------- main ----------
/**
 * resolve(text) → { kind:'merchant'|'category'|'unknown', merchantId?, category, label, amount?, portal?, portalIssuer?,
 *                   confidence, alternatives:[{merchantId?, category, label}], query, cleaned }
 */
export function resolve(text) {
  const query = String(text == null ? '' : text);
  const I = idx();
  const statementLike = isStatementLike(query);
  let work = cleanStatement(query);

  // amount ($, dollars) — removed before matching
  const ex = extractAmount(work, statementLike);
  let amount = ex.amount;
  work = ex.rest;

  let n = norm(work);

  // portal phrases
  let portal = false, portalIssuer = null;
  for (const [re, iss] of PORTALS) {
    const m = re.exec(n);
    if (m) {
      portal = true;
      portalIssuer = iss === true ? null : iss;
      n = (n.slice(0, m.index) + ' ' + n.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
      break;
    }
  }

  const toks = n ? n.split(' ') : [];
  const rawToks = norm(stripNoise(query)).split(' ').filter(Boolean);
  const sToks = toks.map(singular);
  const nSq = toks.join('');
  const cands = []; // { kind, m?, cat, score, span:[i,j] }
  const push = c => cands.push(c);

  // 1) merchant exact / contains (word-bounded), plus squashed equality and long-alias substrings
  for (const t of getMerchantTerms()) {
    if (!t.n) continue;
    if (t.n === n || (t.sq.length >= 4 && t.sq === nSq)) {
      push({ kind: 'merchant', m: t.m, score: t.type === 'name' ? 1 : t.type === 'id' ? 0.98 : 0.96, span: [0, toks.length], how: 'exact' });
      continue;
    }
    const at = findSeq(toks, t.toks);
    if (at >= 0) {
      push({ kind: 'merchant', m: t.m, score: (t.type === 'name' ? 0.9 : t.type === 'id' ? 0.885 : 0.88) + Math.min(t.n.length, 30) / 1000, span: [at, at + t.toks.length], how: 'contains' });
      continue;
    }
    // aliases that include a statement prefix ("google *youtube", "dd *doordash") match the raw text
    if (rawToks.length !== toks.length && t.toks.length > 1 && findSeq(rawToks, t.toks) >= 0) {
      push({ kind: 'merchant', m: t.m, score: 0.875 + Math.min(t.n.length, 30) / 1000, span: null, how: 'raw' });
      continue;
    }
    // aliases are statement substrings ("wholefds", "amzn mktp") — allow raw substring for long ones
    if (t.sq.length >= 6 && nSq.includes(t.sq)) {
      push({ kind: 'merchant', m: t.m, score: 0.84 + Math.min(t.n.length, 30) / 1000, span: null, how: 'substring' });
    }
  }

  // 2) category synonyms (word-bounded, singularised)
  for (const t of getCategoryTerms()) {
    const ttoks = t.n.split(' ');
    const at = findSeq(sToks, ttoks);
    if (at >= 0) push({ kind: 'category', cat: t.cat, score: 0.8 * t.weight + Math.min(t.n.length, 20) / 2000, span: [at, at + ttoks.length], how: 'synonym' });
  }

  const haveStrong = cands.some(c => c.score >= 0.8);

  // 3) fuzzy merchants (typos): compare n-gram windows (squashed) against names/aliases
  if (toks.length) {
    for (const t of getMerchantTerms()) {
      const budget = fuzzBudget(t.sq.length);
      if (!budget) continue;
      const k = t.toks.length;
      for (let w = Math.max(1, k - 1); w <= Math.min(toks.length, k + 1); w++) {
        for (let i = 0; i + w <= toks.length; i++) {
          const win = toks.slice(i, i + w).join('');
          if (Math.abs(win.length - t.sq.length) > budget) continue;
          if (/^\d+$/.test(win)) continue;
          const d = levenshtein(win, t.sq, budget);
          if (d <= budget && d > 0) {
            push({ kind: 'merchant', m: t.m, score: 0.76 - 0.08 * d + (t.type === 'name' ? 0.01 : 0), span: [i, i + w], how: 'fuzzy', dist: d });
          }
        }
      }
    }
    // 4) fuzzy category synonyms (single words ≥ 5 chars)
    for (const t of getCategoryTerms()) {
      if (t.n.includes(' ')) continue;
      const budget = t.n.length < 5 ? 0 : t.n.length < 8 ? 1 : 2;
      if (!budget) continue;
      for (let i = 0; i < sToks.length; i++) {
        const tok = sToks[i];
        if (tok.length < 4 || Math.abs(tok.length - t.n.length) > budget) continue;
        const d = levenshtein(tok, t.n, budget);
        if (d > 0 && d <= budget) push({ kind: 'category', cat: t.cat, score: 0.62 - 0.08 * d, span: [i, i + 1], how: 'fuzzy', dist: d });
      }
    }
    // 5) prefix of a merchant name while typing ("starb")
    if (!haveStrong && n.length >= 3) {
      for (const t of getMerchantTerms()) {
        if (t.type !== 'name') continue;
        if (t.n.startsWith(n) || t.sq.startsWith(nSq)) push({ kind: 'merchant', m: t.m, score: 0.5 + Math.min(n.length / t.n.length, 1) * 0.1, span: [0, toks.length], how: 'prefix' });
      }
    }
  }

  // best candidate per entity
  const best = new Map();
  for (const c of cands) {
    const key = c.kind === 'merchant' ? 'm:' + c.m.id : 'c:' + c.cat;
    const prev = best.get(key);
    if (!prev || c.score > prev.score) best.set(key, c);
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const top = ranked[0];

  // bare numbers → amount ("uber eats 40"), but not inside the matched merchant ("7 eleven") or statement store numbers
  if (amount == null && !statementLike) {
    const span = top && top.span;
    const re = /(^|[^\d.,#$])(\d{1,3}(?:,\d{3})+|\d{1,5})(?:\.(\d{1,2}))?(?![\d,])/g;
    let m, found;
    while ((m = re.exec(work))) {
      const startIdx = m.index + m[1].length;
      if (/^0\d/.test(m[2])) continue;
      const tokIdx = norm(work.slice(0, startIdx)).split(' ').filter(Boolean).length;
      if (span && tokIdx >= span[0] && tokIdx < span[1]) continue;
      found = toNum(m[2], m[3]);
    }
    if (found > 0) amount = found;
  }

  const alternatives = [];
  const altKeys = new Set();
  const addAlt = c => {
    const key = c.kind === 'merchant' ? 'm:' + c.m.id : 'c:' + c.cat;
    if (altKeys.has(key) || alternatives.length >= 4) return;
    altKeys.add(key);
    alternatives.push(c.kind === 'merchant'
      ? { merchantId: c.m.id, category: c.m.cat || 'other', label: c.m.name }
      : { category: c.cat, label: catLabel(c.cat) });
  };

  const base = { query, cleaned: n, amount: amount != null && isFinite(amount) ? amount : undefined, portal: portal || undefined, portalIssuer: portalIssuer || undefined };

  if (!top || top.score < 0.45) {
    for (const c of ranked) addAlt(c);
    const label = query.trim() ? titleCase(work.trim() || query.trim()) : 'Everywhere else';
    // portal with nothing else = generic travel booking
    if (portal) {
      return { ...base, kind: 'category', category: 'travel', label: catLabel('travel'), confidence: 0.7, alternatives };
    }
    return { ...base, kind: 'unknown', category: 'other', label, confidence: 0, alternatives };
  }

  if (top.kind === 'merchant') {
    altKeys.add('m:' + top.m.id);
    let category = top.m.cat || 'other';
    // "costco gas", "sam's club gas": a gas/EV word next to a store means the fuel station
    const extraCat = ranked.find(c => c.kind === 'category' && (c.cat === 'gas' || c.cat === 'ev_charging') && c.score >= 0.75 &&
      !(top.span && c.span && c.span[0] >= top.span[0] && c.span[1] <= top.span[1]));
    if (extraCat && category !== extraCat.cat) {
      addAlt({ kind: 'category', cat: category });
      category = extraCat.cat;
    }
    for (const c of ranked.slice(1)) addAlt(c);
    return { ...base, kind: 'merchant', merchantId: top.m.id, category, label: top.m.name, confidence: Math.min(1, +top.score.toFixed(2)), alternatives };
  }

  altKeys.add('c:' + top.cat);
  for (const c of ranked.slice(1)) addAlt(c);
  return { ...base, kind: 'category', category: top.cat, label: catLabel(top.cat), confidence: Math.min(1, +top.score.toFixed(2)), alternatives };
}

/** Live suggestions while typing: merchants and categories matching the text (max `limit`). */
export function suggest(text, limit = 6) {
  const n = norm(text);
  if (!n) return [];
  const I = idx();
  const out = [];
  const seen = new Set();
  const add = (o, key) => { if (!seen.has(key) && out.length < limit) { seen.add(key); out.push(o); } };
  const nSq = n.replace(/ /g, '');
  // prefix matches on names first
  const merch = I.merchants
    .map(m => {
      const nm = norm(m.name);
      let s = 0;
      if (nm === n) s = 100;
      else if (nm.startsWith(n) || squash(m.name).startsWith(nSq)) s = 80;
      else if (nm.split(' ').some(w => w.startsWith(n))) s = 60;
      else if ((m.aliases || []).some(a => norm(a).startsWith(n))) s = 50;
      return { m, s };
    })
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.m.name.length - b.m.name.length);
  const cats = I.categories
    .map(c => {
      const l = norm(c.label);
      let s = 0;
      if (l.startsWith(n)) s = 70;
      else if ((c.synonyms || []).some(x => norm(x).startsWith(n))) s = 55;
      return { c, s };
    })
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  const merged = [
    ...merch.map(x => ({ s: x.s, o: { kind: 'merchant', merchantId: x.m.id, category: x.m.cat || 'other', label: x.m.name }, key: 'm:' + x.m.id })),
    ...cats.map(x => ({ s: x.s, o: { kind: 'category', category: x.c.id, label: x.c.label }, key: 'c:' + x.c.id })),
  ].sort((a, b) => b.s - a.s);
  for (const x of merged) add(x.o, x.key);
  if (out.length < limit) {
    const r = resolve(text);
    if (r.kind === 'merchant') add({ kind: 'merchant', merchantId: r.merchantId, category: r.category, label: r.label }, 'm:' + r.merchantId);
    else if (r.kind === 'category') add({ kind: 'category', category: r.category, label: r.label }, 'c:' + r.category);
    for (const a of r.alternatives) add({ kind: a.merchantId ? 'merchant' : 'category', ...a }, a.merchantId ? 'm:' + a.merchantId : 'c:' + a.category);
  }
  return out;
}
