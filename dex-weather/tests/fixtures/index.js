import { build, localEpoch, minutes } from './make.js';

const NY = { tz: 'America/New_York', offsetH: -5 };
const DATE = '2026-12-01'; // Tuesday

// 1. Clear, cool December day in Waxhaw, 10:30 AM
export const clearCool = build({
  name: 'Waxhaw', admin1: 'North Carolina', ...NY, date: DATE, nowHour: 10, nowMin: 30,
  days: [
    { hiC: 14, loC: 1, pop: 5, cond: 'clear', windKph: 10, gustKph: 18, uvMax: 3 },
    { hiC: 16, loC: 3, pop: 10, cond: 'mostly-clear', windKph: 8, gustKph: 15, uvMax: 3 },
    { hiC: 12, loC: 4, pop: 70, precipMm: 9, cond: 'rain', windKph: 14, gustKph: 30, uvMax: 1 },
    { hiC: 6, loC: -3, pop: 10, cond: 'clear', windKph: 16, gustKph: 32, uvMax: 2 },
    { hiC: 9, loC: -2, pop: 0, cond: 'clear', uvMax: 3 },
    { hiC: 13, loC: 2, pop: 20, cond: 'partly-cloudy', uvMax: 3 },
    { hiC: 15, loC: 5, pop: 30, cond: 'mostly-cloudy', uvMax: 2 },
  ],
  sun: { rise: [7, 12], set: [17, 10] },
  hour: ({ lh, dayIdx, base }) => ({ pop: dayIdx === 0 ? 5 : base.pop, cond: lh >= 18 || lh < 7 ? 'clear' : base.cond, humidity: 45 }),
  nextHour: minutes(localEpoch(DATE, 10, 30, -5), 8, () => ({ mmHr: 0, chance: 0 })),
  now: { windDeg: 290, dewC: -4 },
});

// 2. Rain arriving in ~40 minutes (Charlotte, 2:20 PM), minute data present
export const rainSoon = build({
  name: 'Charlotte', admin1: 'North Carolina', ...NY, date: DATE, nowHour: 14, nowMin: 20,
  days: [
    { hiC: 13, loC: 7, pop: 85, precipMm: 11, cond: 'rain', windKph: 16, gustKph: 30, uvMax: 1 },
    { hiC: 11, loC: 4, pop: 20, cond: 'partly-cloudy', uvMax: 2 },
    { hiC: 12, loC: 3, pop: 10, cond: 'clear' },
  ],
  hour: ({ i, lh, dayIdx }) => {
    if (dayIdx === 0 && lh >= 15 && lh <= 19) return { pop: 85, precipMm: 2.2, cond: 'rain', humidity: 92 };
    if (dayIdx === 0 && lh === 14) return { pop: 35, precipMm: 0, cond: 'mostly-cloudy', humidity: 80 };
    return { pop: 10, precipMm: 0, cond: 'mostly-cloudy' };
  },
  nextHour: minutes(localEpoch(DATE, 14, 20, -5), 9, (i) => ({ mmHr: i < 3 ? 0 : i === 3 ? 0.6 : 2.4, chance: i < 3 ? 10 : 80 }), 13.33),
  now: { cond: 'mostly-cloudy', humidity: 80 },
});

// 3. All-day heavy rain (Seattle, 9 AM)
export const heavyRain = build({
  name: 'Seattle', admin1: 'Washington', tz: 'America/Los_Angeles', offsetH: -8, date: DATE, nowHour: 9,
  days: [
    { hiC: 9, loC: 6, pop: 100, precipMm: 42, cond: 'rain-heavy', windKph: 26, gustKph: 50, uvMax: 1 },
    { hiC: 10, loC: 6, pop: 80, precipMm: 14, cond: 'rain', windKph: 18, gustKph: 35, uvMax: 1 },
    { hiC: 8, loC: 4, pop: 60, precipMm: 5, cond: 'rain-light' },
    { hiC: 8, loC: 3, pop: 40, cond: 'mostly-cloudy' },
  ],
  sun: { rise: [7, 40], set: [16, 20] },
  hour: ({ dayIdx }) => (dayIdx === 0 ? { pop: 95, precipMm: 3.5, cond: 'rain-heavy', humidity: 97, windKph: 26, gustKph: 50 } : { pop: 70, precipMm: 1, cond: 'rain' }),
  now: { cond: 'rain-heavy', precipMm: 4, windDeg: 190, gustKph: 50, windKph: 26 },
});

// 4. Hot, humid summer day (Houston, July 15, 1 PM CDT)
export const hotHumid = build({
  name: 'Houston', admin1: 'Texas', tz: 'America/Chicago', offsetH: -5, date: '2026-07-15', nowHour: 13,
  days: [
    { hiC: 37, loC: 27, feelsHiC: 43, pop: 20, cond: 'mostly-clear', windKph: 10, gustKph: 20, uvMax: 10 },
    { hiC: 36, loC: 27, feelsHiC: 42, pop: 30, cond: 'partly-cloudy', uvMax: 10 },
    { hiC: 35, loC: 26, pop: 50, precipMm: 8, cond: 'thunder', uvMax: 9 },
    { hiC: 34, loC: 26, pop: 40, cond: 'partly-cloudy', uvMax: 10 },
  ],
  sun: { rise: [6, 32], set: [20, 24] },
  hour: ({ base }) => ({ feelsC: base.tempC + 6, humidity: 62, pop: 15 }),
  now: { tempC: 36, feelsC: 42, humidity: 60, dewC: 26, cond: 'mostly-clear', uv: 10 },
  aqi: { usAqi: 112, pm25: 38 },
});

// 5. Snow day (Denver, 8 AM MST)
export const snowDay = build({
  name: 'Denver', admin1: 'Colorado', tz: 'America/Denver', offsetH: -7, date: DATE, nowHour: 8,
  days: [
    { hiC: -2, loC: -8, feelsHiC: -7, pop: 95, precipMm: 14, snowCm: 18, cond: 'snow-heavy', windKph: 22, gustKph: 38, uvMax: 1 },
    { hiC: 1, loC: -10, pop: 30, snowCm: 1, cond: 'snow-light', uvMax: 2 },
    { hiC: 7, loC: -6, pop: 5, cond: 'clear', uvMax: 3 },
    { hiC: 12, loC: -2, pop: 0, cond: 'clear', uvMax: 3 },
  ],
  sun: { rise: [7, 3], set: [16, 37] },
  hour: ({ dayIdx, lh, base }) => (dayIdx === 0 && lh < 20 ? { pop: 90, precipMm: 1.2, cond: 'snow', feelsC: base.tempC - 6, humidity: 90 } : { feelsC: base.tempC - 4, pop: 20, cond: 'mostly-cloudy' }),
  now: { tempC: -4, feelsC: -10, cond: 'snow', windKph: 22, gustKph: 38, windDeg: 20, visibilityKm: 1.2 },
});

// 6. Windy (Chicago, 11 AM CST), gusts 72 km/h ≈ 45 mph
export const windy = build({
  name: 'Chicago', admin1: 'Illinois', tz: 'America/Chicago', offsetH: -6, date: DATE, nowHour: 11,
  days: [
    { hiC: 8, loC: 1, pop: 10, cond: 'windy', windKph: 40, gustKph: 72, uvMax: 2 },
    { hiC: 4, loC: -4, pop: 10, cond: 'mostly-cloudy', windKph: 25, gustKph: 45, uvMax: 1 },
    { hiC: 2, loC: -6, pop: 20, cond: 'cloudy' },
  ],
  sun: { rise: [6, 58], set: [16, 20] },
  hour: ({ dayIdx, base }) => (dayIdx === 0 ? { windKph: 40, gustKph: 72, feelsC: base.tempC - 6, pop: 5, cond: 'mostly-cloudy' } : {}),
  now: { tempC: 7, feelsC: 1, cond: 'mostly-cloudy', windKph: 40, gustKph: 72, windDeg: 250 },
});

// 7. Severe Thunderstorm Warning (Waxhaw, 3 PM)
export const severe = build({
  name: 'Waxhaw', admin1: 'North Carolina', ...NY, date: DATE, nowHour: 15,
  days: [
    { hiC: 22, loC: 12, pop: 90, precipMm: 20, cond: 'thunder-severe', windKph: 20, gustKph: 70, uvMax: 2 },
    { hiC: 14, loC: 5, pop: 10, cond: 'clear', uvMax: 3 },
    { hiC: 12, loC: 3, pop: 10, cond: 'clear' },
  ],
  hour: ({ dayIdx, lh }) => (dayIdx === 0 && lh <= 18 ? { pop: 90, precipMm: 8, cond: 'thunder', gustKph: 70 } : { pop: 10, cond: 'mostly-clear' }),
  now: { tempC: 22, feelsC: 23, cond: 'thunder', gustKph: 70, humidity: 85 },
  alerts: [
    {
      event: 'Severe Thunderstorm Warning', severity: 'Severe', urgency: 'Immediate',
      headline: 'Severe Thunderstorm Warning issued December 1 at 3:02PM EST until December 1 at 4:15PM EST by NWS Greenville-Spartanburg SC',
      description: '* WHAT...60 mph wind gusts and quarter size hail.', instruction: 'For your protection move to an interior room on the lowest floor of a building. Large hail and damaging winds are expected.',
      onset: localEpoch(DATE, 15, 2, -5), ends: localEpoch(DATE, 16, 15, -5), sender: 'NWS Greenville-Spartanburg SC', url: null,
    },
    { event: 'Flood Watch', severity: 'Moderate', urgency: 'Future', headline: 'Flood Watch', description: '', instruction: null, onset: null, ends: localEpoch('2026-12-02', 7, 0, -5), sender: 'NWS', url: null },
  ],
});

// 8. Los Angeles, viewed at 11 PM New York time (= 8 PM PST)
export const otherTz = (() => {
  const fc = build({
    name: 'Los Angeles', admin1: 'California', tz: 'America/Los_Angeles', offsetH: -8, date: DATE, nowHour: 20,
    days: [
      { hiC: 21, loC: 11, pop: 0, cond: 'clear', uvMax: 4 },
      { hiC: 23, loC: 12, pop: 0, cond: 'clear', uvMax: 4 },
      { hiC: 24, loC: 12, pop: 0, cond: 'clear' },
      { hiC: 19, loC: 11, pop: 20, cond: 'partly-cloudy' },
    ],
    sun: { rise: [6, 47], set: [16, 44] },
    hour: ({ lh }) => ({ pop: 0, cond: 'clear', humidity: 40 }),
    now: { cond: 'clear', isDay: false },
  });
  return fc;
})();
export const OTHER_TZ_NOW_NY = '11:00 PM';

// 9. Nulls everywhere
export const nulls = (() => {
  const fc = build({
    name: 'Nowhere Special', admin1: null, ...NY, date: DATE, nowHour: 12, sun: null,
    days: [{ hiC: 10, loC: 2, pop: null, precipMm: null, snowCm: null, cond: null, windKph: null, gustKph: null, uvMax: null, feelsHiC: null, feelsLoC: null }],
    hour: () => ({ pop: null, precipMm: null, uv: null, gustKph: null, windKph: null, feelsC: null, humidity: null, cond: null }),
    aqi: null,
  });
  fc.now = { epoch: fc.now.epoch, tempC: 9, feelsC: null, humidity: null, dewC: null, windKph: null, gustKph: null, windDeg: null, cond: null, cloud: null, precipMm: null, isDay: true, uv: null, visibilityKm: null, pressureHpa: null };
  fc.nextHour = null;
  return fc;
})();

// 10. Metric: London, 9 AM GMT
export const metric = build({
  name: 'London', admin1: 'England', country: 'United Kingdom', countryCode: 'GB', tz: 'Europe/London', offsetH: 0, date: DATE, nowHour: 9,
  days: [
    { hiC: 11, loC: 6, pop: 40, precipMm: 3, cond: 'mostly-cloudy', windKph: 20, gustKph: 35, uvMax: 1 },
    { hiC: 9, loC: 4, pop: 60, precipMm: 6, cond: 'rain', uvMax: 1 },
    { hiC: 8, loC: 2, pop: 20, cond: 'partly-cloudy' },
  ],
  sun: { rise: [7, 44], set: [15, 55] },
  hour: ({ dayIdx, lh }) => (dayIdx === 0 && lh >= 13 && lh <= 15 ? { pop: 45, precipMm: 0.3, cond: 'drizzle' } : { pop: 15 }),
  now: { tempC: 8, feelsC: 5, cond: 'mostly-cloudy' },
});

// Saturday variant for weekend logic
export const saturday = build({
  name: 'Waxhaw', admin1: 'North Carolina', ...NY, date: '2026-12-05', nowHour: 9,
  days: [
    { hiC: 15, loC: 3, pop: 10, cond: 'clear' },
    { hiC: 12, loC: 6, pop: 80, precipMm: 12, cond: 'rain' },
  ],
});

export const ALL = { clearCool, rainSoon, heavyRain, hotHumid, snowDay, windy, severe, otherTz, nulls, metric, saturday };
