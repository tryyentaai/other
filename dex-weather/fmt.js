// Display formatting. Data is metric internally; convert only here.
export const cToF = (c) => c * 9 / 5 + 32;
export const kphToMph = (k) => k * 0.621371;
export const mmToIn = (mm) => mm / 25.4;

export function temp(c, units = 'us', withUnit = false) {
  if (c == null || Number.isNaN(c)) return '—';
  const v = Math.round(units === 'us' ? cToF(c) : c);
  return withUnit ? `${v}°${units === 'us' ? 'F' : 'C'}` : `${v}°`;
}
export function tempNum(c, units = 'us') { return c == null ? null : Math.round(units === 'us' ? cToF(c) : c); }

export function wind(kph, units = 'us') {
  if (kph == null) return '—';
  return units === 'us' ? `${Math.round(kphToMph(kph))} mph` : `${Math.round(kph)} km/h`;
}
export function windNum(kph, units = 'us') { return kph == null ? null : Math.round(units === 'us' ? kphToMph(kph) : kph); }

export function precip(mm, units = 'us') {
  if (mm == null) return '—';
  if (units === 'us') {
    const i = mmToIn(mm);
    if (i > 0 && i < 0.01) return '<0.01 in';
    return `${i.toFixed(2)} in`;
  }
  if (mm > 0 && mm < 0.1) return '<0.1 mm';
  return `${mm.toFixed(1)} mm`;
}
export function snow(cm, units = 'us') {
  if (cm == null) return '—';
  return units === 'us' ? `${(cm / 2.54).toFixed(1)} in` : `${cm.toFixed(1)} cm`;
}
export function dist(km, units = 'us') {
  if (km == null) return '—';
  return units === 'us' ? `${Math.round(km * 0.621371)} mi` : `${Math.round(km)} km`;
}
export const pct = (n) => (n == null ? '—' : `${Math.round(n)}%`);

export function compass(deg) {
  if (deg == null) return '';
  const d = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return d[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

// ---- time, always in the place's own time zone ----
const cache = new Map();
function dtf(tz, opts) {
  const k = tz + JSON.stringify(opts);
  if (!cache.has(k)) cache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }));
  return cache.get(k);
}
export const time = (epoch, tz) => dtf(tz, { hour: 'numeric', minute: '2-digit' }).format(epoch);        // 6:42 PM
export const hour = (epoch, tz) => dtf(tz, { hour: 'numeric' }).format(epoch).replace(' ', '');       // 6PM
export const weekday = (epoch, tz) => dtf(tz, { weekday: 'long' }).format(epoch);                     // Tuesday
export const weekdayShort = (epoch, tz) => dtf(tz, { weekday: 'short' }).format(epoch);               // Tue
export const dateShort = (epoch, tz) => dtf(tz, { month: 'short', day: 'numeric' }).format(epoch);    // Dec 1
export const tzAbbr = (epoch, tz) => (dtf(tz, { timeZoneName: 'short' }).formatToParts(epoch).find(p => p.type === 'timeZoneName') || {}).value || '';
export function localHour(epoch, tz) {                // 0–23 in the place's zone
  const h = Number(dtf(tz, { hour: 'numeric', hourCycle: 'h23' }).format(epoch));
  return h === 24 ? 0 : h;
}
export function localDayKey(epoch, tz) {              // 'YYYY-MM-DD' in the place's zone
  const p = dtf(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(epoch);
  const g = (t) => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
// "in 25 min", "around 4 PM", "tomorrow morning"
export function relative(epoch, nowEpoch, tz) {
  const mins = Math.round((epoch - nowEpoch) / 60000);
  if (mins <= 2) return 'right now';
  if (mins < 60) return `in about ${Math.max(5, Math.round(mins / 5) * 5)} minutes`;
  const sameDay = localDayKey(epoch, tz) === localDayKey(nowEpoch, tz);
  const h = hour(epoch, tz).replace('AM', ' AM').replace('PM', ' PM');
  if (sameDay) return `around ${h}`;
  const tomorrow = localDayKey(nowEpoch + 86400000, tz) === localDayKey(epoch, tz);
  return tomorrow ? `tomorrow around ${h}` : `${weekday(epoch, tz)} around ${h}`;
}

export function aqiCategory(a) {
  if (a == null) return null;
  if (a <= 50) return { label: 'Good', color: '#3aa65a' };
  if (a <= 100) return { label: 'Moderate', color: '#d9b300' };
  if (a <= 150) return { label: 'Unhealthy for sensitive groups', color: '#e67e22' };
  if (a <= 200) return { label: 'Unhealthy', color: '#d9302c' };
  if (a <= 300) return { label: 'Very unhealthy', color: '#8e44ad' };
  return { label: 'Hazardous', color: '#7e0023' };
}
export function uvCategory(u) {
  if (u == null) return null;
  if (u < 3) return 'Low'; if (u < 6) return 'Moderate'; if (u < 8) return 'High'; if (u < 11) return 'Very high'; return 'Extreme';
}
