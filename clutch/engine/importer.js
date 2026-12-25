// CSV import (Quicken, Chase, Amex, Capital One, Citi, generic) and
// earned-vs-optimal analysis.
import { resolve } from './parse.js';
import { rank, scoreCard } from './rank.js';
import { getCard, walletCards } from './catalog.js';
import { catLabel, merchantById, idx } from './data.js';
import { periodBounds, usageKey, benefitMatches } from './benefits.js';
import { toDate, ymd, daysBetween } from './dates.js';

// ---------- low-level CSV ----------
/** RFC 4180-ish parser: quoted fields, "" escapes, newlines inside quotes, any delimiter. */
export function splitCSV(text, delim = ',') {
  const rows = [];
  let row = [], field = '', inQ = false, i = 0;
  const s = text;
  while (i < s.length) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field.trim() === '') { inQ = true; field = ''; i++; continue; }
    if (ch === delim) { row.push(field); field = ''; i++; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.map(r => r.map(f => f.trim()));
}

function detectDelimiter(text) {
  const lines = text.split('\n').slice(0, 15);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map(l => l.split(d).length - 1).filter(c => c > 0);
    const score = counts.length ? counts.reduce((a, b) => a + b, 0) / lines.length + counts.length : 0;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

// ---------- values ----------
/** "$1,234.56" → 1234.56, "(12.34)" → -12.34, "-$5" → -5, "12.34-" → -12.34, "" → NaN */
export function parseAmount(v) {
  if (v == null) return NaN;
  let s = String(v).trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-\s*$/.test(s)) { neg = true; s = s.replace(/-\s*$/, ''); }
  if (/^\s*[-−–]/.test(s) || /^\$\s*-/.test(s)) neg = !neg;
  s = s.replace(/[^0-9.]/g, '');
  if (!s || s === '.') return NaN;
  const n = parseFloat(s);
  return isNaN(n) ? NaN : (neg ? -n : n);
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** MM/DD/YYYY, M/D/YY, YYYY-MM-DD, YYYY/MM/DD, DD-Mon-YYYY, "Dec 20, 2026" → 'YYYY-MM-DD' | null */
export function parseDate(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  const ok = (y, m, d) => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1) return null;
    return ymd(dt);
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(s);
  if (m) return ok(+m[3], +m[1], +m[2]);
  m = /^(\d{1,2})[-\s]([A-Za-z]{3,4})[A-Za-z]*[-\s,]+(\d{2,4})/.exec(s);
  if (m && MON[m[2].toLowerCase()]) return ok(+m[3], MON[m[2].toLowerCase()], +m[1]);
  m = /^([A-Za-z]{3,4})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{2,4})/.exec(s);
  if (m && MON[m[1].toLowerCase()]) return ok(+m[3], MON[m[1].toLowerCase()], +m[2]);
  return null;
}

// ---------- header mapping ----------
const H = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
const COLS = {
  date: ['transactiondate', 'transdate', 'date', 'trandate', 'purchasedate', 'postingdate', 'postdate', 'posteddate', 'datetransaction'],
  description: ['description', 'payee', 'merchant', 'merchantname', 'name', 'appearsonyourstatementas', 'transactiondescription', 'originaldescription', 'memo'],
  amount: ['amount', 'transactionamount', 'amountusd', 'amt'],
  debit: ['debit', 'debitamount', 'withdrawal', 'withdrawals', 'charges', 'charge', 'outflow'],
  credit: ['credit', 'creditamount', 'deposit', 'deposits', 'payments', 'inflow'],
  category: ['category', 'transactioncategory', 'merchantcategory'],
  account: ['account', 'accountname', 'cardno', 'card', 'cardmember', 'accountnumber', 'cardnumber', 'cardlast4'],
  type: ['type', 'transactiontype', 'details'],
};
function mapHeader(header) {
  const h = header.map(H);
  const pick = names => {
    for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; }
    return -1;
  };
  const map = {};
  for (const k of Object.keys(COLS)) map[k] = pick(COLS[k]);
  // description fallback: prefer real description over memo
  if (map.description >= 0 && h[map.description] === 'memo') {
    const alt = pick(['description', 'payee', 'name']);
    if (alt >= 0) map.description = alt;
  }
  return map;
}

function looksLikeHeader(cells) {
  const h = cells.map(H);
  const hasDate = h.some(x => COLS.date.includes(x));
  const hasAmt = h.some(x => COLS.amount.includes(x) || COLS.debit.includes(x) || COLS.credit.includes(x));
  return hasDate && hasAmt;
}

function detectFormat(header) {
  const h = header.map(H);
  const has = x => h.includes(x);
  if (has('payee') || (has('num') && has('category')) || has('tag') || has('clr') || (has('account') && has('category') && has('amount') && has('memo'))) return 'quicken';
  if (has('transactiondate') && has('postdate') && has('type') && has('amount')) return 'chase';
  if (has('details') && has('postingdate') && has('amount')) return 'chase';
  if (has('cardno') || (has('transactiondate') && has('posteddate') && has('debit') && has('credit'))) return 'capitalone';
  if ((has('status') && has('debit') && has('credit')) || has('membername')) return 'citi';
  if (has('appearsonyourstatementas') || has('extendeddetails') || (h.length <= 5 && has('date') && has('description') && has('amount') && (has('cardmember') || has('accountnumber')))) return 'amex';
  return 'generic';
}

// ---------- classification ----------
const PAYMENT_RE = /\b(payment|autopay|auto pay|thank you|pymt|epayment|e-payment|online pmt|ach pmt|bill pay|mobile pmt|pmt received)\b/i;
const TRANSFER_RE = /\b(transfer|xfer|zelle|venmo cashout|cash advance|wire|atm withdrawal|atm )\b/i;
const FEE_RE = /\b(interest charge|finance charge|late fee|annual fee|membership fee|foreign transaction fee|returned payment|balance transfer fee)\b/i;
const CARD_PAYMENT_RE = /\b(credit crd|crd epay|card payment|payment to (?:chase|amex|american express|citi|capital one|discover)|amex epayment|applecard gsbank payment)\b/i;

// raw bank categories → Clutch categories
const RAW_CAT = [
  [/restaurant|dining|food ?& ?drink|coffee|fast food|bars?\b|alcohol & bars/i, 'dining'],
  [/grocer|supermarket/i, 'groceries'],
  [/ev charg/i, 'ev_charging'],
  [/\bgas\b|fuel|gas ?& ?fuel|gasoline|automotive.*fuel|transportation-fuel/i, 'gas'],
  [/air ?travel|airline|airfare|flight/i, 'flights'],
  [/hotel|lodging|motel/i, 'hotels'],
  [/rental car|car rental|auto rental/i, 'car_rental'],
  [/taxi|ride ?share|rideshare/i, 'rideshare'],
  [/parking|public transport|transit|tolls?\b|train|commut/i, 'transit'],
  [/travel/i, 'travel'],
  [/streaming|movies ?& ?dvds|music|subscription/i, 'streaming'],
  [/pharmac|drug ?store/i, 'drugstores'],
  [/home improvement|hardware/i, 'home_improvement'],
  [/entertainment|amusement|sporting|arts/i, 'entertainment'],
  [/mobile phone|internet|cable|phone|telecom/i, 'phone_internet'],
  [/utilit|electric|water|bills ?& ?utilities/i, 'utilities'],
  [/department store/i, 'department_stores'],
  [/gym|fitness/i, 'fitness'],
  [/warehouse|wholesale/i, 'wholesale'],
];
export function mapRawCategory(raw) {
  const s = String(raw || '');
  if (!s) return null;
  // Quicken uses "Parent:Child" — test the child first, then the whole thing
  const parts = s.split(/[:\-]/).map(x => x.trim()).filter(Boolean).reverse();
  for (const p of [...parts, s]) for (const [re, cat] of RAW_CAT) if (re.test(p)) return cat;
  return null;
}

/**
 * parseCSV(text) → { rows:[{ date, description, amount, category, merchantId?, account?, rawCategory? }], format, errors:[],
 *                    skipped:{ payment, transfer, refund, fee, income }, spendSign }
 * rows are purchases only, amount > 0.
 */
export function parseCSV(text) {
  const errors = [];
  const skipped = { payment: 0, transfer: 0, refund: 0, fee: 0, income: 0 };
  let t = String(text || '');
  t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!t.trim()) return { rows: [], format: 'generic', errors: [{ line: 0, message: 'The file is empty.' }], skipped };
  const delim = detectDelimiter(t);
  const all = splitCSV(t, delim);
  let hi = all.findIndex((r, i) => i < 40 && looksLikeHeader(r));
  if (hi < 0) {
    return { rows: [], format: 'generic', errors: [{ line: 1, message: "Couldn't find the column names (like Date and Amount) in this file." }], skipped };
  }
  const header = all[hi];
  const format = detectFormat(header);
  const map = mapHeader(header);
  if (map.description < 0) {
    // fall back to the widest text column
    map.description = header.findIndex((_, i) => i !== map.date && i !== map.amount);
  }

  // pass 1: raw records
  const recs = [];
  for (let r = hi + 1; r < all.length; r++) {
    const cells = all[r];
    if (!cells.length || cells.every(c => !c)) continue;
    const get = i => (i >= 0 && i < cells.length ? cells[i] : '');
    const dateRaw = get(map.date);
    const date = parseDate(dateRaw);
    const description = get(map.description) || get(COLS.description.map(n => header.map(H).indexOf(n)).find(i => i >= 0));
    let amount, fromDebitCredit = false;
    if (map.amount >= 0 && get(map.amount) !== '') amount = parseAmount(get(map.amount));
    else if (map.debit >= 0 || map.credit >= 0) {
      const d = parseAmount(get(map.debit)), c = parseAmount(get(map.credit));
      fromDebitCredit = true;
      if (!isNaN(d) && d !== 0) amount = Math.abs(d);          // spend (positive)
      else if (!isNaN(c) && c !== 0) amount = -Math.abs(c);    // credit
      else amount = NaN;
    }
    if (!date) {
      const joined = cells.join(' ').toLowerCase();
      if (/total|balance|summary|net|inflows|outflows|transactions|^\s*$/.test(joined) || !dateRaw) continue; // footer/preamble lines
      errors.push({ line: r + 1, message: `Skipped a line with a date we couldn't read: "${dateRaw}"` });
      continue;
    }
    if (amount == null || isNaN(amount)) { errors.push({ line: r + 1, message: `Skipped a line with no amount (${description || 'no description'})` }); continue; }
    if (amount === 0) continue;
    recs.push({
      line: r + 1, date, description: description.replace(/\s+/g, ' ').trim(), amount, fromDebitCredit,
      rawCategory: get(map.category) || undefined, account: get(map.account) || undefined, type: get(map.type) || undefined,
    });
  }

  // pass 2: spend sign convention (+1 = purchases positive)
  let spendSign;
  const dc = recs.length && recs.every(x => x.fromDebitCredit);
  if (dc) spendSign = 1;
  else if (format === 'chase' || format === 'quicken') spendSign = -1;
  else if (format === 'amex') spendSign = 1;
  else {
    const pays = recs.filter(x => PAYMENT_RE.test(x.description) || /payment/i.test(x.type || ''));
    if (pays.length) {
      const neg = pays.filter(x => x.amount < 0).length;
      spendSign = neg > pays.length / 2 ? 1 : -1;
    } else {
      const neg = recs.filter(x => x.amount < 0).length;
      spendSign = neg > recs.length / 2 ? -1 : 1;
    }
  }

  // pass 3: classify + categorize
  const rows = [];
  const cache = new Map();
  for (const x of recs) {
    const spend = x.amount * spendSign; // > 0 purchase, < 0 credit
    const type = String(x.type || '').toLowerCase();
    const raw = String(x.rawCategory || '');
    let kind = 'purchase';
    if (/payment/.test(type) || (spend < 0 && PAYMENT_RE.test(x.description)) || CARD_PAYMENT_RE.test(x.description) || /credit card payment/i.test(raw)) kind = 'payment';
    else if (/transfer/.test(type) || TRANSFER_RE.test(x.description) || /^transfer|^\[/i.test(raw)) kind = 'transfer';
    else if (/fee|interest/.test(type) || FEE_RE.test(x.description)) kind = 'fee';
    else if (spend < 0) kind = (/^(income|paycheck|salary|interest inc|dividend|wages)/i.test(raw) || /income|deposit/.test(type)) ? 'income' : 'refund';
    if (kind !== 'purchase') { skipped[kind] = (skipped[kind] || 0) + 1; continue; }

    let res = cache.get(x.description);
    if (!res) { res = resolve(x.description); cache.set(x.description, res); }
    const rawCat = mapRawCategory(x.rawCategory);
    let category, merchantId;
    if (res.kind === 'merchant' && res.confidence >= 0.66) { merchantId = res.merchantId; category = res.category; }
    else if (rawCat) category = rawCat;
    else if (res.kind === 'category' && res.confidence >= 0.6) category = res.category;
    else category = 'other';
    rows.push({
      date: x.date, description: x.description, amount: Math.round(spend * 100) / 100, category, merchantId,
      merchant: merchantId ? (merchantById(merchantId) || {}).name : undefined,
      account: x.account, rawCategory: x.rawCategory, line: x.line,
    });
  }
  return { rows, format, errors, skipped, spendSign };
}

/** Distinct account names in parsed rows (for the "which card is this?" mapping step). */
export function accountsIn(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = r.account || '';
    const e = m.get(k) || { account: k, count: 0, spend: 0 };
    e.count++; e.spend += r.amount;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.spend - a.spend);
}

/** Guess a card id for an account name ("Amex Gold", "Chase Sapphire ...1234"). */
export function guessCardForAccount(account, state) {
  const a = String(account || '').toLowerCase();
  if (!a) return null;
  let best = null, bestScore = 0;
  for (const { card } of walletCards(state)) {
    const words = `${card.short || ''} ${card.name}`.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['card', 'the', 'credit', 'american', 'express', 'from'].includes(w));
    const score = words.filter(w => a.includes(w)).length;
    if (score > bestScore) { bestScore = score; best = card.id; }
  }
  return best;
}

/**
 * analyze(rows, { cardIdForAccount, defaultCardId } | defaultCardId, state)
 * → { totalSpend, earned, optimal, missed, byCategory, topMisses, creditsDetected, transactions, unmapped, period, annualizedMissed }
 * earned/optimal/missed are USD and only count rows we know the card for.
 */
export function analyze(rows, opts, state) {
  const o = typeof opts === 'string' ? { defaultCardId: opts } : (opts || {});
  const map = o.cardIdForAccount || {};
  const r2 = x => Math.round(x * 100) / 100;
  let totalSpend = 0, earned = 0, optimal = 0, missed = 0;
  const unmapped = { count: 0, spend: 0 };
  const byCat = new Map();
  const byMerchant = new Map();
  const tx = [];
  const walletIds = new Set(((state && state.wallet) || []).map(w => w.cardId));
  let minD = null, maxD = null;

  for (const row of rows || []) {
    const amount = Number(row.amount);
    if (!(amount > 0)) continue;
    totalSpend += amount;
    if (!minD || row.date < minD) minD = row.date;
    if (!maxD || row.date > maxD) maxD = row.date;
    const q = { category: row.category, merchantId: row.merchantId, amount, date: row.date };
    const results = rank(q, state).filter(r => !r.excluded);
    const best = results[0] || null;
    const usedId = (row.account != null && map[row.account]) || o.defaultCardId || null;
    let used = null;
    if (usedId) {
      used = results.find(r => r.cardId === usedId);
      if (!used) {
        const card = getCard(usedId, state);
        const item = ((state && state.wallet) || []).find(w => w.cardId === usedId) || { cardId: usedId };
        if (card) used = scoreCard(card, item, q, state);
      }
    }
    const opt = best ? best.value || 0 : 0;
    const e = used ? used.value || 0 : null;
    const miss = e == null ? null : Math.max(0, opt - e);
    if (e == null) { unmapped.count++; unmapped.spend += amount; }
    else { earned += e; optimal += opt; missed += miss; }

    const c = byCat.get(row.category) || { category: row.category, label: catLabel(row.category), spend: 0, count: 0, earned: 0, optimal: 0, missed: 0, bestCardId: best && best.cardId };
    c.spend += amount; c.count++;
    if (e != null) { c.earned += e; c.optimal += opt; c.missed += miss; }
    byCat.set(row.category, c);

    const mk = row.merchantId || String(row.description || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
    const mm = byMerchant.get(mk) || { merchant: row.merchant || row.description, merchantId: row.merchantId, category: row.category, spend: 0, count: 0, missed: 0, used: {}, best: {} };
    mm.spend += amount; mm.count++;
    if (miss != null) mm.missed += miss;
    if (usedId) mm.used[usedId] = (mm.used[usedId] || 0) + 1;
    if (best) mm.best[best.cardId] = (mm.best[best.cardId] || 0) + 1;
    byMerchant.set(mk, mm);

    tx.push({ ...row, usedCardId: usedId, bestCardId: best && best.cardId, earned: e == null ? null : r2(e), optimal: r2(opt), missed: miss == null ? null : r2(miss), bestHeadline: best && best.headline });
  }

  const top = obj => Object.entries(obj).sort((a, b) => b[1] - a[1])[0];
  const topMisses = [...byMerchant.values()]
    .filter(m => m.missed > 0.005)
    .sort((a, b) => b.missed - a.missed)
    .slice(0, 10)
    .map(m => ({ merchant: m.merchant, merchantId: m.merchantId, category: m.category, spend: r2(m.spend), count: m.count, usedCard: top(m.used) ? top(m.used)[0] : null, bestCard: top(m.best) ? top(m.best)[0] : null, missed: r2(m.missed) }));

  // credits: a charge at a benefit merchant on the card that has that benefit → likely used
  const creditsDetected = [];
  const seen = new Set();
  for (const { item, card } of walletCards(state)) {
    for (const b of card.benefits || []) {
      if (!(Number(b.amount) > 0) || !((b.merchants && b.merchants.length) || b.cat || (b.cats && b.cats.length))) continue;
      const perPeriod = new Map();
      for (const t of tx) {
        if (t.usedCardId !== item.cardId || !benefitMatches(b, t.merchantId, t.category)) continue;
        const { key } = periodBounds(b.period, t.date, item.openedAt);
        const p = perPeriod.get(key) || { date: t.date, spend: 0, key };
        p.spend += t.amount;
        if (t.date < p.date) p.date = t.date;
        perPeriod.set(key, p);
      }
      for (const p of perPeriod.values()) {
        const k = `${item.cardId}|${b.id}|${p.key}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const u = state && state.usage && state.usage[usageKey(item.cardId, b.id)];
        const already = u && u[p.key] ? (typeof u[p.key] === 'number' ? u[p.key] : u[p.key].used) : 0;
        creditsDetected.push({
          cardId: item.cardId, benefitId: b.id, benefitName: b.name, date: p.date, periodKey: p.key,
          amount: r2(Math.min(p.spend, Number(b.amount))), alreadyMarked: r2(already || 0), match: b.merchants && b.merchants.length ? 'merchant' : 'category',
        });
      }
    }
  }
  creditsDetected.sort((a, b) => a.date.localeCompare(b.date));

  const spanDays = minD && maxD ? Math.max(1, daysBetween(minD, maxD) + 1) : 0;
  return {
    totalSpend: r2(totalSpend), earned: r2(earned), optimal: r2(optimal), missed: r2(missed),
    byCategory: [...byCat.values()].map(c => ({ ...c, spend: r2(c.spend), earned: r2(c.earned), optimal: r2(c.optimal), missed: r2(c.missed) })).sort((a, b) => b.spend - a.spend),
    topMisses, creditsDetected, transactions: tx, unmapped: { count: unmapped.count, spend: r2(unmapped.spend) },
    period: { from: minD, to: maxD, days: spanDays },
    annualizedMissed: spanDays >= 28 ? r2(missed * 365 / spanDays) : null,
    walletOnly: [...walletIds].length > 0,
  };
}

/** Convenience: parse + analyze. */
export function analyzeCSV(text, opts, state) {
  const parsed = parseCSV(text);
  return { parsed, report: analyze(parsed.rows, opts, state) };
}
