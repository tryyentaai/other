// Fixture builder: produces a normalized Forecast (SPEC.md) from compact parameters.
const HOUR = 3600e3;
export function localEpoch(date, hh, mm, offsetH) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, hh - offsetH, mm);
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// diurnal curve: min ~6am, max ~3pm
function diurnal(lh) { return 0.5 - 0.5 * Math.cos(((lh - 6 + 24) % 24) / 9 * Math.PI) * (lh >= 6 && lh <= 15 ? 1 : 1); }
function shape(lh) {
  if (lh >= 6 && lh <= 15) return (1 - Math.cos(((lh - 6) / 9) * Math.PI)) / 2;          // 0 → 1
  const k = lh > 15 ? lh - 15 : lh + 9;                                                   // 15h → 6h next day
  return (1 + Math.cos((k / 15) * Math.PI)) / 2;                                          // 1 → 0
}

/**
 * opts: { name, admin1, country, countryCode, tz, offsetH, date, nowHour, nowMin,
 *         days: [{hiC, loC, pop, precipMm, snowCm, cond, windKph, gustKph, uvMax, ...}] (10, missing filled),
 *         sun: { rise: [h,m], set: [h,m] } | null,
 *         hour: (h) => overrides,   // h = { i, lh, dayIdx, epoch, base }
 *         now: overrides, nextHour, aqi, alerts }
 */
export function build(o) {
  const off = o.offsetH;
  const nowEpoch = localEpoch(o.date, o.nowHour, o.nowMin || 0, off);
  const startHourEpoch = localEpoch(o.date, o.nowHour, 0, off);
  const day0 = localEpoch(o.date, 0, 0, off);
  const days = [];
  for (let d = 0; d < 10; d++) {
    const src = (o.days && o.days[d]) || (o.days && o.days[o.days.length - 1]) || {};
    const ep = day0 + d * 24 * HOUR;
    days.push({
      epoch: ep,
      hiC: src.hiC ?? 15, loC: src.loC ?? 5,
      feelsHiC: 'feelsHiC' in src ? src.feelsHiC : (src.hiC ?? 15), feelsLoC: 'feelsLoC' in src ? src.feelsLoC : (src.loC ?? 5) - 1,
      pop: 'pop' in src ? src.pop : 10, precipMm: 'precipMm' in src ? src.precipMm : 0, snowCm: 'snowCm' in src ? src.snowCm : 0,
      cond: 'cond' in src ? src.cond : 'mostly-clear',
      windKph: 'windKph' in src ? src.windKph : 12, gustKph: 'gustKph' in src ? src.gustKph : 22,
      uvMax: 'uvMax' in src ? src.uvMax : 3,
      sunrise: o.sun === null ? null : ep + ((o.sun?.rise?.[0] ?? 7) * 60 + (o.sun?.rise?.[1] ?? 10)) * 60e3,
      sunset: o.sun === null ? null : ep + ((o.sun?.set?.[0] ?? 17) * 60 + (o.sun?.set?.[1] ?? 15)) * 60e3,
    });
  }
  const hourly = [];
  for (let i = 0; i < 48; i++) {
    const epoch = startHourEpoch + i * HOUR;
    const abs = o.nowHour + i;
    const lh = abs % 24, dayIdx = Math.floor(abs / 24);
    const dd = days[dayIdx], nd = days[Math.min(dayIdx + 1, 9)];
    const lo = lh > 15 ? nd.loC : dd.loC;
    const tempC = lo + (dd.hiC - lo) * shape(lh);
    const isDay = dd.sunrise == null ? (lh >= 7 && lh <= 17) : (epoch >= dd.sunrise - HOUR / 2 && epoch < dd.sunset);
    const uvPeak = dd.uvMax ?? 0;
    const base = {
      epoch, tempC: Math.round(tempC * 10) / 10, feelsC: Math.round((tempC - 1) * 10) / 10,
      pop: dd.pop != null ? clamp(Math.round(dd.pop * 0.6), 0, 100) : null, precipMm: 0, cond: dd.cond,
      windKph: dd.windKph, gustKph: dd.gustKph,
      uv: dd.uvMax == null ? null : isDay ? Math.round(uvPeak * Math.max(0, Math.sin(((lh - 7) / 10) * Math.PI)) * 10) / 10 : 0,
      isDay, humidity: 60,
    };
    const ov = o.hour ? o.hour({ i, lh, dayIdx, epoch, base }) || {} : {};
    hourly.push({ ...base, ...ov });
  }
  const h0 = hourly[0];
  const now = {
    epoch: nowEpoch, tempC: h0.tempC, feelsC: h0.feelsC, humidity: h0.humidity, dewC: 3, windKph: h0.windKph, gustKph: h0.gustKph,
    windDeg: 300, cond: h0.cond, cloud: 20, precipMm: h0.precipMm, isDay: h0.isDay, uv: h0.uv, visibilityKm: 16, pressureHpa: 1018,
    ...(o.now || {}),
  };
  return {
    source: 'open-meteo', sourceLabel: 'Open-Meteo (NOAA GFS/HRRR blend)', fetchedAt: nowEpoch,
    place: { name: o.name, admin1: o.admin1 ?? null, country: o.country || 'United States', countryCode: o.countryCode || 'US', lat: 0, lon: 0, tz: o.tz },
    now, nextHour: o.nextHour === undefined ? null : o.nextHour, hourly, daily: days,
    aqi: o.aqi === undefined ? { usAqi: 32, pm25: 6 } : o.aqi, alerts: o.alerts || [],
  };
}

export function minutes(startEpoch, steps, fn, stepMin = 15) {
  return { minutes: Array.from({ length: steps }, (_, i) => ({ epoch: startEpoch + i * stepMin * 60e3, ...fn(i) })) };
}
