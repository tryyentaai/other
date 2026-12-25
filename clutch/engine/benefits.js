// Card benefits ("coupon book"): period math, usage tracking, fee scoreboard,
// and upcoming calendar events. All date math is in local calendar days.
import { getCard, walletCards } from './catalog.js';
import { toDate, startOfDay, addDays, daysBetween, ymd, parseYM, quarterOf, shortDate } from './dates.js';
import { money, periodLabel } from './format.js';
import { catChain } from './data.js';

const pad = n => String(n).padStart(2, '0');
const MULTI = { every4y: 4, every5y: 5 };
const PERIODS = new Set(['month', 'quarter', 'half', 'year', 'cardyear', 'every4y', 'every5y']);

/** { start, end, key } for the benefit period containing `date`. `end` is the last day (inclusive), local midnight. */
export function periodBounds(period, date, openedAt) {
  const d = startOfDay(date);
  const y = d.getFullYear(), m0 = d.getMonth();
  const p = PERIODS.has(period) ? period : 'year';
  let start, end, key;
  switch (p) {
    case 'month':
      start = new Date(y, m0, 1); end = new Date(y, m0 + 1, 0); key = `${y}-${pad(m0 + 1)}`; break;
    case 'quarter': {
      const q = quarterOf(d), sm = (q - 1) * 3;
      start = new Date(y, sm, 1); end = new Date(y, sm + 3, 0); key = `${y}-Q${q}`; break;
    }
    case 'half': {
      const h = m0 < 6 ? 1 : 2, sm = h === 1 ? 0 : 6;
      start = new Date(y, sm, 1); end = new Date(y, sm + 6, 0); key = `${y}-H${h}`; break;
    }
    case 'cardyear': {
      const o = parseYM(openedAt);
      if (!o) { start = new Date(y, 0, 1); end = new Date(y, 11, 31); key = `CY-${y}-01`; break; }
      const sy = m0 >= o.m0 ? y : y - 1;
      start = new Date(sy, o.m0, 1); end = new Date(sy + 1, o.m0, 0); key = `CY-${sy}-${pad(o.m0 + 1)}`; break;
    }
    case 'every4y':
    case 'every5y': {
      const N = MULTI[p];
      const o = parseYM(openedAt);
      // Without an open date, use fixed calendar windows (e.g. 2024–2027) so the credit shows once per window.
      const anchorY = o ? o.y : 2000, anchorM = o ? o.m0 : 0;
      const months = (y - anchorY) * 12 + (m0 - anchorM);
      const k = Math.floor(months / (12 * N));
      start = new Date(anchorY + k * N, anchorM, 1);
      end = new Date(anchorY + (k + 1) * N, anchorM, 0);
      key = `P${N}-${start.getFullYear()}-${pad(start.getMonth() + 1)}`;
      break;
    }
    default: // year
      start = new Date(y, 0, 1); end = new Date(y, 11, 31); key = `${y}`;
  }
  return { start, end, key };
}

export function periodKey(period, date, openedAt) { return periodBounds(period, date, openedAt).key; }

export const usageKey = (cardId, benefitId) => `${cardId}/${benefitId}`;

function readUsed(entry) {
  if (entry == null) return 0;
  if (typeof entry === 'number') return entry;
  return Number(entry.used) || 0;
}

const isCash = b => Number(b && b.amount) > 0;

/** Status of one benefit for one wallet item on `date`. */
export function benefitStatus(benefit, item, state, date) {
  const today = startOfDay(date);
  const card = getCard(item && item.cardId, state);
  const { start, end, key } = periodBounds(benefit.period, today, item && item.openedAt);
  const entry = state && state.usage && state.usage[usageKey(item.cardId, benefit.id)] && state.usage[usageKey(item.cardId, benefit.id)][key];
  const raw = readUsed(entry);
  const cash = isCash(benefit);
  const available = cash ? Number(benefit.amount) : 0;
  const used = cash ? Math.min(Math.max(raw, 0), available) : (raw > 0 ? 1 : 0);
  const remaining = cash ? Math.max(0, Math.round((available - used) * 100) / 100) : 0;
  const daysLeft = daysBetween(today, end);
  let urgency;
  if (cash) urgency = remaining <= 0 ? 'done' : daysLeft <= 5 ? 'urgent' : daysLeft <= 14 ? 'soon' : 'ok';
  else urgency = used ? 'done' : 'ok';
  return {
    benefit, card, item, cash, available, used, remaining, start, end, startYmd: ymd(start), endYmd: ymd(end),
    daysLeft, urgency, key, periodLabel: periodLabel(benefit.period),
    pctUsed: cash && available ? used / available : used ? 1 : 0,
  };
}

const URG = { urgent: 0, soon: 1, ok: 2, done: 3 };

/** Every benefit across the wallet: urgent first, then most $ remaining, then soonest ending. */
export function walletBenefits(state, date) {
  const out = [];
  for (const { item, card } of walletCards(state)) {
    for (const b of card.benefits || []) {
      if (!b || !b.id) continue;
      out.push(benefitStatus(b, item, state, date));
    }
  }
  return out.sort((a, b) =>
    URG[a.urgency] - URG[b.urgency] || (b.cash - a.cash) || b.remaining - a.remaining || a.daysLeft - b.daysLeft ||
    String(a.benefit.name).localeCompare(String(b.benefit.name)));
}

/** Totals for the Perks header. */
export function benefitTotals(state, date) {
  const list = walletBenefits(state, date);
  const today = toDate(date);
  let leftThisMonth = 0, leftTotal = 0, expiringSoon = 0;
  for (const s of list) {
    if (!s.cash) continue;
    leftTotal += s.remaining;
    if (s.end.getMonth() === today.getMonth() && s.end.getFullYear() === today.getFullYear()) leftThisMonth += s.remaining;
    if (s.urgency === 'urgent' || s.urgency === 'soon') expiringSoon += s.remaining;
  }
  const sb = feeScoreboard(state, today.getFullYear());
  return { leftThisMonth, leftTotal, expiringSoon, capturedThisYear: sb.totals.captured, count: list.length };
}

function findBenefit(state, benefitId, cardId) {
  const item = ((state && state.wallet) || []).find(w => w.cardId === cardId) || { cardId };
  const card = getCard(cardId, state);
  const benefit = card && (card.benefits || []).find(b => b.id === benefitId);
  return { item, card, benefit };
}

function writeUsage(state, benefitId, cardId, date, compute) {
  const usage = JSON.parse(JSON.stringify((state && state.usage) || {}));
  const { item, benefit } = findBenefit(state, benefitId, cardId);
  if (!benefit) return usage;
  const { key } = periodBounds(benefit.period, date, item.openedAt);
  const uk = usageKey(cardId, benefitId);
  const cur = readUsed(usage[uk] && usage[uk][key]);
  const cap = isCash(benefit) ? Number(benefit.amount) : 1;
  let next = compute(cur, cap);
  next = Math.max(0, Math.min(cap, Math.round(next * 100) / 100));
  usage[uk] = usage[uk] || {};
  if (next <= 0) delete usage[uk][key];
  else usage[uk][key] = { used: next, at: ymd(date) };
  if (!Object.keys(usage[uk]).length) delete usage[uk];
  return usage;
}

/** Record use of a benefit. amount null/undefined → mark the full amount. Returns a NEW usage object
 *  (assign it: update(d => { d.usage = markUsed(d, ...) })). */
export function markUsed(state, benefitId, cardId, amount, date) {
  return writeUsage(state, benefitId, cardId, date, (cur, cap) => (amount == null ? cap : cur + Number(amount)));
}

/** Set the used amount for the current period to an exact value (0 = undo). Returns a NEW usage object. */
export function setUsed(state, benefitId, cardId, amount, date) {
  return writeUsage(state, benefitId, cardId, date, () => Number(amount) || 0);
}

const PER_YEAR = { month: 12, quarter: 4, half: 2, year: 1, cardyear: 1, every4y: 0.25, every5y: 0.2 };

function keyYear(k) { const m = /(\d{4})/.exec(k); return m ? +m[1] : null; }

/** Annual-fee scoreboard for calendar `year`: array of rows with a `.totals` property. */
export function feeScoreboard(state, year) {
  const Y = year || new Date().getFullYear();
  const rows = [];
  for (const { item, card } of walletCards(state)) {
    const fee = Number(card.annualFee) || 0;
    let captured = 0, potential = 0;
    for (const b of card.benefits || []) {
      if (!isCash(b)) continue;
      potential += Number(b.amount) * (PER_YEAR[b.period] || 1);
      const u = state.usage && state.usage[usageKey(item.cardId, b.id)];
      if (!u) continue;
      for (const [k, entry] of Object.entries(u)) {
        const at = entry && typeof entry === 'object' && entry.at ? toDate(entry.at).getFullYear() : keyYear(k);
        if (at === Y) captured += Math.min(readUsed(entry), Number(b.amount));
      }
    }
    captured = Math.round(captured * 100) / 100;
    rows.push({ card, item, fee, captured, potential: Math.round(potential * 100) / 100, net: Math.round((captured - fee) * 100) / 100, pct: fee > 0 ? captured / fee : null });
  }
  const t = rows.reduce((a, r) => ({ fee: a.fee + r.fee, captured: a.captured + r.captured, potential: a.potential + r.potential }), { fee: 0, captured: 0, potential: 0 });
  rows.totals = { ...t, net: Math.round((t.captured - t.fee) * 100) / 100, pct: t.fee > 0 ? t.captured / t.fee : null, year: Y };
  return rows;
}

const nameOf = (item, card) => (item && item.nickname) || card.short || card.name;

/** Calendar events in [date, date+days]: credit resets, use-it-or-lose-it reminders (3 days before a
 *  period ends), annual fees (openedAt anniversary), welcome-bonus deadlines. */
export function upcoming(state, date, days = 45) {
  const from = startOfDay(date);
  const to = addDays(from, days);
  const inWin = d => d >= from && d <= to;
  const groups = new Map();
  const add = (kind, cardId, d, payload) => {
    const k = `${kind}|${cardId}|${ymd(d)}`;
    if (!groups.has(k)) groups.set(k, { kind, cardId, date: ymd(d), items: [] });
    groups.get(k).items.push(payload);
  };

  for (const { item, card } of walletCards(state)) {
    for (const b of card.benefits || []) {
      if (!isCash(b) || !b.id) continue;
      if (MULTI[b.period] && !parseYM(item.openedAt)) continue; // window unknown — no reminders
      let cursor = from;
      for (let guard = 0; guard < 400; guard++) {
        const st = benefitStatus(b, item, state, cursor);
        const isCurrent = cursor.getTime() === from.getTime();
        const remaining = isCurrent ? st.remaining : Number(b.amount);
        let remind = addDays(st.end, -3);
        if (isCurrent && remind < from && st.end >= from) remind = from;
        if (remaining > 0 && inWin(remind) && remind >= st.start) {
          add('expiry', item.cardId, remind, { benefit: b, amount: remaining, end: st.end });
        }
        const next = addDays(st.end, 1);
        if (next > to) break;
        add('reset', item.cardId, next, { benefit: b, amount: Number(b.amount) });
        cursor = next;
      }
    }
    // annual fee on the anniversary month
    const o = parseYM(item.openedAt);
    if (o && Number(card.annualFee) > 0) {
      for (let y = from.getFullYear(); y <= to.getFullYear() + 1; y++) {
        const d = new Date(y, o.m0, 1);
        if (y > o.y && inWin(d)) add('fee', item.cardId, d, { amount: Number(card.annualFee) });
      }
    }
    // welcome bonus
    const bo = item.bonus;
    if (bo && bo.by && Number(bo.spend) > 0) {
      const left = Math.max(0, Number(bo.spend) - (Number(bo.spent) || 0));
      if (left > 0) {
        const by = startOfDay(bo.by);
        if (inWin(by)) add('bonus', item.cardId, by, { left, bonus: bo, final: true });
        const warn = addDays(by, -14);
        if (inWin(warn)) add('bonus', item.cardId, warn, { left, bonus: bo, final: false });
      }
    }
  }

  const events = [];
  for (const g of groups.values()) {
    const { item, card } = walletCards(state).find(x => x.item.cardId === g.cardId) || {};
    if (!card) continue;
    const nm = nameOf(item, card);
    const total = g.items.reduce((s, i) => s + (i.amount || 0), 0);
    let title, detail;
    const list = g.items.map(i => i.benefit ? `${i.benefit.name} (${money(i.amount)})` : '').filter(Boolean);
    const join = arr => arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];
    if (g.kind === 'expiry') {
      const end = g.items[0].end;
      title = g.items.length === 1
        ? `Use it or lose it: ${money(total)} ${g.items[0].benefit.name} on your ${nm}`
        : `Use it or lose it: ${money(total)} in ${nm} credits`;
      detail = `${join(list)} ${g.items.length === 1 ? 'ends' : 'end'} ${shortDate(end)}. Open Clutch → Perks and tap "I used it" once you do.`;
    } else if (g.kind === 'reset') {
      title = `Fresh ${nm} credits: ${money(total)}`;
      detail = `${join(list)} ${g.items.length === 1 ? 'is' : 'are'} ready to use again.`;
    } else if (g.kind === 'fee') {
      title = `${nm} annual fee (${money(total)}) is due around now`;
      detail = `Check your fee scoreboard in Clutch → Insights to see if the credits you used beat the fee.`;
    } else {
      const i = g.items[0];
      const reward = i.bonus.reward ? ` to earn ${i.bonus.reward}` : '';
      title = i.final ? `Last day for your ${nm} welcome bonus` : `2 weeks left for your ${nm} welcome bonus`;
      detail = `Spend ${money(i.left)} more by ${shortDate(i.bonus.by)}${reward}.`;
    }
    events.push({
      id: `clutch-${g.kind}-${g.cardId}-${g.date}`, date: g.date, kind: g.kind, title, detail, cardId: g.cardId,
      amount: Math.round(total * 100) / 100, benefitIds: g.items.filter(i => i.benefit).map(i => i.benefit.id),
    });
  }
  const ORDER = { expiry: 0, bonus: 1, fee: 2, reset: 3 };
  return events.sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || a.title.localeCompare(b.title));
}

/** Does a benefit apply to this merchant/category? Merchant list, or a benefit `cat`/`cats` (parent-aware:
 *  a 'travel' credit applies to flights and hotels). */
export function benefitMatches(b, merchantId, category) {
  const ms = b.merchants || [];
  if (merchantId && ms.includes(merchantId)) return true;
  const cs = b.cats || (b.cat ? [b.cat] : []);
  if (!category || !cs.length) return false;
  const chain = catChain(category).filter(c => c !== 'other');
  return cs.some(c => chain.includes(c));
}

/** Benefits on wallet cards that apply to a merchant (or category) with money left, for "You still have $10 Uber Cash". */
export function benefitsFor(state, { merchantId, category, cardId } = {}, date) {
  const out = [];
  for (const { item, card } of walletCards(state)) {
    if (cardId && item.cardId !== cardId) continue;
    for (const b of card.benefits || []) {
      if (!benefitMatches(b, merchantId, category)) continue;
      const st = benefitStatus(b, item, state, date);
      if (st.cash && st.remaining > 0) out.push(st);
    }
  }
  return out;
}
