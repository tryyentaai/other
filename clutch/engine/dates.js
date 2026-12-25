// Timezone-safe local-date helpers. All "dates" in Clutch are calendar days in
// the user's local time zone; we never round-trip through UTC for day math.

const pad = n => String(n).padStart(2, '0');

/** Coerce Date | 'YYYY-MM-DD' | 'YYYY-MM' | ISO string | ms | undefined → Date (local). */
export function toDate(d) {
  if (d instanceof Date) return new Date(d.getTime());
  if (d == null || d === '') return new Date();
  if (typeof d === 'number') return new Date(d);
  const s = String(d).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, 1);
  const t = new Date(s);
  return isNaN(t) ? new Date() : t;
}

export function startOfDay(d) { const x = toDate(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
export function ymd(d) { const x = toDate(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
export function ym(d) { const x = toDate(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; }
export function addDays(d, n) { const x = startOfDay(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + n); }
export function addMonths(d, n) { const x = startOfDay(d); return new Date(x.getFullYear(), x.getMonth() + n, 1); }
/** Whole calendar days from a to b (b - a), DST-safe. */
export function daysBetween(a, b) {
  const A = startOfDay(a), B = startOfDay(b);
  return Math.round((Date.UTC(B.getFullYear(), B.getMonth(), B.getDate()) - Date.UTC(A.getFullYear(), A.getMonth(), A.getDate())) / 86400000);
}
export function quarterOf(d) { return Math.floor(toDate(d).getMonth() / 3) + 1; }
export function quarterKey(d) { const x = toDate(d); return `${x.getFullYear()}-Q${quarterOf(x)}`; }
export function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
export function lastDayOfMonth(y, m0) { return new Date(y, m0 + 1, 0).getDate(); }

/** 'YYYY-MM' → { y, m0 } or null. */
export function parseYM(s) {
  const m = /^(\d{4})-(\d{1,2})/.exec(String(s || ''));
  if (!m) return null;
  const mo = +m[2];
  if (mo < 1 || mo > 12) return null;
  return { y: +m[1], m0: mo - 1 };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Dec 31" (adds year if different from `ref`'s year). */
export function shortDate(d, ref) {
  const x = toDate(d);
  const s = `${MONTHS[x.getMonth()]} ${x.getDate()}`;
  if (ref && toDate(ref).getFullYear() !== x.getFullYear()) return `${s}, ${x.getFullYear()}`;
  return s;
}
