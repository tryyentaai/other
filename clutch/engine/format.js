// Plain-English number formatting for Clutch.
import { idx } from './data.js';
import { shortDate } from './dates.js';

const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** money(10) → "$10", money(10.5) → "$10.50", money(1234) → "$1,234", money(-5) → "-$5".
 *  opts.whole forces no cents; opts.cents forces cents. */
export function money(n, opts = {}) {
  const v = Number(n) || 0;
  const neg = v < 0 ? '-' : '';
  const a = Math.abs(v);
  const roundCents = Math.round(a * 100) / 100;
  let useCents = opts.cents === true || (opts.whole !== true && roundCents % 1 !== 0 && a < 1000);
  if (opts.whole) useCents = false;
  return neg + '$' + (useCents ? fmt2.format(roundCents) : fmt0.format(Math.round(a)));
}

/** cents(6.4) → "6.4¢", cents(3) → "3¢", cents(0.66) → "0.7¢". */
export function cents(n) {
  const v = Math.round((Number(n) || 0) * 10) / 10;
  return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + '¢';
}

/** 4 → "4", 1.5 → "1.5", 2.25 → "2.25" */
export function num(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Number.isInteger(v) ? String(v) : String(v);
}

function programOf(program) {
  if (program && typeof program === 'object') return program;
  return idx().programs[program] || null;
}

export function isCashProgram(program) {
  const p = programOf(program);
  if (typeof program === 'string' && program === 'CASH') return true;
  return !!p && (p.unit === '%' || p.unit === 'cash');
}

/** rateLabel(4, 'MR') → "4x Amex points"; rateLabel(3, 'CASH') → "3% cash back". */
export function rateLabel(rate, program) {
  const p = programOf(program);
  if (isCashProgram(program)) return `${num(rate)}% ${p && p.short && p.short !== '%' ? p.short : 'cash back'}`;
  const short = (p && (p.short || p.name)) || 'points';
  return `${num(rate)}x ${short}`;
}

/** Short form for sentences: "4x points" / "3% cash back" / "2x miles". */
export function rateShort(rate, program) {
  const p = programOf(program);
  if (isCashProgram(program)) return `${num(rate)}% cash back`;
  const unit = (p && p.unit && p.unit !== '%') ? p.unit : 'points';
  return `${num(rate)}x ${unit}`;
}

export function plural(n, word, pluralWord) {
  const w = n === 1 ? word : (pluralWord || word + 's');
  return `${n} ${w}`;
}

/** 0 → "Last day", 1 → "1 day left", 9 → "9 days left", negative → "Ended". */
export function daysLeftLabel(days) {
  if (days == null || !isFinite(days)) return '';
  if (days < 0) return 'Ended';
  if (days === 0) return 'Last day';
  return `${plural(days, 'day')} left`;
}

export function periodLabel(period) {
  return ({
    month: 'this month', quarter: 'this quarter', half: 'this half of the year', year: 'this year',
    cardyear: 'this card year', every4y: 'this 4-year window', every5y: 'this 5-year window', once: 'once',
  })[period] || 'this period';
}

export function perPeriod(period) {
  return ({
    month: 'a month', quarter: 'a quarter', half: 'every 6 months', year: 'a year',
    cardyear: 'a card year', every4y: 'every 4 years', every5y: 'every 5 years',
  })[period] || '';
}

/** 120 m → "390 ft", 1200 m → "0.7 mi" */
export function distance(meters) {
  const m = Number(meters) || 0;
  const ft = m * 3.28084;
  if (ft < 1000) return `${Math.max(10, Math.round(ft / 10) * 10)} ft`;
  return `${(m / 1609.344).toFixed(1)} mi`;
}

export function pct(x) { return `${Math.round((Number(x) || 0) * 100)}%`; }

export { shortDate as dateLabel };
