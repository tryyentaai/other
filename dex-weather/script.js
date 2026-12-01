// script.js — Dex Gale's voice. Turns a normalized Forecast (see SPEC.md) into briefing beats and
// Ask-Dex answers. Deterministic: variation is seeded by place name + the place's local date.
// Every number Dex says is also present in that beat's `card`, so the screen always backs him up.
//
// ── Card shape (generic, so the app can render any card the same way) ─────────────────────────
//   card = { kind, title, icon?, big?, sub?, stats?: [{label, value}],
//            hours?: [{label, icon, temp, pop}], days?: [{label, icon, hi, lo, pop, snow?, highlight?}],
//            note?, ...kind-specific extras (when, window, verdict, severity, url, ...) }
//   All values in cards are display-ready strings, already in the requested units.
//
// ── Thresholds (stored metric; imperial equivalents noted) ────────────────────────────────────
//   Wet hour .............. pop ≥ 40%  OR  precip ≥ 0.1 mm in the hour (or a wet condition with no pop)
//   Umbrella: yes ......... peak pop ≥ 50% or any hour ≥ 0.5 mm or rain in the next-hour data
//             maybe ....... peak pop 30–49%          no .... peak pop < 30%   (window: next 12 hours)
//   Umbrella pointless .... gusts ≥ 64 km/h (40 mph) → hooded rain jacket instead
//   Notable wind .......... sustained ≥ 24 km/h (15 mph) or gusts ≥ 40 km/h (25 mph)
//   Feels-like mentioned .. differs from air temp by ≥ 3°F (≥ 2°C in metric)
//   Jacket tiers (coldest feels-like in window):
//       < 0°C / 32°F heavy coat · < 7.2°C / 45°F real coat · < 14.4°C / 58°F light jacket
//       < 20°C / 68°F long sleeves · else none (> 32.2°C / 90°F = "dress for heat")
//   Outfit: beanie+scarf when feels < 4.4°C (40°F); fan when feels > 32.2°C (90°F);
//           sunglasses when daytime & clear/mostly clear/partly cloudy & dry;
//           raincoat for heavy rain, storms, hail, freezing rain, or rain with gusts ≥ 40 mph.
//   Comfortable outside ... feels 12.8–26.7°C (55–80°F), pop < 30%, wind < 24 km/h (15 mph), daylight
//   Golf .................. ≥ 4 consecutive dry daylight hours, feels 10–32.2°C (50–90°F), wind < 24 km/h
//   Kids at the park ...... dry daylight, pop < 30%, feels 7.2–32.2°C (45–90°F); UV note at UV ≥ 6
//   Run ................... best hour 5 AM–9 PM in next 24h; ideal feels 7–15.5°C (45–60°F);
//                           penalties for dew point > 18°C (65°F), rain, wind, dark; heat warning at
//                           feels ≥ 29.4°C (85°F); ice warning at ≤ 0°C with recent/ongoing precip; AQI > 100
//   Air beat .............. US AQI > 100 or UV ≥ 8 during remaining daylight
//   Week "big swing" ...... day-to-day high change ≥ 8.3°C (15°F)

import { cond } from './conditions.js';
import * as F from './fmt.js';

const HOUR = 3600e3;

export const THRESHOLDS = {
  wetPop: 40, wetMm: 0.1,
  umbrellaYesPop: 50, umbrellaYesMm: 0.5, umbrellaMaybePop: 30,
  windNotableKph: 24, gustNotableKph: 40, gustNoUmbrellaKph: 64,
  feelsDiffUS: 3, feelsDiffMetric: 2,
  coldOutfitC: 4.4, hotOutfitC: 32.2,
  comfyLoC: 12.8, comfyHiC: 26.7, calmKph: 24, lightWindKph: 16,
  jacketHeavyC: 0, jacketCoatC: 7.2, jacketLightC: 14.4, jacketLayerC: 20,
  golf: { hours: 4, loC: 10, hiC: 32.2, windKph: 24, pop: 30 },
  kids: { loC: 7.2, hiC: 32.2, pop: 30, uvNote: 6 },
  run: { idealLoC: 7, idealHiC: 15.5, dewC: 18, heatC: 29.4 },
  aqiAlert: 100, uvAlert: 8, bigSwingC: 8.3, snowMentionCm: 0.5,
};
const T = THRESHOLDS;

export const QUESTIONS = [
  { id: 'umbrella', label: 'Umbrella?' },
  { id: 'jacket', label: 'Jacket?' },
  { id: 'tomorrow', label: 'Tomorrow?' },
  { id: 'weekend', label: 'This weekend?' },
  { id: 'outside', label: 'Best time outside?' },
  { id: 'golf', label: 'Golf today?' },
  { id: 'kids', label: 'Park with the kids?' },
  { id: 'run', label: 'Run?' },
];

// ── small utilities ──────────────────────────────────────────────────────────────────────────
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sysTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const maxBy = (arr, f) => arr.reduce((b, x) => (isNum(f(x)) && (b == null || f(x) > f(b)) ? x : b), null);
const minBy = (arr, f) => arr.reduce((b, x) => (isNum(f(x)) && (b == null || f(x) < f(b)) ? x : b), null);
const nums = (arr) => arr.filter(isNum);
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (arr, seed, salt) => arr[hash(`${seed}|${salt}`) % arr.length];
const hrLabel = (e, tz) => F.hour(e, tz).replace(/(AM|PM)$/, ' $1');            // "4 PM"
const pctS = (n) => `${Math.round(n)}%`;
const feelsOf = (h) => (isNum(h?.feelsC) ? h.feelsC : h?.tempC);
const stat = (label, value) => ({ label, value });
const SUNNY = ['clear', 'mostly-clear', 'partly-cloudy'];
const HEAVY = ['rain-heavy', 'thunder', 'thunder-severe', 'hail', 'freezing-rain'];

function dewPoint(tC, rh) {
  if (!isNum(tC) || !isNum(rh) || rh <= 0) return null;
  const a = 17.27, b = 237.7, g = Math.log(rh / 100) + (a * tC) / (b + tC);
  return (b * g) / (a - g);
}

function ctxOf(fc, opts = {}) {
  const u = opts.units === 'metric' ? 'metric' : 'us';
  const tz = fc?.place?.tz || sysTz();
  const now = isNum(fc?.now?.epoch) ? fc.now.epoch : isNum(fc?.fetchedAt) ? fc.fetchedAt : Date.now();
  const hourly = (Array.isArray(fc?.hourly) ? fc.hourly : []).filter((h) => h && isNum(h.epoch) && isNum(h.tempC)).sort((a, b) => a.epoch - b.epoch);
  const daily = (Array.isArray(fc?.daily) ? fc.daily : []).filter((d) => d && isNum(d.epoch)).sort((a, b) => a.epoch - b.epoch);
  const name = fc?.place?.name || 'here';
  const ctx = {
    fc, u, tz, now, hourly, daily, name,
    upcoming: hourly.filter((h) => h.epoch + HOUR > now),
    seed: `${name}|${F.localDayKey(now, tz)}`,
    lh: F.localHour(now, tz),
    t: (c) => F.temp(c, u),
    tn: (c) => F.tempNum(c, u),
    w: (k) => F.wind(k, u),
    hr: (e) => hrLabel(e, tz),
    key: (e) => F.localDayKey(e, tz),
  };
  ctx.severe = (Array.isArray(fc?.alerts) ? fc.alerts : []).some((a) => a && a.event && (a.severity === 'Severe' || a.severity === 'Extreme') && (!isNum(a.ends) || a.ends > now));
  ctx.todayKey = ctx.key(now);
  ctx.tomorrowKey = ctx.key(now + 24 * HOUR);
  return ctx;
}

function dayFor(ctx, epoch) { const k = ctx.key(epoch); return ctx.daily.find((d) => ctx.key(d.epoch) === k) || null; }
function dayIndex(ctx, d) { const k = ctx.key(d.epoch); return k === ctx.todayKey ? 0 : k === ctx.tomorrowKey ? 1 : 2; }
function dayName(ctx, d) { const i = dayIndex(ctx, d); return i === 0 ? 'today' : i === 1 ? 'tomorrow' : F.weekday(d.epoch, ctx.tz); }
function dayShort(ctx, d) { const i = dayIndex(ctx, d); return i === 0 ? 'Today' : i === 1 ? 'Tmrw' : F.weekdayShort(d.epoch, ctx.tz); }

function isDaylight(ctx, h) {
  const d = dayFor(ctx, h.epoch);
  if (d && isNum(d.sunrise) && isNum(d.sunset)) return h.epoch >= d.sunrise - 15 * 60e3 && h.epoch + HOUR <= d.sunset + 30 * 60e3;
  if (typeof h.isDay === 'boolean') return h.isDay;
  const lh = F.localHour(h.epoch, ctx.tz);
  return lh >= 7 && lh <= 17;
}
function wetHour(h) {
  if (!h) return false;
  if (isNum(h.pop) && h.pop >= T.wetPop) return true;
  if (isNum(h.precipMm) && h.precipMm >= T.wetMm) return true;
  return !isNum(h.pop) && !isNum(h.precipMm) && cond(h.cond).wet && !!h.cond;
}
function precipWord(k, tempC) {
  const c = k ? cond(k) : null;
  if (c?.storm) return 'Storms';
  if (k === 'freezing-rain') return 'Freezing rain';
  if (k === 'sleet') return 'Sleet';
  if (c?.frozen) return 'Snow';
  if (isNum(tempC) && tempC <= 0.5) return 'Snow';
  return 'Rain';
}
const sv = (word) => (word === 'Storms' ? '' : 's');            // verb agreement: "Rain starts" / "Storms start"
const isAre = (word) => (word === 'Storms' ? 'are' : 'is');
const chanceWord = (word) => (word === 'Storms' ? 'storm' : word.toLowerCase());   // "storm chance", "snow chance"
const aPct = (n) => (/^(8|11|18)/.test(String(Math.round(n))) ? 'an' : 'a');
function hoursOfDay(ctx, key) { return ctx.hourly.filter((h) => ctx.key(h.epoch) === key); }
function contiguous(hours) {                                   // split into runs of consecutive hours
  const runs = []; let cur = [];
  for (const h of hours) { if (cur.length && h.epoch - cur[cur.length - 1].epoch !== HOUR) { runs.push(cur); cur = []; } cur.push(h); }
  if (cur.length) runs.push(cur);
  return runs;
}
function firstWetStretch(hours) {
  const i = hours.findIndex(wetHour); if (i < 0) return null;
  let j = i; while (j + 1 < hours.length && wetHour(hours[j + 1]) && hours[j + 1].epoch - hours[j].epoch === HOUR) j++;
  return { start: hours[i], end: hours[j], stopEpoch: hours[j].epoch + HOUR, closed: j + 1 < hours.length };
}

function outfitFor({ feelsMin = null, feelsMax = null, conds = [], isDay = true, gustMax = null, wet = false }) {
  const keys = conds.filter(Boolean);
  const cs = keys.map(cond);
  const anyWet = wet || cs.some((c) => c.wet);
  const allFrozen = cs.length > 0 && cs.filter((c) => c.wet).every((c) => c.frozen) && cs.some((c) => c.wet);
  const gusty = isNum(gustMax) && gustMax >= T.gustNoUmbrellaKph;
  const sunny = isDay && keys.length > 0 && keys.every((k) => SUNNY.includes(k)) && !anyWet;
  const cold = isNum(feelsMin) && feelsMin < T.coldOutfitC;
  return {
    sunglasses: !!sunny,
    umbrella: anyWet && !allFrozen && !gusty,
    beanie: cold, scarf: cold,
    fan: isNum(feelsMax) && feelsMax > T.hotOutfitC,
    raincoat: keys.some((k) => HEAVY.includes(k)) || (anyWet && gusty),
  };
}
function fxFor(k, isDay, windy) {
  const c = cond(k);
  if (!k) return isDay ? 'none' : 'night';
  if (c.storm) return 'storm';
  if (c.wet && c.frozen) return 'snow';
  if (c.wet) return 'rain';
  if (['fog', 'haze', 'smoke'].includes(k)) return 'fog';
  if (windy || k === 'windy') return 'wind';
  if (!isDay) return 'night';
  if (SUNNY.includes(k)) return 'sun';
  return 'none';
}
function dominant(keys) {
  const counts = {}; let best = null;
  for (const k of keys.filter(Boolean)) { counts[k] = (counts[k] || 0) + 1; if (!best || counts[k] > counts[best]) best = k; }
  return best;
}

// ── jacket verdict ───────────────────────────────────────────────────────────────────────────
function jacket(feelsMin, feelsMax) {
  if (!isNum(feelsMin)) return null;
  if (feelsMin < T.jacketHeavyC) return { tier: 'heavy', verdict: 'Heavy coat.', wear: 'Heavy coat, hat, gloves. The whole kit.' };
  if (feelsMin < T.jacketCoatC) return { tier: 'coat', verdict: 'Yes. A real coat.', wear: 'Real coat. Not the cute one.' };
  if (feelsMin < T.jacketLightC) return { tier: 'light', verdict: 'Yes, a light one.', wear: 'Light jacket or a hoodie.' };
  if (feelsMin < T.jacketLayerC) return { tier: 'layer', verdict: 'Probably not. Long sleeves will do.', wear: 'Long sleeves. Maybe a light layer for later.' };
  if (isNum(feelsMax) && feelsMax > T.hotOutfitC) return { tier: 'heat', verdict: 'No. Dress for heat.', wear: 'Dress for heat. Light colors, breathable stuff.' };
  return { tier: 'none', verdict: 'No jacket needed.', wear: 'No jacket needed.' };
}

// ── line banks (Dex's voice) ─────────────────────────────────────────────────────────────────
const NOW_PHRASE = {
  'clear': 'and clear', 'mostly-clear': 'and mostly clear', 'partly-cloudy': 'and partly cloudy',
  'mostly-cloudy': 'and mostly cloudy', 'cloudy': 'and cloudy', 'fog': 'and foggy', 'haze': 'and hazy',
  'smoke': 'and smoky', 'drizzle': 'with some drizzle', 'rain-light': 'with light rain', 'rain': 'and raining',
  'rain-heavy': 'and pouring', 'freezing-rain': 'with freezing rain', 'sleet': 'with sleet',
  'snow-light': 'with light snow', 'snow': 'and snowing', 'snow-heavy': 'with heavy snow',
  'thunder': 'with thunderstorms', 'thunder-severe': 'with severe storms', 'hail': 'with hail', 'windy': 'and windy',
};
const FLAVOR = {
  storm: ["If you hear thunder, you're close enough. Go inside.", 'Keep your phone charged and an eye on the sky.'],
  snow: ['Roads get slick. Leave early, drive slow.', "Kids will love it. The driveway won't.", 'Pretty to look at. Less fun to drive in.'],
  rain: ["Shoes you don't mind getting wet.", 'Good day for indoor plans.', 'Wet roads, so give yourself a few extra minutes.'],
  soon: ['Enjoy the dry while it lasts.', 'Dry for now. Key words: for now.', "If you're heading out, head out soon."],
  fog: ['Headlights on, following distance up.', "Pretty, but drive like you can't see much. Because you can't."],
  wind: ['Hold onto anything light.', 'Umbrellas lose today. Go with a hood.', "Your hair's a lost cause. Accept it."],
  hot: ["It's not warm. It's hot.", "Water before you're thirsty.", 'Shade is your friend. Act like it.'],
  cold: ['Cold. Dress like you mean it.', 'Hands-in-pockets kind of day.', 'Give the car a minute to warm up.'],
  crisp: ['Crisp. Sunny, but bring a layer.', "Bright and cool. Don't let the sun fool you.", 'Jacket weather that looks like beach weather.'],
  warm: ['Warm one. Shade and water.', 'Sun has some bite today.', 'Shorts weather. Sunscreen too.'],
  nice: ['Honestly? Nice one.', 'Not much to complain about. I tried.', 'This is the kind of day people move for.'],
  gray: ['Gray, but harmless.', 'Flat light, no drama.', 'Not pretty. Not a problem.'],
  night: ['Quiet one out there.', 'Calm night. Nothing to report, which is the point.'],
};
const TONIGHT_FLAVOR = {
  frost: ['Frost by morning. Keep the scraper handy.', 'Below freezing, so give the windshield a few extra minutes.'],
  cold: ['Extra blanket kind of night.', "Cold one. Plants in, if you've got any."],
  wet: ['Leave the patio cushions inside.', 'Good night to be in early.'],
  calm: ['Sleep weather.', "Nothing keeping you up but you.", 'Easy night.'],
  mild: ["Windows-cracked kind of night, if you're into that.", 'Sweater on the porch kind of night.'],
  warm: ['Warm one. Fan on, sheets off.', "Doesn't cool off much. AC earns its keep."],
};
function tonightBank(lowC) { return lowC <= 0 ? 'frost' : lowC < 7 ? 'cold' : lowC < 13 ? 'calm' : lowC < 20 ? 'mild' : 'warm'; }

function vibe(ctx, k, feelsC, windKph, gustKph, isDay) {
  const c = cond(k);
  if (k && c.storm) return 'storm';
  if (k && c.wet && c.frozen) return 'snow';
  if (k && c.wet) return 'rain';
  if (['fog', 'haze', 'smoke'].includes(k)) return 'fog';
  if ((isNum(windKph) && windKph >= T.windNotableKph) || (isNum(gustKph) && gustKph >= T.gustNotableKph) || k === 'windy') return 'wind';
  const tempC = ctx?.fc?.now?.tempC;
  if ((isNum(feelsC) && feelsC > T.hotOutfitC) || (isNum(tempC) && tempC > T.hotOutfitC && feelsC === feelsOf(ctx.fc.now))) return 'hot';
  if (isNum(feelsC) && feelsC >= 27 && isDay) return 'warm';
  if (isNum(feelsC) && feelsC < T.coldOutfitC) return 'cold';
  if (!isDay) return 'night';
  if (SUNNY.includes(k) && isNum(feelsC) && feelsC >= 13) return 'nice';
  if (SUNNY.includes(k)) return 'crisp';
  return 'gray';
}
const moodForVibe = { storm: 'concerned', snow: 'concerned', rain: 'chill', soon: 'smirk', fog: 'chill', wind: 'smirk', hot: 'concerned', warm: 'pleased', cold: 'smirk', crisp: 'pleased', nice: 'pleased', gray: 'chill', night: 'sleepy' };
const hasPrecipData = (h) => !!h && (isNum(h.pop) || isNum(h.precipMm) || !!h.cond);
const FROZEN_WORDS = ['Snow', 'Sleet', 'Freezing rain'];
const isFrozenWord = (w) => FROZEN_WORDS.includes(w);
// Night-aware icon: no suns after dark.
function iconFor(k, isDay) {
  if (!k) return null;
  if (isDay === false) { if (k === 'clear' || k === 'mostly-clear') return '🌙'; if (k === 'partly-cloudy') return '☁️'; }
  return cond(k).icon;
}
function hourIsDay(ctx, h) { return typeof h.isDay === 'boolean' ? h.isDay : isDaylight(ctx, h); }
const hourCell = (ctx, h) => ({ epoch: h.epoch, label: ctx.hr(h.epoch), icon: iconFor(h.cond, hourIsDay(ctx, h)), temp: ctx.t(h.tempC), pop: isNum(h.pop) ? pctS(h.pop) : null });
// Wet run starting at upcoming[idx], measured over ALL upcoming hours so every beat agrees on the stop time.
function wetRunFrom(ctx, idx, forceFirst = false) {
  const up = ctx.upcoming;
  if (idx < 0 || idx >= up.length || !(forceFirst || wetHour(up[idx]))) return null;
  let j = idx;
  while (j + 1 < up.length && wetHour(up[j + 1]) && up[j + 1].epoch - up[j].epoch === HOUR) j++;
  return { start: up[idx], end: up[j], stopEpoch: up[j].epoch + HOUR, closed: j + 1 < up.length, lastEpoch: up[up.length - 1].epoch + HOUR };
}
// Precip type for a set of hours (first wet one wins), as the word Dex uses.
function precipTypeOf(hours, fallbackCond = null, fallbackTemp = null) {
  const w = hours.find(wetHour) || maxBy(hours.filter((h) => isNum(h.pop)), (h) => h.pop);
  return w ? precipWord(w.cond, w.tempC) : precipWord(fallbackCond, fallbackTemp);
}
// gear advice for a precip type
function gearFor(word, gustKph) {
  if (word === 'Storms') return 'Stay inside if you can.';
  if (word === 'Snow' || word === 'Sleet' || word === 'Freezing rain') return 'Boots, and take it slow.';
  if (isNum(gustKph) && gustKph >= T.gustNoUmbrellaKph) return 'Rain jacket, not an umbrella.';
  return 'Umbrella.';
}

function fmtWhen(ctx, e) {
  const k = ctx.key(e);
  if (k === ctx.todayKey) return F.time(e, ctx.tz);
  if (k === ctx.tomorrowKey) return `tomorrow ${F.time(e, ctx.tz)}`;
  return `${F.weekday(e, ctx.tz)} ${F.time(e, ctx.tz)}`;
}
function firstSentence(s, max = 140) {
  if (!s || typeof s !== 'string') return null;
  const clean = s.replace(/\s+/g, ' ').replace(/^[*\s.]+/, '').trim();
  if (!clean) return null;
  const m = clean.match(/^(.+?[.!?])(\s|$)/);
  let out = m ? m[1] : clean;
  if (out.length > max) { out = out.slice(0, max - 1); out = out.slice(0, out.lastIndexOf(' ')) + '…'; }
  return cap(out);
}

// ── beats ────────────────────────────────────────────────────────────────────────────────────
function beatAlert(ctx, list, severe) {
  const a = list[0];
  if (!a || !a.event) return null;
  const { tz } = ctx;
  const onset = isNum(a.onset) ? a.onset : null, ends = isNum(a.ends) ? a.ends : null;
  const lines = [];
  const where = `the ${ctx.name} area`;
  if (onset && onset > ctx.now + 5 * 60e3 && ends) lines.push(`${a.event} for ${where}, ${fmtWhen(ctx, onset)} until ${fmtWhen(ctx, ends)}.`);
  else if (ends) lines.push(`${a.event} for ${where} until ${fmtWhen(ctx, ends)}.`);
  else lines.push(`${a.event} for ${where}.`);
  // Apple Weather alerts often have headline === event and no instruction/description: never repeat the event, never invent.
  const sameAsEvent = (s) => !s || s.replace(/\W+/g, '').toLowerCase() === a.event.replace(/\W+/g, '').toLowerCase();
  const instr = firstSentence(a.instruction) || (sameAsEvent(a.headline) ? null : firstSentence(a.headline));
  lines.push(instr || 'Details are on the card.');
  const more = list.length - 1;
  if (more > 0) lines.push(more === 1 ? 'One more alert is on the card.' : `${more} more alerts are on the card.`);
  else if (severe && instr) lines.push('Take it seriously. Details are on the card.');
  const window = [onset ? fmtWhen(ctx, onset) : null, ends ? fmtWhen(ctx, ends) : null];
  const k = ctx.fc.now?.cond || null;
  const stormy = /thunder|tornado|hurricane|tropical/i.test(a.event);
  return {
    id: 'alert', title: severe ? 'Weather alert' : 'Heads up',
    lines, mood: severe ? 'serious' : 'concerned', pose: 'stand',
    outfit: { ...outfitFor({ conds: [k], isDay: !!ctx.fc.now?.isDay, gustMax: ctx.fc.now?.gustKph }), sunglasses: false },
    fx: stormy ? 'storm' : fxFor(k, !!ctx.fc.now?.isDay, false),
    card: {
      kind: 'alert', title: a.event, icon: '⚠️', severity: a.severity || 'Unknown',
      window: window.filter(Boolean).join(' – ') || null,
      starts: window[0], ends: window[1],
      headline: a.headline && !sameAsEvent(a.headline) ? a.headline : null, instruction: a.instruction || null, description: a.description || null,
      sender: a.sender || null, url: a.url || null,
      others: list.slice(1).map((x) => x.event).filter(Boolean),
      moreCount: more > 0 ? String(more) : null,
    },
  };
}

function beatNow(ctx) {
  const n = ctx.fc.now;
  if (!n || !isNum(n.tempC)) return null;
  const { t, w, u } = ctx;
  const k = n.cond || null;
  const c = cond(k);
  const isDay = n.isDay !== false;
  const ph = k ? NOW_PHRASE[k] || 'out there' : null;
  const lines = [ph ? pick([`${t(n.tempC)} ${ph}.`, `Right now, ${t(n.tempC)} ${ph}.`, `It's ${t(n.tempC)} ${ph}.`], ctx.seed, 'open') : `${t(n.tempC)} right now.`];
  const stats = [];
  const second = [];
  const diff = isNum(n.feelsC) ? Math.abs(ctx.tn(n.feelsC) - ctx.tn(n.tempC)) : 0;
  const windy = (isNum(n.windKph) && n.windKph >= T.windNotableKph) || (isNum(n.gustKph) && n.gustKph >= T.gustNotableKph);
  if (isNum(n.feelsC) && diff >= (u === 'us' ? T.feelsDiffUS : T.feelsDiffMetric)) {
    let why = '';
    if (n.feelsC < n.tempC && windy) why = ' with the wind';
    else if (n.feelsC > n.tempC && isNum(n.humidity) && n.humidity >= 50) why = ' with the humidity';
    second.push(`Feels like ${t(n.feelsC)}${why}.`);
  }
  if (windy) {
    const dir = isNum(n.windDeg) ? F.compass(n.windDeg) : '';
    let s = isNum(n.windKph) ? `Wind ${dir ? `out of the ${dir} ` : ''}at ${w(n.windKph)}` : 'Wind';
    if (isNum(n.gustKph) && n.gustKph >= T.gustNotableKph) s += isNum(n.windKph) ? `, gusts to ${w(n.gustKph)}` : ` gusting to ${w(n.gustKph)}`;
    second.push(`${s}.`);
  }
  if (second.length) lines.push(second.join(' '));
  let v = vibe(ctx, k, feelsOf(n), n.windKph, n.gustKph, isDay);
  const soonWet = !c.wet && ctx.upcoming.slice(0, 3).some((h) => h.epoch > ctx.now && wetHour(h));
  const minsSoon = !c.wet && (ctx.fc.nextHour?.minutes || []).some((m) => isNum(m.mmHr) && m.mmHr >= 0.1 && (!isNum(m.chance) || m.chance >= 30));
  if ((soonWet || minsSoon) && ['nice', 'warm', 'crisp', 'gray', 'night', 'cold', 'hot'].includes(v)) v = 'soon';
  if (lines.length < 3 && k) lines.push(pick(FLAVOR[v], ctx.seed, 'now'));

  if (isNum(n.feelsC)) stats.push(stat('Feels like', t(n.feelsC)));
  if (isNum(n.windKph)) stats.push(stat('Wind', `${isNum(n.windDeg) ? F.compass(n.windDeg) + ' ' : ''}${w(n.windKph)}`));
  if (isNum(n.gustKph)) stats.push(stat('Gusts', w(n.gustKph)));
  if (isNum(n.humidity)) stats.push(stat('Humidity', F.pct(n.humidity)));
  if (isNum(n.dewC)) stats.push(stat('Dew point', t(n.dewC)));
  if (isNum(n.uv)) stats.push(stat('UV', `${Math.round(n.uv)} ${F.uvCategory(n.uv)}`));
  if (isNum(n.visibilityKm)) stats.push(stat('Visibility', F.dist(n.visibilityKm, u)));
  if (isNum(n.pressureHpa)) stats.push(stat('Pressure', u === 'us' ? `${(n.pressureHpa * 0.02953).toFixed(2)} inHg` : `${Math.round(n.pressureHpa)} hPa`));
  return {
    id: 'now', title: 'Right now', lines,
    mood: moodForVibe[v], pose: 'point',
    outfit: outfitFor({ feelsMin: feelsOf(n), feelsMax: feelsOf(n), conds: [k], isDay, gustMax: n.gustKph }),
    fx: fxFor(k, isDay, windy),
    card: { kind: 'now', title: 'Right now', icon: k ? c.icon : null, big: t(n.tempC), sub: k ? c.label : null, stats },
  };
}

function beatNext(ctx) {
  const { hr, tz, now } = ctx;
  const mins = (ctx.fc.nextHour?.minutes || []).filter((m) => m && isNum(m.epoch) && isNum(m.mmHr)).sort((a, b) => a.epoch - b.epoch);
  const hrs = ctx.upcoming.slice(0, 6);
  const hourlyKnown = hrs.some(hasPrecipData);
  if (!mins.length && !hourlyKnown) return null;
  const n = ctx.fc.now || {};
  const isDay = n.isDay !== false;
  const wetMin = (m) => m.mmHr >= 0.1 && (!isNum(m.chance) || m.chance >= 30);
  const nowWetCond = !!n.cond && cond(n.cond).wet;              // current condition is authoritative for "now"
  const card = {
    kind: 'nexthour', title: 'Next few hours', icon: null,
    hours: hrs.map((h) => hourCell(ctx, h)),
    headline: null, windowHours: null, when: null, startsAt: null, stopsAt: null, until: null, peakPop: null,
  };
  const peakH = maxBy(hrs, (h) => h.pop);
  if (peakH) card.peakPop = pctS(peakH.pop);
  const lines = [];
  const hoursTo = (e) => Math.max(1, Math.round((e - now) / HOUR));
  let wet = false, word;

  // Is it wet NOW? current condition, first minute, or the current hour's chance (≥ 40% / measurable).
  const curIdx = ctx.upcoming.findIndex((h) => h.epoch <= now && h.epoch + HOUR > now);
  const curHourWet = curIdx >= 0 && wetHour(ctx.upcoming[curIdx]);
  const ongoing = nowWetCond || (mins.length && wetMin(mins[0])) || curHourWet;

  if (ongoing) {
    wet = true;
    word = nowWetCond ? precipWord(n.cond, n.tempC) : precipTypeOf(curIdx >= 0 ? [ctx.upcoming[curIdx]] : [], n.cond, n.tempC);
    const gear = gearFor(word, n.gustKph);
    // Minute data can call an early stop, but only when the hourly agrees the following hour is dry.
    const run = wetRunFrom(ctx, Math.max(0, curIdx), true);
    const dryMin = mins.length && wetMin(mins[0]) && !nowWetCond ? mins.find((m, i) => i > 0 && !wetMin(m)) : null;
    const nextHourAfter = dryMin ? ctx.upcoming.find((h) => h.epoch <= dryMin.epoch && h.epoch + HOUR > dryMin.epoch) : null;
    if (dryMin && (!nextHourAfter || !wetHour(nextHourAfter) || nextHourAfter === ctx.upcoming[curIdx])) {
      card.when = F.relative(dryMin.epoch, now, tz); card.stopsAt = F.time(dryMin.epoch, tz);
      card.headline = `${word} let${sv(word)} up ${card.when}`; card.windowHours = Math.max(0.5, Math.round((dryMin.epoch - now) / HOUR * 2) / 2);
      lines.push(`${card.headline}.`, dryMin.epoch - now < 45 * 60e3 ? 'If you can wait it out, wait it out.' : gear);
    } else if (run && run.closed) {
      card.when = 'now'; card.stopsAt = F.time(run.stopEpoch, tz);
      card.headline = `${word} through about ${hr(run.stopEpoch)}`; card.windowHours = hoursTo(run.stopEpoch);
      lines.push(`${card.headline}. ${gear}`);
    } else {
      const last = run ? run.lastEpoch : (mins.length ? mins[mins.length - 1].epoch : now + HOUR);
      card.when = 'now'; card.until = `past ${hr(last)}`;
      card.headline = `${word} keep${sv(word)} going past ${hr(last)}`; card.windowHours = hoursTo(last);
      lines.push(`${card.headline}. ${gear}`);
    }
  } else {
    // Not wet now. Earliest start: minute data first, then the next 6 hours of hourly data.
    const startMin = mins.find(wetMin);
    const hIdx = ctx.upcoming.findIndex((h, i) => i < curIdx + 7 && h.epoch > now && wetHour(h));
    const startH = hIdx >= 0 ? ctx.upcoming[hIdx] : null;
    if (startMin && (!startH || startMin.epoch <= startH.epoch + HOUR)) {
      wet = true;
      const hourOf = ctx.upcoming.findIndex((h) => h.epoch <= startMin.epoch && h.epoch + HOUR > startMin.epoch);
      word = precipTypeOf(hourOf >= 0 ? [ctx.upcoming[hourOf]] : [], n.cond, n.tempC);
      const run = hourOf >= 0 ? wetRunFrom(ctx, hourOf, true) : null;
      const peak = maxBy(mins, (m) => m.mmHr);
      card.when = F.relative(startMin.epoch, now, tz); card.startsAt = F.time(startMin.epoch, tz);
      if (run && run.closed) card.stopsAt = F.time(run.stopEpoch, tz);
      card.headline = `${word} start${sv(word)} ${card.when}`;
      card.windowHours = run ? Math.max(1, Math.round((run.stopEpoch - startMin.epoch) / HOUR)) : 1;
      const intensity = peak.mmHr >= 7.6 ? 'Heavy at times.' : peak.mmHr >= 2.5 ? 'Steady, not a sprinkle.' : 'Light stuff, mostly.';
      lines.push(`${card.headline}. ${word === 'Rain' ? 'Umbrella now, not later.' : gearFor(word, n.gustKph)}`);
      lines.push(run && run.closed ? `${intensity} Done around ${hr(run.stopEpoch)}.` : intensity);
    } else if (startH) {
      wet = true;
      word = precipWord(startH.cond, startH.tempC);
      const run = wetRunFrom(ctx, hIdx);
      const gear = gearFor(word, startH.gustKph);
      const chance = isNum(startH.pop) ? `, ${pctS(startH.pop)} chance` : '';
      card.when = F.relative(startH.epoch, now, tz); card.startsAt = F.time(startH.epoch, tz);
      card.peakPop = isNum(startH.pop) ? pctS(startH.pop) : card.peakPop;
      card.headline = `${word} likely ${card.when}`;
      card.windowHours = Math.max(1, Math.round((run.stopEpoch - startH.epoch) / HOUR));
      lines.push(`${card.headline}${chance}.`);
      if (run.closed) { card.stopsAt = F.time(run.stopEpoch, tz); lines.push(`Should clear out around ${hr(run.stopEpoch)}. ${gear}`); }
      else { card.until = `past ${hr(run.lastEpoch)}`; lines.push(`Sticks around past ${hr(run.lastEpoch)}. ${gear}`); }
    }
  }
  if (!lines.length) {
    const horizon = hrs.length ? hrs[hrs.length - 1].epoch + HOUR : now + 2 * HOUR;
    const nh = hoursTo(horizon);
    card.when = `dry for the next ${nh} hours`;
    card.headline = `Dry for the next ${nh} hours`; card.windowHours = nh;
    lines.push(`${card.headline}.`);
    const pt = chanceWord(precipTypeOf(hrs, n.cond, n.tempC));
    lines.push(peakH && peakH.pop >= 20 ? `${cap(pt)} chance never gets past ${pctS(peakH.pop)}.` : isDay ? pick(['Nothing coming. Do what you were going to do.', 'Clean stretch. Use it.'], ctx.seed, 'dry') : pick(['Nothing coming overnight.', 'Nothing coming. Sleep easy.'], ctx.seed, 'dry'));
  }
  return {
    id: 'nexthour', title: 'Next few hours', lines: lines.slice(0, 3),
    mood: wet ? (word === 'Storms' ? 'concerned' : 'chill') : 'pleased', pose: 'point',
    outfit: outfitFor({ conds: [nowWetCond ? n.cond : null, wet && isFrozenWord(word) ? 'snow' : null, wet && word === 'Storms' ? 'thunder' : null].filter(Boolean), wet, isDay, feelsMin: feelsOf(n), feelsMax: feelsOf(n), gustMax: n.gustKph }),
    fx: wet ? (isFrozenWord(word) ? 'snow' : word === 'Storms' ? 'storm' : 'rain') : fxFor(n.cond, isDay, false),
    card,
  };
}

function rainVerdict(ctx, hours, d) {
  // returns { line, stats[], wet, peak }
  const { hr } = ctx;
  const known = hours.filter((h) => isNum(h.pop));
  const peak = maxBy(known, (h) => h.pop);
  const stats = [];
  if (peak) {
    const word = precipWord(peak.cond, peak.tempC);
    const lw = chanceWord(word);
    stats.push(stat(`Peak ${lw} chance`, `${pctS(peak.pop)} at ${hr(peak.epoch)}`));
    const anyHeavy = hours.some((h) => isNum(h.precipMm) && h.precipMm >= T.umbrellaYesMm);
    const wetShare = hours.filter(wetHour).length / Math.max(1, hours.length);
    const gear = word === 'Rain' ? 'Take the umbrella.' : word === 'Storms' ? 'Plan around it.' : 'Boots.';
    if (wetShare >= 0.75 && hours.length >= 4) return { line: `${word} most of the day, ${pctS(peak.pop)} chance. ${gear}`, stats, wet: true, peak, allDay: true };
    if (peak.pop >= T.umbrellaYesPop || anyHeavy) return { line: `${cap(lw)} chance peaks at ${pctS(peak.pop)} around ${hr(peak.epoch)}. ${gear}`, stats, wet: true, peak };
    if (peak.pop >= T.umbrellaMaybePop) return { line: `${cap(lw)} chance tops out at ${pctS(peak.pop)} around ${hr(peak.epoch)}. Small umbrella in the bag.`, stats, wet: false, peak };
    if (peak.pop < 10) return { line: isFrozenWord(word) ? 'Nothing falling. Roads are the only worry.' : 'No rain in it. Leave the umbrella.', stats, wet: false, peak, quiet: true };
    return { line: `${cap(lw)} chance tops out at ${pctS(peak.pop)}.${isFrozenWord(word) ? '' : ' Leave the umbrella.'}`, stats, wet: false, peak, quiet: true };
  }
  if (d && isNum(d.pop)) {
    const dw = precipWord(d.cond, d.hiC), dl = chanceWord(dw), frozen = isFrozenWord(dw);
    stats.push(stat(`${cap(dl)} chance`, pctS(d.pop)));
    if (d.pop >= T.umbrellaYesPop) return { line: `${cap(dl)} chance is ${pctS(d.pop)}. ${frozen ? 'Boots.' : 'Take the umbrella.'}`, stats, wet: true, peak: null };
    if (d.pop >= T.umbrellaMaybePop) return { line: `${cap(dl)} chance is ${pctS(d.pop)}.${frozen ? '' : ' Small umbrella in the bag.'}`, stats, wet: false, peak: null };
    return { line: `${cap(dl)} chance is ${pctS(d.pop)}.${frozen ? '' : ' Leave the umbrella.'}`, stats, wet: false, peak: null, quiet: true };
  }
  return { line: null, stats, wet: false, peak: null, quiet: true };
}

function beatDay(ctx, which) {
  const d = which === 'tomorrow' ? ctx.daily.find((x) => ctx.key(x.epoch) === ctx.tomorrowKey) : ctx.daily.find((x) => ctx.key(x.epoch) === ctx.todayKey);
  if (!d || !isNum(d.hiC)) return null;
  const { t, u } = ctx;
  const title = which === 'tomorrow' ? 'Tomorrow' : 'Today';
  const hours = which === 'tomorrow' ? hoursOfDay(ctx, ctx.tomorrowKey) : ctx.upcoming.filter((h) => ctx.key(h.epoch) === ctx.todayKey);
  const wakeHours = hours.filter((h) => { const lh = F.localHour(h.epoch, ctx.tz); return lh >= 7 && lh <= 22; });
  const k = d.cond || null;
  const c = cond(k);
  const lines = [];
  const lo = isNum(d.loC) ? `, low ${t(d.loC)}` : '';
  lines.push(`${k ? c.label + '. ' : ''}High ${t(d.hiC)}${lo}.`);
  const snowy = isNum(d.snowCm) && d.snowCm >= T.snowMentionCm;
  const rv = rainVerdict(ctx, wakeHours.length ? wakeHours : hours, d);
  const stats = [stat('High', t(d.hiC))];
  if (isNum(d.loC)) stats.push(stat('Low', t(d.loC)));
  if (isNum(d.pop)) stats.push(stat(`${cap(chanceWord(precipWord(d.cond, d.hiC)))} chance`, pctS(d.pop)));
  for (const s of rv.stats) if (!stats.some((x) => x.label === s.label)) stats.push(s);
  const gustDay = isNum(d.gustKph) && d.gustKph >= T.gustNotableKph;
  if (snowy) {
    lines.push(`Snow, around ${F.snow(d.snowCm, u)} total.${isNum(d.pop) && d.pop >= 50 ? " It's happening." : ''}`);
    stats.push(stat('Snow', F.snow(d.snowCm, u)));
  } else if (rv.quiet && gustDay) {
    lines.push(`Gusts up to ${ctx.w(d.gustKph)}.${rv.peak && rv.peak.pop < 30 ? ' Dry, at least.' : ''}`);
  } else if (rv.line) {
    let l = rv.line;
    if (isNum(d.precipMm) && d.precipMm >= 6) { l = l.replace(/\.$/, '') + `. About ${F.precip(d.precipMm, u)} total.`; stats.push(stat(isFrozenWord(precipWord(d.cond, d.hiC)) ? 'Total precip' : 'Total rain', F.precip(d.precipMm, u))); }
    lines.push(l);
  }
  const fset = nums((wakeHours.length ? wakeHours : hours).map(feelsOf));
  const fmin = fset.length ? Math.min(...fset) : (isNum(d.feelsLoC) ? d.feelsLoC : d.loC);
  const fmax = fset.length ? Math.max(...fset) : (isNum(d.feelsHiC) ? d.feelsHiC : d.hiC);
  const j = jacket(isNum(fmin) ? fmin : null, isNum(fmax) ? fmax : null);
  if (j) {
    let wear = j.wear;
    if (isNum(fmin) && isNum(fmax) && fmax - fmin >= 7.5 && j.tier !== 'heat' && j.tier !== 'none') wear = `Layers. Feels ${t(fmin)} at the coldest, ${t(fmax)} at the warmest.`;
    lines.push(wear);
    stats.push(stat('Feels like', rangeT(ctx, fmin, fmax)));
    stats.push(stat('Wear', j.wear.replace(/\.$/, '')));
  }
  if (gustDay) stats.push(stat('Gusts', ctx.w(d.gustKph)));
  if (isNum(d.uvMax)) stats.push(stat('UV max', `${Math.round(d.uvMax)}`));
  if (isNum(d.sunrise)) stats.push(stat('Sunrise', F.time(d.sunrise, ctx.tz)));
  if (isNum(d.sunset)) stats.push(stat('Sunset', F.time(d.sunset, ctx.tz)));
  const wet = rv.wet || snowy || (c.wet && !!k);
  return {
    id: which, title, lines: lines.slice(0, 3),
    mood: wet ? 'chill' : ['nice', 'crisp', 'warm'].includes(vibe(ctx, k, fmax, d.windKph, d.gustKph, true)) ? 'pleased' : 'chill',
    pose: 'stand',
    outfit: outfitFor({ feelsMin: fmin, feelsMax: fmax, conds: [k], isDay: true, gustMax: d.gustKph, wet }),
    fx: fxFor(k, true, gustDay),
    card: { kind: 'today', title, icon: k ? c.icon : null, big: isNum(d.loC) ? `${t(d.hiC)} / ${t(d.loC)}` : t(d.hiC), sub: k ? c.label : null, stats,
      hours: (wakeHours.length ? wakeHours : hours).map((h) => hourCell(ctx, h)) },     // exact continuous hours this beat covers
  };
}
const rangeT = (ctx, a, b) => (ctx.t(a) === ctx.t(b) ? ctx.t(a) : `${ctx.t(a)} to ${ctx.t(b)}`);

function beatTonight(ctx) {
  const { t, hr, tz, now, lh } = ctx;
  let start = 0;
  const up = ctx.upcoming;
  if (!(lh >= 18 || lh < 5)) start = up.findIndex((h) => F.localHour(h.epoch, tz) >= 18);
  if (start < 0) start = 0;
  const win = [];
  for (let i = start; i < up.length; i++) {
    const h = up[i];
    if (win.length && F.localHour(h.epoch, tz) === 7) break;
    win.push(h);
    if (win.length > 14) break;
  }
  const title = lh < 5 ? 'Rest of the night' : 'Tonight';
  if (!win.length) return null;
  const low = minBy(win, (h) => h.tempC);
  const k = dominant(win.map((h) => h.cond));
  const wi = win.findIndex(wetHour);
  const st = wi >= 0 ? wetRunFrom(ctx, ctx.upcoming.indexOf(win[wi])) : null;   // stop measured over all upcoming hours
  const winEnd = win[win.length - 1].epoch + HOUR;
  const pw = chanceWord(precipTypeOf(win));
  const lines = [];
  const lowLine = `Down to ${t(low.tempC)} by ${hr(low.epoch)}.${k && !(st && cond(k).wet) ? ' ' + cond(k).label + ' overnight.' : ''}`;
  const stats = [stat('Low', t(low.tempC)), stat('Coldest around', hr(low.epoch))];
  const peak = maxBy(win, (h) => h.pop);
  if (peak) stats.push(stat(`Peak ${pw} chance`, `${pctS(peak.pop)} at ${hr(peak.epoch)}`));
  if (st) {
    stats.push(stat('Wet from', `${hr(st.start.epoch)}${isNum(st.start.pop) ? ` (${pctS(st.start.pop)})` : ''}`));
    if (st.closed) stats.push(stat('Dry by', hr(st.stopEpoch)));
  }
  if (st) {
    const word = precipWord(st.start.cond, st.start.tempC);
    const prev = ctx.hourly.find((h) => h.epoch === st.start.epoch - HOUR);
    const ongoing = st.start.epoch <= now || (st.start === win[0] && (wetHour(prev) || (prev && prev.epoch <= now && cond(ctx.fc.now?.cond).wet && !!ctx.fc.now?.cond)));
    if (ongoing && st.closed && st.stopEpoch <= winEnd) lines.push(`${word} taper${sv(word)} off around ${hr(st.stopEpoch)}.`, lowLine.replace(/^Down/, 'Then down'));
    else if (ongoing) lines.push(lowLine, `${word} on and off through the night.`);
    else lines.push(lowLine, `${word} move${sv(word)} in around ${hr(st.start.epoch)}${isNum(st.start.pop) ? `, ${pctS(st.start.pop)} chance` : ''}.`);
    lines.push(pick(TONIGHT_FLAVOR.wet, ctx.seed, 'tn'));
  } else {
    lines.push(lowLine);
    if (win.some(hasPrecipData) || low.tempC <= 0) lines.push(pick(TONIGHT_FLAVOR[tonightBank(low.tempC)], ctx.seed, 'tn'));
  }
  const gust = maxBy(win, (h) => h.gustKph);
  if (gust && gust.gustKph >= T.gustNotableKph) stats.push(stat('Gusts', ctx.w(gust.gustKph)));
  return {
    id: 'tonight', title, lines: lines.slice(0, 3), mood: 'sleepy', pose: 'lean',
    outfit: outfitFor({ feelsMin: feelsOf(minBy(win, feelsOf)), feelsMax: null, conds: [k, st?.start.cond].filter(Boolean), isDay: false, wet: !!st, gustMax: gust?.gustKph }),
    fx: st ? fxFor(st.start.cond || 'rain', false, false) : 'night',
    card: {
      kind: 'tonight', title, icon: iconFor(k, false), big: t(low.tempC), sub: k ? cond(k).label : null, stats,
      hours: win.map((h) => hourCell(ctx, h)),     // exact continuous hours this beat covers
    },
  };
}

function beatWeek(ctx) {
  const { t, u } = ctx;
  const all = ctx.daily.filter((d) => isNum(d.hiC) && ctx.key(d.epoch) >= ctx.todayKey).slice(0, 8);
  const ahead = all.filter((d) => ctx.key(d.epoch) > ctx.todayKey);
  if (ahead.length < 3) return null;
  const heads = [];          // { pri, text, day }
  const used = new Set();
  const nm = (d) => dayName(ctx, d);
  const snowDay = ahead.find((d) => isNum(d.snowCm) && d.snowCm >= 1);
  if (snowDay) heads.push({ pri: 1, day: snowDay, text: snowDay.snowCm < 2.5 ? `A little snow ${nm(snowDay)}, around ${F.snow(snowDay.snowCm, u)}.` : `Snow ${nm(snowDay)}, around ${F.snow(snowDay.snowCm, u)}.` });
  let swing = null;
  for (let i = 1; i < all.length; i++) {
    const dlt = all[i].hiC - all[i - 1].hiC;
    if (Math.abs(dlt) >= T.bigSwingC && (!swing || Math.abs(dlt) > Math.abs(swing.dlt))) swing = { dlt, d: all[i], prev: all[i - 1] };
  }
  if (swing) heads.push({ pri: 2, day: swing.d, text: `Big ${swing.dlt < 0 ? 'drop' : 'jump'} ${nm(swing.d)}: highs go from ${t(swing.prev.hiC)} to ${t(swing.d.hiC)}.` });
  const wettest = maxBy(ahead, (d) => d.pop);
  if (wettest && wettest.pop >= 50 && wettest !== snowDay) heads.push({ pri: 3, day: wettest, text: `${cap(nm(wettest))} looks wettest, ${pctS(wettest.pop)} ${chanceWord(precipWord(wettest.cond, wettest.hiC))} chance.` });
  const warm = maxBy(ahead, (d) => d.hiC), coldD = minBy(ahead, (d) => d.hiC);
  if (warm) heads.push({ pri: 4, day: warm, text: `Warmest is ${nm(warm)} at ${t(warm.hiC)}.` });
  const coldLo = minBy(ahead, (d) => d.loC);
  if (coldLo && coldLo.loC <= 0) heads.push({ pri: 5, day: coldLo, text: `Coldest morning is ${nm(coldLo)}, down to ${t(coldLo.loC)}.` });
  else if (coldD && coldD !== warm) heads.push({ pri: 5, day: coldD, text: coldD.hiC >= 30 ? `Coolest is ${nm(coldD)}, and that's still ${t(coldD.hiC)}.` : `Coolest is ${nm(coldD)}, high of ${t(coldD.hiC)}.` });
  const his = ahead.map((d) => d.hiC);
  const flat = Math.max(...his) - Math.min(...his) < 4 && !snowDay && !swing && !(wettest && wettest.pop >= 50);
  if (flat) {
    const lo = minBy(ahead, (d) => d.hiC), hi = maxBy(ahead, (d) => d.hiC);
    const dry = ahead.every((d) => !isNum(d.pop) || d.pop < 30);
    heads.length = 0;
    heads.push({ pri: 0, day: lo, text: ctx.t(lo.hiC) === ctx.t(hi.hiC) ? `Steady week. Highs around ${t(hi.hiC)}.` : `Steady week. Highs between ${t(lo.hiC)} and ${t(hi.hiC)}.` });
    if (ahead.some((d) => isNum(d.pop))) heads.push({ pri: 1, day: hi, text: dry ? 'No rain worth mentioning.' : 'A few chances of showers, nothing major.' });
  }
  heads.sort((a, b) => a.pri - b.pri);
  const chosen = [];
  for (const h of heads) {
    if (chosen.length >= 3) break;
    if (used.has(h.day.epoch) && h.pri >= 4) continue;
    chosen.push(h); used.add(h.day.epoch);
  }
  const lines = chosen.map((h) => cap(h.text));
  const anyWet = ahead.slice(0, 7).some((d) => isNum(d.pop) && d.pop >= 50);
  return {
    id: 'week', title: 'The week', lines, mood: 'chill', pose: 'lean',
    outfit: outfitFor({ conds: [] }),
    fx: 'none',
    card: {
      kind: 'week', title: 'Next 7 days',
      days: all.map((d) => ({
        label: dayShort(ctx, d), icon: d.cond ? cond(d.cond).icon : null, hi: t(d.hiC), lo: isNum(d.loC) ? t(d.loC) : null,
        pop: isNum(d.pop) ? pctS(d.pop) : null, snow: isNum(d.snowCm) && d.snowCm >= 0.5 ? F.snow(d.snowCm, u) : null,
        highlight: used.has(d.epoch),
      })),
      note: anyWet ? 'Wet days ahead' : null,
    },
  };
}

// best window helper
function bestWindow(hours, len, ok, score) {
  let best = null;
  for (const run of contiguous(hours)) {
    for (let i = 0; i + len <= run.length; i++) {
      const w = run.slice(i, i + len);
      const allOk = w.every(ok);
      const s = w.reduce((a, h) => a + score(h), 0);
      if (!best || (allOk && !best.allOk) || (allOk === best.allOk && s < best.score)) best = { hours: w, allOk, score: s };
    }
  }
  return best;
}
function daylightSets(ctx) {
  const today = ctx.upcoming.filter((h) => ctx.key(h.epoch) === ctx.todayKey && h.epoch >= ctx.now - 20 * 60e3 && isDaylight(ctx, h));
  const tomorrow = hoursOfDay(ctx, ctx.tomorrowKey).filter((h) => isDaylight(ctx, h));
  return { today, tomorrow };
}
const comfyOk = (h) => !wetHour(h) && (!isNum(h.pop) || h.pop < 30) && feelsOf(h) >= T.comfyLoC && feelsOf(h) <= T.comfyHiC && (!isNum(h.windKph) || h.windKph < T.calmKph);
const comfyScore = (h) => {
  const f = feelsOf(h);
  const out = f < T.comfyLoC ? T.comfyLoC - f : f > T.comfyHiC ? f - T.comfyHiC : 0;
  return out * 2 + Math.abs(f - 21) * 0.2 + (isNum(h.pop) ? h.pop * 0.1 : 0) + (wetHour(h) ? 10 : 0) + (isNum(h.windKph) ? Math.max(0, h.windKph - 15) * 0.2 : 0);
};
function outsidePlan(ctx) {
  const { t, w, hr } = ctx;
  const sets = daylightSets(ctx);
  const evalDay = (hours, label) => {
    if (hours.length < 2) return null;
    const bw = bestWindow(hours, hours.length >= 3 ? 3 : 2, comfyOk, comfyScore);
    return bw ? { ...bw, label, avg: bw.score / bw.hours.length } : null;
  };
  const a = evalDay(sets.today, 'today'), b = evalDay(sets.tomorrow, 'tomorrow');
  let bw = a;
  const aClose = a && (a.allOk || a.avg < 3);
  if (!a || (b && !aClose && (b.allOk || b.avg + 2 < a.avg))) bw = b;
  if (!bw) return null;
  const hs = bw.hours, start = hs[0].epoch, end = hs[hs.length - 1].epoch + HOUR;
  const fAvg = nums(hs.map(feelsOf)).reduce((x, y) => x + y, 0) / hs.length;
  const known = hs.filter((h) => isNum(h.pop));
  const pMax = maxBy(known, (h) => h.pop), wMax = maxBy(hs, (h) => h.windKph);
  const pWord = pMax ? chanceWord(precipWord(pMax.cond, pMax.tempC)) : 'rain';
  const windTxt = !wMax ? null : wMax.windKph < T.lightWindKph ? 'light wind' : `wind up to ${w(wMax.windKph)}`;
  const popTxt = !pMax ? null : pMax.pop < 20 && !hs.some(wetHour) ? 'dry' : `${pctS(pMax.pop)} ${pWord} chance`;
  const range = `${hr(start)} to ${hr(end)}`;
  // what's keeping it from perfect?
  const fails = { cold: hs.filter((h) => feelsOf(h) < T.comfyLoC).length, hot: hs.filter((h) => feelsOf(h) > T.comfyHiC).length,
    wet: hs.filter((h) => wetHour(h) || (isNum(h.pop) && h.pop >= 30)).length, wind: hs.filter((h) => isNum(h.windKph) && h.windKph >= T.calmKph).length };
  const worst = fails.wet > 0 ? 'wet' : Object.entries(fails).sort((x, y) => y[1] - x[1])[0][0];   // wet always outranks cold/heat/wind
  const close = !bw.allOk && bw.avg < 3;
  const lines = [];
  if (bw.allOk) lines.push(`Best time to be outside: ${range} ${bw.label}.`);
  else if (close) lines.push(`Best stretch is ${range} ${bw.label}. Not perfect, but close.`);
  else lines.push(bw.label === 'today' ? `No great window today. Least bad is ${range}.` : `No great window. Least bad is tomorrow, ${range}.`);
  lines.push(cap(['feels around ' + t(fAvg), popTxt, windTxt].filter(Boolean).join(', ') + '.'));
  if (!bw.allOk) {
    lines.push(worst === 'cold' ? (fAvg >= 10 ? 'A little cool, so bring a layer.' : "Dress warm and it's fine.")
      : worst === 'hot' ? 'Go early, find shade, bring water.'
      : worst === 'wet' ? (pWord === 'snow' ? 'Boots and a hat.' : 'Bring the umbrella.')
      : 'Breezy, but workable.');
  }
  const stats = [stat('Window', `${cap(bw.label)}, ${range}`), stat('Feels around', t(fAvg))];
  if (pMax) stats.push(stat(`Max ${pWord} chance`, pctS(pMax.pop)));
  if (wMax) stats.push(stat('Max wind', w(wMax.windKph)));
  const rough = !bw.allOk && (fails.wet > 0 && pMax && pMax.pop >= 50 || fAvg < 0 || fAvg > 35 || (wMax && wMax.windKph >= 40));
  return { lines, allOk: bw.allOk, close, rough, hs, fAvg, card: { kind: 'outside', title: 'Best time outside', icon: '🚶', window: `${cap(bw.label)}, ${range}`, stats, hours: hs.map((h) => hourCell(ctx, h)) } };
}
function beatOutside(ctx) {
  const p = outsidePlan(ctx);
  if (!p || !(p.allOk || p.close)) return null;   // briefing only pitches a window worth pitching; Ask-Dex gives the least-bad one
  const k = dominant(p.hs.map((h) => h.cond));
  return {
    id: 'outside', title: 'Best time outside', lines: p.lines.slice(0, 3), mood: p.allOk || p.close ? 'pleased' : 'smirk', pose: 'point',
    outfit: outfitFor({ feelsMin: Math.min(...nums(p.hs.map(feelsOf))), feelsMax: Math.max(...nums(p.hs.map(feelsOf))), conds: [k], isDay: true, wet: p.hs.some(wetHour) }),
    fx: fxFor(k, true, false), card: p.card,
  };
}

function beatAir(ctx) {
  const { hr } = ctx;
  const aqi = isNum(ctx.fc.aqi?.usAqi) ? Math.round(ctx.fc.aqi.usAqi) : null;
  const dayHrs = ctx.upcoming.filter((h) => ctx.key(h.epoch) === ctx.todayKey && isDaylight(ctx, h) && isNum(h.uv));
  const uvPeak = maxBy(dayHrs, (h) => h.uv);
  const uv = uvPeak ? Math.round(uvPeak.uv) : null;
  const hot = isNum(uv) && uv >= T.uvAlert, bad = isNum(aqi) && aqi > T.aqiAlert;
  if (!hot && !bad) return null;
  const lines = [], stats = [];
  if (bad) {
    const cat = F.aqiCategory(aqi);
    lines.push(`Air quality is ${aqi}, ${cat.label.toLowerCase()}.`);
    lines.push(aqi > 150 ? 'Windows shut, workouts inside.' : 'Go easy on hard outdoor workouts.');
    stats.push(stat('US AQI', `${aqi} ${cat.label}`));
    if (isNum(ctx.fc.aqi.pm25)) stats.push(stat('PM2.5', `${Math.round(ctx.fc.aqi.pm25)} µg/m³`));
  }
  if (hot) {
    lines.push(`UV peaks at ${uv} around ${hr(uvPeak.epoch)}. Sunscreen and shade.`);
    stats.push(stat('UV peak', `${uv} ${F.uvCategory(uv)}`), stat('UV peak time', hr(uvPeak.epoch)));
  }
  return {
    id: 'air', title: bad ? 'Air quality' : 'Sun', lines: lines.slice(0, 3), mood: 'concerned', pose: 'stand',
    outfit: { sunglasses: hot, umbrella: false, beanie: false, scarf: false, fan: false, raincoat: false },
    fx: hot ? 'sun' : 'fog',
    card: { kind: 'air', title: bad ? 'Air quality' : 'Sun', icon: bad ? '😷' : '🧴', big: bad ? String(aqi) : String(uv), sub: bad ? F.aqiCategory(aqi).label : `UV ${F.uvCategory(uv)}`, stats },
  };
}

// ── severe mode: when a Severe/Extreme alert is active, no quips anywhere, no sunglasses ────────
const QUIP_FRAGMENTS = [" It's happening.", ' Not the cute one.', ' Dry, at least.'];
const QUIP_LINES = new Set([
  ...Object.values(FLAVOR).flat(), ...Object.values(TONIGHT_FLAVOR).flat(),
  'Nothing coming. Do what you were going to do.', 'Clean stretch. Use it.', 'Nothing coming overnight.', 'Nothing coming. Sleep easy.',
  'Plenty for 18.', 'Enough for 18 if nobody spends long looking for balls.', 'Jackets on the small people.', 'If you can wait it out, wait it out.',
]);
function sober(ctx, obj) {
  if (!ctx.severe || !obj) return obj;
  let lines = obj.lines.filter((l) => !QUIP_LINES.has(l)).map((l) => QUIP_FRAGMENTS.reduce((s, q) => s.replace(q, ''), l).replace(/^Rough one\. /, ''));
  if (!lines.length) lines = obj.lines.slice(0, 1).map((l) => QUIP_FRAGMENTS.reduce((s, q) => s.replace(q, ''), l));
  return { ...obj, lines, mood: obj.mood === 'serious' ? 'serious' : 'concerned', outfit: { ...obj.outfit, sunglasses: false } };
}
export const _quips = QUIP_LINES;

// ── public: briefing ─────────────────────────────────────────────────────────────────────────
const SEV_RANK = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4 };
export function briefing(fc, opts = {}) {
  if (!fc) return [];
  const ctx = ctxOf(fc, opts);
  const alerts = (Array.isArray(fc.alerts) ? fc.alerts : []).filter((a) => a && a.event && (!isNum(a.ends) || a.ends > ctx.now))
    .sort((a, b) => (SEV_RANK[a.severity] ?? 4) - (SEV_RANK[b.severity] ?? 4));
  const severe = alerts.filter((a) => a.severity === 'Severe' || a.severity === 'Extreme');
  const beats = [];
  const push = (b) => { if (b && b.lines && b.lines.filter(Boolean).length) { b.lines = b.lines.filter(Boolean); beats.push(b); } };
  if (severe.length) push(beatAlert(ctx, alerts, true));
  push(beatNow(ctx));
  if (!severe.length && alerts.length) push(beatAlert(ctx, alerts, false));
  push(beatNext(ctx));
  if (ctx.lh >= 17) { push(beatTonight(ctx)); push(beatDay(ctx, 'tomorrow')); }
  else { push(beatDay(ctx, 'today')); push(beatTonight(ctx)); }
  push(beatWeek(ctx));
  if (!severe.length) push(beatOutside(ctx));
  push(beatAir(ctx));
  if (ctx.severe) for (let i = 0; i < beats.length; i++) beats[i] = sober(ctx, beats[i]);
  while (beats.length > 7) {
    const i = beats.findIndex((b) => b.id === 'outside') >= 0 ? beats.findIndex((b) => b.id === 'outside') : beats.findIndex((b) => b.id === 'week');
    if (i < 0) break; beats.splice(i, 1);
  }
  return beats;
}

// ── public: answers ──────────────────────────────────────────────────────────────────────────
const ans = (id, title, verdict, lines, extra = {}) => ({
  lines: lines.filter(Boolean).slice(0, 3),
  mood: extra.mood || 'chill', pose: extra.pose || 'stand',
  outfit: extra.outfit || outfitFor({}),
  card: { kind: 'answer', id, title, verdict, icon: extra.icon || null, stats: extra.stats || [], days: extra.days, hours: extra.hours, window: extra.window },
});
const noData = (id, title) => ans(id, title, 'Unknown', ["I need the hourly forecast for that one, and I don't have it right now."], { mood: 'concerned', pose: 'shrug' });

function aUmbrella(ctx) {
  const { hr, u } = ctx;
  const hrs = ctx.upcoming.slice(0, 12);
  const minsWet = (ctx.fc.nextHour?.minutes || []).some((m) => isNum(m.mmHr) && m.mmHr >= 0.1 && (!isNum(m.chance) || m.chance >= 30));
  if (!hrs.some(hasPrecipData) && !minsWet) return ans('umbrella', 'Umbrella?', 'Unknown', ["I don't have rain chances for the next few hours. Look up before you leave."], { mood: 'concerned', pose: 'shrug' });
  const known = hrs.filter((h) => isNum(h.pop));
  const peak = maxBy(known, (h) => h.pop);
  const total = nums(hrs.map((h) => h.precipMm)).reduce((x, y) => x + y, 0);
  const n = ctx.fc.now || {};
  const nowWet = !!n.cond && cond(n.cond).wet;
  const fi = hrs.findIndex(wetHour);
  const st = nowWet ? wetRunFrom(ctx, Math.max(0, ctx.upcoming.findIndex((h) => h.epoch + HOUR > ctx.now)), true) : fi >= 0 ? wetRunFrom(ctx, ctx.upcoming.indexOf(hrs[fi])) : null;
  const heavyHr = hrs.some((h) => isNum(h.precipMm) && h.precipMm >= T.umbrellaYesMm);
  const gust = maxBy(hrs, (h) => h.gustKph);
  const gusty = gust && gust.gustKph >= T.gustNoUmbrellaKph;
  const p = peak ? peak.pop : null;
  // Precip TYPE decides umbrella vs hood: current condition first, then the first wet hour, then the likeliest hour.
  const word = nowWet ? precipWord(n.cond, n.tempC) : precipTypeOf(hrs, n.cond, n.tempC);
  const lw = chanceWord(word);
  const frozen = isFrozenWord(word);
  const stats = [stat('Window', 'Next 12 hours')];
  if (p != null) stats.push(stat(`Peak ${lw} chance`, `${pctS(p)} at ${hr(peak.epoch)}`));
  if (st) stats.push(stat('Wet stretch', `${hr(Math.max(st.start.epoch, ctx.now))} to ${hr(st.stopEpoch)}`));
  if (total > 0) stats.push(stat('Expected', F.precip(total, u)));
  if (gusty) stats.push(stat('Gusts', ctx.w(gust.gustKph)));
  const yes = (p != null && p >= T.umbrellaYesPop) || heavyHr || minsWet || nowWet;
  const maybe = !yes && p != null && p >= T.umbrellaMaybePop;
  const lines = [];
  let verdict;
  const stretch = st ? ` Wettest stretch is ${hr(Math.max(st.start.epoch, ctx.now))} to ${hr(st.stopEpoch)}.` : '';
  if (yes) {
    verdict = frozen ? 'Hood' : gusty ? 'Rain jacket' : 'Yes';
    lines.push(frozen ? `Skip the umbrella. ${word} wants a hood and boots.` : gusty ? 'Yes to rain gear, no to the umbrella.' : 'Yes. Take it.');
    if (p != null) lines.push(`${cap(lw)} chance peaks at ${pctS(p)} around ${hr(peak.epoch)}.${stretch}`);
    else if (stretch) lines.push(stretch.trim());
    if (gusty && !frozen) lines.push(`Gusts to ${ctx.w(gust.gustKph)} will flip it inside out. Hooded jacket.`);
  } else if (maybe) {
    verdict = 'Maybe';
    lines.push(frozen ? 'Maybe. A hood covers it.' : 'Bring a small one, just in case.');
    lines.push(`Chances top out at ${pctS(p)} around ${hr(peak.epoch)}.`);
  } else {
    verdict = 'No';
    lines.push('No umbrella needed.');
    lines.push(p == null ? 'Nothing wet showing in the next 12 hours.' : p < 5 ? `No ${frozen ? 'snow' : 'rain'} in the next 12 hours.` : `${cap(lw)} chance stays at or under ${pctS(p)} for the next 12 hours.`);
  }
  return ans('umbrella', 'Umbrella?', verdict, lines, {
    stats, icon: yes ? (frozen ? '🥾' : '☔') : '🌂', mood: yes ? 'chill' : 'smirk', pose: yes ? 'point' : 'shrug',
    outfit: outfitFor({ conds: [st?.start.cond], wet: yes, gustMax: gust?.gustKph }),
  });
}

function aJacket(ctx) {
  const { t } = ctx;
  const hrs = ctx.upcoming.slice(0, 12);
  const fs = nums(hrs.map(feelsOf));
  const n = ctx.fc.now;
  if (!fs.length && isNum(feelsOf(n))) fs.push(feelsOf(n));
  if (!fs.length) return noData('jacket', 'Jacket?');
  const fmin = Math.min(...fs), fmax = Math.max(...fs);
  const j = jacket(fmin, fmax);
  const st = firstWetStretch(hrs);
  const gust = maxBy(hrs, (h) => h.gustKph);
  const lines = [j.verdict];
  lines.push(hrs.length ? (t(fmin) === t(fmax) ? `Feels like ${t(fmin)} for the next 12 hours.` : `Feels ${t(fmin)} at the coldest, ${t(fmax)} at the warmest over the next 12 hours.`) : `Feels like ${t(fmin)} right now.`);
  const extras = [];
  if (st) { const wd = precipWord(st.start.cond, st.start.tempC); extras.push(['Snow', 'Sleet', 'Freezing rain'].includes(wd) ? `Waterproof, with a hood. ${wd} ${isAre(wd)} in the mix.` : `Something with a hood. ${wd} ${isAre(wd)} in the mix.`); }
  if (gust && gust.gustKph >= T.gustNotableKph) extras.push(`Gusts to ${ctx.w(gust.gustKph)}, so block the wind.`);
  if (fmax - fmin >= 11 && j.tier !== 'heat') extras.push('Big swing, so layers.');
  if (extras.length) lines.push(extras[0]);
  const stats = [stat('Coldest feels-like', t(fmin)), stat('Warmest feels-like', t(fmax)), stat('Window', hrs.length ? 'Next 12 hours' : 'Right now'), stat('Wear', j.wear.replace(/\.$/, ''))];
  if (gust && gust.gustKph >= T.gustNotableKph) stats.push(stat('Gusts', ctx.w(gust.gustKph)));
  return ans('jacket', 'Jacket?', j.tier === 'none' || j.tier === 'heat' ? 'No' : j.tier === 'layer' ? 'Layer' : 'Yes', lines, {
    stats, icon: '🧥', mood: j.tier === 'heavy' || j.tier === 'heat' ? 'concerned' : 'chill', pose: 'stand',
    outfit: outfitFor({ feelsMin: fmin, feelsMax: fmax, wet: !!st }),
  });
}

function daySummary(ctx, d) {
  const { t } = ctx;
  const k = d.cond || null;
  return { label: cap(dayName(ctx, d)), icon: k ? cond(k).icon : null, hi: t(d.hiC), lo: isNum(d.loC) ? t(d.loC) : null, pop: isNum(d.pop) ? pctS(d.pop) : null, cond: k ? cond(k).label : null, snow: isNum(d.snowCm) && d.snowCm >= 0.5 ? F.snow(d.snowCm, ctx.u) : null };
}

function aTomorrow(ctx) {
  const { t, hr } = ctx;
  const d1 = ctx.daily.find((d) => ctx.key(d.epoch) === ctx.tomorrowKey);
  const d0 = ctx.daily.find((d) => ctx.key(d.epoch) === ctx.todayKey);
  if (!d1 || !isNum(d1.hiC)) return ans('tomorrow', 'Tomorrow?', 'Unknown', ["I don't have tomorrow yet. Give it a refresh."], { mood: 'concerned', pose: 'shrug' });
  const k = d1.cond || null;
  const lines = [`${k ? cond(k).label + '. ' : ''}High ${t(d1.hiC)}${isNum(d1.loC) ? `, low ${t(d1.loC)}` : ''}.`];
  const stats = [stat('High', t(d1.hiC))];
  if (isNum(d1.loC)) stats.push(stat('Low', t(d1.loC)));
  const parts = [];
  if (d0 && isNum(d0.hiC)) {
    const diff = ctx.tn(d1.hiC) - ctx.tn(d0.hiC);
    if (Math.abs(diff) >= 3) { parts.push(`${Math.abs(diff)}° ${diff > 0 ? 'warmer' : 'cooler'} than today.`); stats.push(stat('Vs today', `${diff > 0 ? '+' : '-'}${Math.abs(diff)}°`)); }
    else parts.push('About the same as today.');
  }
  const hrs = hoursOfDay(ctx, ctx.tomorrowKey);
  const wake = hrs.filter((h) => { const l = F.localHour(h.epoch, ctx.tz); return l >= 7 && l <= 22; });
  const known = wake.filter((h) => isNum(h.pop));
  const peak = maxBy(known, (h) => h.pop);
  const flat = peak && known.filter((h) => peak.pop - h.pop <= 5).length >= known.length * 0.75;
  if (isNum(d1.snowCm) && d1.snowCm >= T.snowMentionCm) { parts.push(`Snow, around ${F.snow(d1.snowCm, ctx.u)}.`); stats.push(stat('Snow', F.snow(d1.snowCm, ctx.u))); }
  else if (peak && peak.pop >= T.umbrellaMaybePop) {
    const w = chanceWord(precipWord(peak.cond, peak.tempC));
    if (flat) { parts.push(`${cap(w)} chance around ${pctS(peak.pop)}, on and off all day.`); stats.push(stat(`${cap(w)} chance`, pctS(peak.pop))); }
    else { parts.push(`${cap(w)} chance ${pctS(peak.pop)}, peaking around ${hr(peak.epoch)}.`); stats.push(stat(`Peak ${w} chance`, `${pctS(peak.pop)} at ${hr(peak.epoch)}`)); }
  } else if (isNum(d1.pop)) { const cw = cap(chanceWord(precipWord(d1.cond, d1.hiC))); parts.push(d1.pop >= T.umbrellaMaybePop ? `${cw} chance ${pctS(d1.pop)}.` : d1.pop < 10 ? 'Dry.' : `${cw} chance ${pctS(d1.pop)}. Dry, basically.`); stats.push(stat(`${cw} chance`, pctS(d1.pop))); }
  lines.push(...parts);
  const fs = nums(wake.map(feelsOf));
  const j = fs.length ? jacket(Math.min(...fs), Math.max(...fs)) : null;
  if (j) stats.push(stat('Wear', j.wear.replace(/\.$/, '')));
  const good = !(isNum(d1.pop) && d1.pop >= 50) && !(peak && peak.pop >= 50);
  return ans('tomorrow', 'Tomorrow?', k ? cond(k).label : 'Forecast', lines, {
    stats, icon: k ? cond(k).icon : null, mood: good ? 'pleased' : 'chill', pose: 'point',
    outfit: outfitFor({ feelsMin: fs.length ? Math.min(...fs) : null, feelsMax: fs.length ? Math.max(...fs) : null, conds: [k], wet: !good }),
    days: [daySummary(ctx, d1)],
  });
}

function aWeekend(ctx) {
  const { t } = ctx;
  const wd = (d) => F.weekday(d.epoch, ctx.tz);
  const days = ctx.daily.filter((d) => isNum(d.hiC) && ctx.key(d.epoch) >= ctx.todayKey);
  if (!days.length) return noData('weekend', 'This weekend?');
  const todayName = F.weekday(ctx.now, ctx.tz);
  const feelsHi = (d) => (isNum(d.feelsHiC) ? d.feelsHiC : d.hiC);
  // A day is only "bad" for meaningful rain/snow, storms, or extremes. Cool and dry is fine; dress for it.
  const problem = (d) => {
    if (d.cond && cond(d.cond).storm) return 'storms';
    if (isNum(d.snowCm) && d.snowCm >= 1) return 'snow';
    if (isNum(d.pop) && d.pop >= 60) return 'wet';
    if (isNum(d.pop) && d.pop >= 50 && isNum(d.precipMm) && d.precipMm >= 2.5) return 'wet';
    if (feelsHi(d) < -3.9) return 'frigid';        // < 25°F
    if (feelsHi(d) > 37.8) return 'scorching';     // > 100°F
    return null;
  };
  const score = (d) => (problem(d) ? 100 : 0) + (isNum(d.pop) ? d.pop : 0) + (() => { const f = feelsHi(d); return f < T.comfyLoC ? (T.comfyLoC - f) * 2 : f > T.comfyHiC ? (f - T.comfyHiC) * 2 : 0; })();
  const desc = (d) => {
    const pw = chanceWord(precipWord(d.cond, d.hiC));
    const w = isNum(d.snowCm) && d.snowCm >= T.snowMentionCm ? `snow, around ${F.snow(d.snowCm, ctx.u)}` : !isNum(d.pop) ? null : d.pop >= 30 ? `${aPct(d.pop)} ${pctS(d.pop)} ${pw} chance` : 'dry';
    return w ? `${t(d.hiC)} and ${w}` : `high of ${t(d.hiC)}`;
  };
  const statOf = (d) => stat(wd(d), `${t(d.hiC)}${isNum(d.loC) ? ' / ' + t(d.loC) : ''}${isNum(d.pop) ? ', ' + pctS(d.pop) + ' ' + chanceWord(precipWord(d.cond, d.hiC)) : ''}${isNum(d.snowCm) && d.snowCm >= T.snowMentionCm ? ', ' + F.snow(d.snowCm, ctx.u) + ' snow' : ''}`);
  const coolNote = (list) => (list.every((d) => !problem(d)) && list.some((d) => feelsHi(d) < T.comfyLoC) ? ' Cool, so dress for it.' : list.every((d) => !problem(d)) && list.some((d) => feelsHi(d) > 32.2) ? ' Hot, so plan for shade.' : '');
  if (todayName === 'Sunday') {
    const sun = days[0];
    const nextSat = days.find((d, i) => i > 0 && wd(d) === 'Saturday');
    const lines = [`It's Sunday, so here's what's left: ${desc(sun)}.`];
    if (nextSat) lines.push(`Next Saturday looks like ${desc(nextSat)}. Early read, it'll move.`);
    const list = [sun, nextSat].filter(Boolean);
    return ans('weekend', 'This weekend?', 'Sunday', lines, { mood: 'chill', pose: 'lean', days: list.map((d) => ({ ...daySummary(ctx, d), label: wd(d) })), stats: list.map(statOf) });
  }
  const satI = days.findIndex((d) => wd(d) === 'Saturday');
  if (satI < 0) return ans('weekend', 'This weekend?', 'Unknown', ["The weekend's past what I can see. Check back in a day or two."], { mood: 'chill', pose: 'shrug' });
  const pair = [days[satI], days[satI + 1]].filter((d) => d && (wd(d) === 'Saturday' || wd(d) === 'Sunday'));
  const lines = [];
  let verdict;
  const isToday = (d) => ctx.key(d.epoch) === ctx.todayKey;
  const nm = (d) => (isToday(d) ? 'Today' : ctx.key(d.epoch) === ctx.tomorrowKey ? 'Tomorrow' : wd(d));
  const why = { storms: 'storms', snow: 'snow', wet: 'rain', frigid: 'brutal cold', scorching: 'serious heat' };
  if (pair.length === 2) {
    const [a, b] = pair;
    const pa = problem(a), pb = problem(b);
    if (!pa && !pb) {
      verdict = 'Both';
      const better = Math.abs(score(a) - score(b)) >= 15 ? (score(a) < score(b) ? a : b) : null;
      lines.push(`Both days work.${coolNote(pair)}`, `${nm(a)}: ${desc(a)}. ${nm(b)}: ${desc(b)}.`);
      if (better) lines.push(`${nm(better)} is the nicer of the two.`);
    } else if (pa && pb) {
      verdict = 'Neither';
      lines.push(`Rough weekend. ${cap(why[pa])}${pa === pb ? ' both days' : ` then ${why[pb]}`}, so have an indoor plan.`, `${nm(a)}: ${desc(a)}. ${nm(b)}: ${desc(b)}.`);
    } else {
      const [best, other] = pa ? [b, a] : [a, b];
      verdict = wd(best);
      lines.push(`${nm(best)} is the pick: ${desc(best)}.${coolNote([best])}`, `${nm(other)}: ${desc(other)}.`);
    }
  } else {
    const [a] = pair; verdict = wd(a);
    lines.push(`${nm(a)}: ${desc(a)}.`, "That's as far as I can see for now.");
  }
  if (isToday(pair[0])) lines.unshift("It's Saturday. Here's the weekend.");
  return ans('weekend', 'This weekend?', verdict, lines.slice(0, 3), {
    mood: verdict === 'Neither' ? 'concerned' : 'pleased', pose: 'point',
    days: pair.map((d) => ({ ...daySummary(ctx, d), label: wd(d) })),
    stats: pair.map(statOf),
  });
}

function aOutside(ctx) {
  const p = outsidePlan(ctx);
  if (!p) return ans('outside', 'Best time outside?', 'Unknown', ["Not enough daylight in what I've got to pick a window."], { mood: 'chill', pose: 'shrug' });
  return ans('outside', 'Best time outside?', p.allOk ? 'Go' : p.close ? 'Close' : 'Least bad', p.lines, {
    stats: p.card.stats, hours: p.card.hours, window: p.card.window, icon: '🚶', mood: p.allOk || p.close ? 'pleased' : 'smirk', pose: 'point',
    outfit: outfitFor({ feelsMin: p.fAvg, feelsMax: p.fAvg, conds: p.hs.map((h) => h.cond), isDay: true, wet: p.hs.some(wetHour) }),
  });
}

function failReason(ctx, hours, lo, hi, windMax, popMax) {
  const { t, w } = ctx;
  if (!hours.length) return { text: 'Not enough daylight left.', stat: stat('Daylight', 'Not enough left') };
  const counts = [
    ['rain', hours.filter((h) => wetHour(h) || (isNum(h.pop) && h.pop >= popMax)).length],
    ['wind', hours.filter((h) => isNum(h.windKph) && h.windKph >= windMax).length],
    ['cold', hours.filter((h) => feelsOf(h) < lo).length], ['hot', hours.filter((h) => feelsOf(h) > hi).length],
  ].sort((a, b) => b[1] - a[1]);
  const top = counts[0][0];
  const fmax = Math.max(...nums(hours.map(feelsOf)));
  if (counts[0][1] === 0) return { text: 'Not a long enough good stretch.', stat: stat('Problem', 'Short window') };
  if (top === 'rain') {
    const p = maxBy(hours.filter((h) => isNum(h.pop)), (h) => h.pop);
    const wd = p ? precipWord(p.cond, p.tempC) : 'Rain';
    return p ? { text: `${cap(chanceWord(wd))} chances get to ${pctS(p.pop)}.`, stat: stat(`Max ${chanceWord(wd)} chance`, pctS(p.pop)) } : { text: 'Too wet.', stat: stat('Problem', 'Wet') };
  }
  if (top === 'wind') { const m = maxBy(hours, (h) => h.windKph); return { text: `Wind gets to ${w(m.windKph)}.`, stat: stat('Max wind', w(m.windKph)) }; }
  if (top === 'cold') return { text: `Feels ${t(fmax)} at the warmest.`, stat: stat('Warmest feels-like', t(fmax)) };
  return { text: `Feels like ${t(fmax)}.`, stat: stat('Max feels-like', t(fmax)) };
}

function runOk(h, lo, hi, windMax, popMax) {
  const f = feelsOf(h);
  return hasPrecipData(h) && !wetHour(h) && (!isNum(h.pop) || h.pop < popMax) && f >= lo && f <= hi && (!isNum(h.windKph) || h.windKph < windMax);
}
function longestRun(hours, okFn, minLen) {
  let best = null;
  for (const run of contiguous(hours)) {
    let cur = [];
    for (const h of run.concat([null])) {
      if (h && okFn(h)) cur.push(h);
      else { if (cur.length >= minLen && (!best || cur.length > best.length)) best = cur; cur = []; }
    }
  }
  return best;
}

function aGolf(ctx) {
  const { t, w, hr } = ctx;
  const G = T.golf;
  if (!ctx.hourly.length) return noData('golf', 'Golf today?');
  const ok = (h) => runOk(h, G.loC, G.hiC, G.windKph, G.pop);
  const { today, tomorrow } = daylightSets(ctx);
  const todayH = today.filter((h) => h.epoch >= ctx.now - 30 * 60e3);
  if (!todayH.concat(tomorrow).some(hasPrecipData)) return ans('golf', 'Golf today?', 'Unknown', ["I can't see rain chances, so I won't promise you a dry round."], { mood: 'concerned', pose: 'shrug' });
  const rT = longestRun(todayH, ok, G.hours);
  const rM = rT ? null : longestRun(tomorrow, ok, G.hours);
  const details = (r, whenLbl) => {
    const fs = nums(r.map(feelsOf)), wm = maxBy(r, (h) => h.windKph), pm = maxBy(r.filter((h) => isNum(h.pop)), (h) => h.pop);
    const n = r.length;
    const stats = [stat(whenLbl === 'tomorrow' ? 'Tee time tomorrow' : 'Tee time', hr(r[0].epoch)), stat('Good hours', `${n} hours`), stat('Feels', rangeT(ctx, Math.min(...fs), Math.max(...fs)))];
    if (wm) stats.push(stat('Max wind', w(wm.windKph)));
    if (pm) stats.push(stat(`Max ${chanceWord(precipTypeOf(r))} chance`, pctS(pm.pop)));
    stats.push(stat('Round', '18 holes'));
    const line = `${n} good hours from there. Feels ${rangeT(ctx, Math.min(...fs), Math.max(...fs))}${wm ? `, wind up to ${w(wm.windKph)}` : ''}.`;
    const extra = n >= 5 ? 'Plenty for 18.' : 'Enough for 18 if nobody spends long looking for balls.';
    return { stats, line, extra, fs };
  };
  if (rT) {
    const d = details(rT, 'today');
    return ans('golf', 'Golf today?', 'Yes', [`Yes. Tee off around ${hr(rT[0].epoch)}.`, d.line, d.extra], {
      stats: d.stats, icon: '⛳', mood: 'pleased', pose: 'point',
      outfit: outfitFor({ feelsMin: Math.min(...d.fs), feelsMax: Math.max(...d.fs), conds: rT.map((h) => h.cond), isDay: true }),
    });
  }
  const why = failReason(ctx, todayH, G.loC, G.hiC, G.windKph, G.pop);
  if (rM) {
    const d = details(rM, 'tomorrow');
    return ans('golf', 'Golf today?', 'Tomorrow', [`Not today. ${why.text}`, `Tomorrow works. Tee off around ${hr(rM[0].epoch)}.`, d.line], {
      stats: [{ ...why.stat, label: `Today: ${why.stat.label}` }, ...d.stats.map((s) => (s.label.startsWith('Tee time') ? s : { ...s, label: `Tomorrow: ${s.label}` }))], icon: '⛳', mood: 'smirk', pose: 'shrug',
    });
  }
  const why2 = failReason(ctx, tomorrow, G.loC, G.hiC, G.windKph, G.pop);
  const low = (s) => s.replace(/^./, (c) => c.toLowerCase());
  return ans('golf', 'Golf today?', 'No', ['Not today or tomorrow.', `Today: ${low(why.text)}`, `Tomorrow: ${low(why2.text)}`], {
    stats: [{ ...why.stat, label: `Today: ${why.stat.label}` }, { ...why2.stat, label: `Tomorrow: ${why2.stat.label}` }], icon: '⛳', mood: 'smirk', pose: 'shrug',
  });
}

function aKids(ctx) {
  const { t, hr } = ctx;
  const K = T.kids;
  if (!ctx.hourly.length) return noData('kids', 'Park with the kids?');
  const ok = (h) => runOk(h, K.loC, K.hiC, 999, K.pop);
  const { today: todayH, tomorrow: tmrwH } = daylightSets(ctx);
  if (!todayH.concat(tmrwH).some(hasPrecipData)) return ans('kids', 'Park with the kids?', 'Unknown', ["I can't see rain chances right now. Look out the window, then go."], { mood: 'concerned', pose: 'shrug' });
  const tryDay = (hrs) => { if (hrs.length < 2) return null; const bw = bestWindow(hrs, 2, ok, comfyScore); return bw && bw.allOk ? bw.hours : null; };
  let win = tryDay(todayH), when = 'today';
  if (!win) { win = tryDay(tmrwH); when = 'tomorrow'; }
  const reason = failReason(ctx, todayH, K.loC, K.hiC, 999, K.pop);
  const low = (s) => s.replace(/^./, (c) => c.toLowerCase());
  if (!win) {
    return ans('kids', 'Park with the kids?', 'No', ['Not a park day. Indoor plan.', todayH.length ? `Today: ${low(reason.text)}` : "Not enough daylight left today, and tomorrow doesn't look better."], { stats: [reason.stat], icon: '🛝', mood: 'concerned', pose: 'shrug' });
  }
  const s = win[0].epoch, e = win[win.length - 1].epoch + HOUR;
  const fs = nums(win.map(feelsOf));
  const uvH = maxBy(win, (h) => h.uv);
  const pm = maxBy(win.filter((h) => isNum(h.pop)), (h) => h.pop);
  const lines = [];
  if (when === 'today') lines.push(`Yes. Go ${hr(s)} to ${hr(e)}.`);
  else lines.push(`Not today. ${todayH.length ? reason.text : 'Not enough daylight left.'} Tomorrow, ${hr(s)} to ${hr(e)}.`);
  const kw = chanceWord(precipTypeOf(win));
  lines.push(`Feels ${rangeT(ctx, Math.min(...fs), Math.max(...fs))}${pm ? (pm.pop < 20 ? ', dry' : `, ${pctS(pm.pop)} ${kw} chance`) : ''}.`);
  const stats = [stat('Window', `${cap(when)}, ${hr(s)} to ${hr(e)}`), stat('Feels', rangeT(ctx, Math.min(...fs), Math.max(...fs)))];
  if (pm) stats.push(stat(`Max ${kw} chance`, pctS(pm.pop)));
  if (uvH && isNum(uvH.uv) && uvH.uv >= K.uvNote) { lines.push(`UV hits ${Math.round(uvH.uv)}. Sunscreen on everybody.`); stats.push(stat('UV', String(Math.round(uvH.uv)))); }
  else if (Math.min(...fs) < 12) lines.push('Jackets on the small people.');
  if (when !== 'today' && todayH.length) stats.unshift(reason.stat);
  return ans('kids', 'Park with the kids?', when === 'today' ? 'Yes' : 'Tomorrow', lines, {
    stats, icon: '🛝', mood: when === 'today' ? 'pleased' : 'chill', pose: 'point',
    outfit: outfitFor({ feelsMin: Math.min(...fs), feelsMax: Math.max(...fs), conds: win.map((h) => h.cond), isDay: true }),
  });
}

function aRun(ctx) {
  const { t, hr, tz } = ctx;
  const R = T.run;
  const hrs = ctx.upcoming.filter((h) => h.epoch < ctx.now + 24 * HOUR && h.epoch >= ctx.now - 20 * 60e3).filter((h) => { const l = F.localHour(h.epoch, tz); return l >= 5 && l <= 21; });
  if (!hrs.length) return noData('run', 'Run?');
  const dewOf = (h) => (isNum(h.dewC) ? h.dewC : dewPoint(h.tempC, h.humidity));
  const score = (h) => {
    const f = feelsOf(h); let s = 0;
    if (f < R.idealLoC) s += (R.idealLoC - f); if (f > R.idealHiC) s += (f - R.idealHiC) * 1.5;
    const dp = dewOf(h); if (isNum(dp) && dp > R.dewC) s += (dp - R.dewC) * 1.5;
    if (isNum(h.pop)) s += h.pop * 0.1; if (wetHour(h)) s += 10;
    if (isNum(h.windKph) && h.windKph > T.calmKph) s += 2;
    if (!isDaylight(ctx, h)) s += 3;
    return s;
  };
  const best = minBy(hrs, score);
  const sc = score(best);
  const f = feelsOf(best), dp = dewOf(best);
  const dayLbl = ctx.key(best.epoch) === ctx.todayKey ? 'today' : 'tomorrow';
  const verdict = sc < 6 ? 'Go' : sc < 15 ? 'Doable' : 'Rough';
  const lines = [verdict === 'Rough' ? `Rough one. Least bad is ${dayLbl} at ${hr(best.epoch)}.` : `Best run is ${dayLbl} at ${hr(best.epoch)}.`];
  const popTxt = isNum(best.pop) ? (best.pop < 20 && !wetHour(best) ? 'dry' : `${pctS(best.pop)} ${chanceWord(precipWord(best.cond, best.tempC))} chance`) : null;
  lines.push(cap([`feels ${t(f)}`, isNum(dp) ? `dew point ${t(dp)}` : null, popTxt].filter(Boolean).join(', ') + '.'));
  const stats = [stat('Best hour', `${cap(dayLbl)} ${hr(best.epoch)}`), stat('Feels', t(f))];
  if (isNum(dp)) stats.push(stat('Dew point', t(dp)));
  if (isNum(best.pop)) stats.push(stat(`${cap(chanceWord(precipWord(best.cond, best.tempC)))} chance`, pctS(best.pop)));
  const hot = hrs.filter((h) => feelsOf(h) >= R.heatC);
  const aqi = isNum(ctx.fc.aqi?.usAqi) ? Math.round(ctx.fc.aqi.usAqi) : null;
  const iceRisk = hrs.some((h) => h.tempC <= 0) && (cond(ctx.fc.now?.cond).wet && !!ctx.fc.now?.cond || hrs.slice(0, 6).some(wetHour) || ctx.daily.some((d) => ctx.key(d.epoch) === ctx.todayKey && isNum(d.precipMm) && d.precipMm > 0.5));
  if (aqi != null && aqi > T.aqiAlert) { lines.push(`AQI is ${aqi}. Shorter and easier, or the treadmill.`); stats.push(stat('US AQI', String(aqi))); }
  else if (hot.length) { const hm = maxBy(hot, feelsOf); lines.push(`Feels up to ${t(feelsOf(hm))} later. Water, and go slow.`); stats.push(stat('Max feels-like', t(feelsOf(hm)))); }
  else if (iceRisk) { lines.push('Watch for ice on sidewalks and bridges.'); stats.push(stat('Ice risk', 'Yes')); }
  else if (isNum(dp) && dp > R.dewC) lines.push('Sticky out there. Slow it down.');
  return ans('run', 'Run?', verdict, lines, {
    stats, icon: '🏃', mood: verdict === 'Go' ? 'pleased' : verdict === 'Rough' ? 'concerned' : 'chill', pose: 'point',
    outfit: outfitFor({ feelsMin: f, feelsMax: f, conds: [best.cond], isDay: isDaylight(ctx, best) }),
  });
}

const ANSWERS = { umbrella: aUmbrella, jacket: aJacket, tomorrow: aTomorrow, weekend: aWeekend, outside: aOutside, golf: aGolf, kids: aKids, run: aRun };
export function answer(fc, questionId, opts = {}) {
  const fn = ANSWERS[questionId];
  if (!fc) return ans(questionId, 'Hold on', 'Unknown', ['Pick a place first. Then ask me anything.'], { mood: 'chill', pose: 'shrug' });
  if (!fn) return ans(questionId, 'Hmm', 'Unknown', ['Not a question I know how to answer yet.'], { mood: 'smirk', pose: 'shrug' });
  const ctx = ctxOf(fc, opts);
  return sober(ctx, fn(ctx));
}

// ── public: greeting & found line ────────────────────────────────────────────────────────────
export function greeting(fc, nowEpoch = Date.now(), tz) {
  const zone = tz || sysTz();
  const h = F.localHour(nowEpoch, zone);
  const seed = F.localDayKey(nowEpoch, zone) + (fc?.place?.name || '');
  const open = h >= 5 && h < 12 ? pick(['Morning.', 'Morning. Coffee first.', 'Morning.'], seed, 'g1')
    : h >= 12 && h < 17 ? pick(['Afternoon.', 'Afternoon. Still here.'], seed, 'g1')
    : h >= 17 && h < 22 ? pick(['Evening.', 'Evening. Long day?'], seed, 'g1')
    : pick(['Up late. Me too.', 'Late one, huh.'], seed, 'g1');
  const name = fc?.place?.name;
  const ask = name ? pick([`Back to ${name}, or somewhere new?`, `${name} again? Or somewhere else?`], seed, 'g2')
    : pick(['Where are we looking?', 'Where to?', 'Tell me where.'], seed, 'g2');
  return `${open} ${ask}`;
}

export function foundLine(place) {
  const name = place?.name || 'That spot';
  const region = place?.countryCode && place.countryCode !== 'US' ? place.country : place?.admin1;
  const full = region && region !== name ? `${name}, ${region}` : name;
  return pick([`${name}. Got it.`, `${full}. Here we go.`, `There it is. ${name}.`, `Found it. ${full}.`, `${name}. Give me a second.`], name + (place?.admin1 || ''), 'found');
}

// exposed for tests
export const _internals = { FLAVOR, TONIGHT_FLAVOR, jacket, wetHour, dewPoint, hash };
