// Domain helpers shared by screens: category metadata, labels, safe wrappers around engine output.
import { CATEGORIES } from '../data/categories.js';
import { money as fmtMoney, cents as fmtCents, periodLabel, daysLeftLabel } from '../engine/format.js';
import { hasIcon } from './icons.js';
import { toDate } from '../engine/dates.js';

const byId = new Map(CATEGORIES.map(c => [c.id, c]));
const SHORT = {
  dining: 'Dining', groceries: 'Groceries', gas: 'Gas', ev_charging: 'EV charging', travel: 'Travel', flights: 'Flights',
  hotels: 'Hotels', car_rental: 'Car rental', transit: 'Transit', rideshare: 'Rideshare', streaming: 'Streaming',
  drugstores: 'Pharmacy', online_retail: 'Online shopping', wholesale: 'Warehouse clubs', home_improvement: 'Home improvement',
  entertainment: 'Entertainment', phone_internet: 'Phone & internet', utilities: 'Utilities', department_stores: 'Department stores',
  fitness: 'Fitness', other: 'Everything else',
};

export function catMeta(id) {
  const c = byId.get(id);
  return {
    id,
    label: c?.label || (id ? id.replace(/_/g, ' ').replace(/^\w/, m => m.toUpperCase()) : 'Everything else'),
    icon: hasIcon(c?.icon) ? c.icon : hasIcon(id) ? id : 'other',
    blurb: c?.blurb || '',
    short: SHORT[id] || c?.label || 'Everything else',
  };
}
export const allCategories = () => CATEGORIES;

export const money = (n, o) => fmtMoney(n, o);
export const cents = n => fmtCents(n);
export { periodLabel, daysLeftLabel };

/** "4x Amex points" → "4x"; "3% cash back" → "3%". */
export function rateToken(headline = '') {
  const m = String(headline).match(/^\s*([\d.]+\s*[x%])/i);
  return m ? m[1].replace(/\s+/g, '') : String(headline).split(' ')[0] || '';
}

export function monthLabel(ym) {
  if (!ym) return '';
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m) return String(ym);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function shortDate(d) {
  // 'YYYY-MM-DD' must be read as a local calendar day (new Date('2026-12-05') is UTC midnight → Dec 4 in the US).
  const dt = d instanceof Date ? d : (d == null || d === '' ? new Date(NaN) : toDate(d));
  if (isNaN(dt)) return '';
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function quarterKey(date = new Date()) {
  return `${date.getFullYear()}-Q${Math.floor(date.getMonth() / 3) + 1}`;
}

/** Normalize feeScoreboard output: array with .totals, or {rows, totals}. */
export function scoreboard(fs) {
  const rows = Array.isArray(fs) ? fs : (fs?.rows || fs?.cards || []);
  let totals = (fs && !Array.isArray(fs) && fs.totals) || (Array.isArray(fs) && fs.totals) || null;
  if (!totals) {
    totals = rows.reduce((t, r) => ({ fee: t.fee + (r.fee || 0), captured: t.captured + (r.captured || 0), net: t.net + (r.net ?? ((r.captured || 0) - (r.fee || 0))) }), { fee: 0, captured: 0, net: 0 });
  }
  return { rows, totals };
}

export function remainingLine(hit) {
  if (!hit?.benefit) return '';
  const b = hit.benefit;
  return `You still have ${money(hit.remaining)} of ${b.name} ${periodLabel(b.period)}.`;
}

export const nowDate = () => new Date();
