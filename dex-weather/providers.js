// Data layer: geocoding + forecast providers → normalized Forecast (see SPEC.md).
import { fromWMO, fromWeatherKit } from './conditions.js';

const OM = 'https://api.open-meteo.com/v1/forecast';
const OM_AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const OM_GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const BDC = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const NWS = 'https://api.weather.gov/alerts/active';

async function getJSON(url, { timeout = 12000, headers } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (!r.ok) throw new Error(`${r.status} ${new URL(url).host}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// ---------------- geocoding ----------------
const STATES = { AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',PR:'Puerto Rico' };

export function placeLabel(p) {
  const parts = [p.name];
  if (p.admin1 && p.admin1 !== p.name) parts.push(p.countryCode === 'US' ? (abbr(p.admin1) || p.admin1) : p.admin1);
  if (p.countryCode && p.countryCode !== 'US') parts.push(p.country || p.countryCode);
  return parts.join(', ');
}
function abbr(state) { return Object.keys(STATES).find(k => STATES[k] === state); }

export async function searchPlaces(q) {
  q = q.trim();
  if (q.length < 2) return [];
  const [head, ...rest] = q.split(',').map(s => s.trim()).filter(Boolean);
  const qual = rest.join(' ').toLowerCase();
  const qualState = STATES[qual.toUpperCase()]?.toLowerCase();
  let out = [];
  try {
    const j = await getJSON(`${OM_GEO}?name=${encodeURIComponent(head)}&count=10&language=en&format=json`);
    out = (j.results || []).map(g => ({
      name: g.name, admin1: g.admin1 || '', country: g.country || '', countryCode: g.country_code || '',
      lat: g.latitude, lon: g.longitude, tz: g.timezone || '', pop: g.population || 0, kind: g.feature_code || '',
    }));
    if (qual) {
      const m = (p) => [p.admin1, p.country, p.countryCode].some(v => v && (v.toLowerCase() === qual || v.toLowerCase() === qualState || v.toLowerCase().startsWith(qual)));
      const hit = out.filter(m);
      if (hit.length) out = hit;
    }
  } catch (e) { /* fall through to Nominatim */ }
  if (!out.length) {
    try {
      const j = await getJSON(`${NOMINATIM}/search?q=${encodeURIComponent(q)}&format=jsonv2&addressdetails=1&limit=6&accept-language=en`);
      out = j.map(n => {
        const a = n.address || {};
        return {
          name: n.name || a.city || a.town || a.village || a.hamlet || n.display_name.split(',')[0],
          admin1: a.state || a.region || '', country: a.country || '', countryCode: (a.country_code || '').toUpperCase(),
          lat: +n.lat, lon: +n.lon, pop: 0, kind: n.type || '', osm: { type: n.osm_type, id: n.osm_id },
        };
      });
    } catch (e) { /* nothing */ }
  }
  const seen = new Set();
  return out.filter(p => { const k = `${p.name}|${p.admin1}|${p.countryCode}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
}

export async function reverseGeocode(lat, lon) {
  try {
    const b = await getJSON(`${BDC}?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const name = b.locality || b.city;
    if (name) return { name, admin1: b.principalSubdivision || '', country: (b.countryName || '').replace(/\s*\(the\)$/i, ''), countryCode: b.countryCode || '', lat, lon };
  } catch (e) { /* fallback */ }
  try {
    const n = await getJSON(`${NOMINATIM}/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=12&accept-language=en`);
    const a = n.address || {};
    return { name: a.city || a.town || a.village || a.suburb || a.county || 'Your spot', admin1: a.state || '', country: a.country || '', countryCode: (a.country_code || '').toUpperCase(), lat, lon };
  } catch (e) {
    return { name: 'Your spot', admin1: '', country: '', countryCode: '', lat, lon };
  }
}

// City/town outline for the highlighter. Returns GeoJSON geometry or null.
// The outline must actually contain the place's coordinates; otherwise we fall back to a circle on the exact spot.
export async function boundary(place) {
  const base = { format: 'geojson', polygon_geojson: '1', polygon_threshold: '0.0015', limit: '5', 'accept-language': 'en' };
  const cc = (place.countryCode || '').toLowerCase();
  if (/^[a-z]{2}$/.test(cc)) base.countrycodes = cc;
  const tries = [];
  if (place.osm && place.osm.type) tries.push(`${NOMINATIM}/lookup?osm_ids=${place.osm.type[0].toUpperCase()}${place.osm.id}&format=geojson&polygon_geojson=1&polygon_threshold=0.0015`);
  tries.push(`${NOMINATIM}/search?` + new URLSearchParams({ ...base, city: place.name, ...(place.admin1 ? { state: place.admin1 } : {}) }));
  tries.push(`${NOMINATIM}/search?` + new URLSearchParams({ ...base, q: [place.name, place.admin1].filter(Boolean).join(', '), featureType: 'settlement' }));
  for (const url of tries) {
    try {
      const j = await getJSON(url, { timeout: 7000 });
      const g = bestOutline(j.features || [], place);
      if (g) return g;
    } catch (e) { /* try next */ }
  }
  return null;
}

export function bestOutline(features, place) {
  const pt = [+place.lon, +place.lat];
  for (const f of features) {
    const g = f.geometry;
    if (!g || !/Polygon/.test(g.type)) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    const b = bboxOf(polys);
    if ((b[2] - b[0]) > 2.5 || (b[3] - b[1]) > 2.5) continue;          // a county/state, not a town
    if (polys.some(rings => inRing(pt, rings[0]) && !rings.slice(1).some(h => inRing(pt, h)))) return g;
  }
  return null;
}
function bboxOf(polys) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const rings of polys) for (const [x, y] of rings[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------------- forecast ----------------
export async function getForecast(place, settings = {}) {
  const tasks = [];
  let main;
  if (settings.weatherkitUrl) {
    try { main = await weatherKit(place, settings.weatherkitUrl); }
    catch (e) { console.warn('WeatherKit failed, falling back to Open-Meteo', e); main = null; }
  }
  if (!main) main = await openMeteo(place);
  if (settings.weatherkitUrl && main.source !== 'weatherkit') main.fallback = true;

  tasks.push(airQuality(place).then(a => { main.aqi = a; }).catch(() => { main.aqi = null; }));
  if ((place.countryCode || '').toUpperCase() === 'US' || main.place.tz?.startsWith('America/') || main.place.tz?.startsWith('Pacific/Honolulu')) {
    tasks.push(nwsAlerts(place).then(a => { if (a) main.alerts = a; }).catch(() => {}));
  }
  await Promise.all(tasks);
  main.alerts = (main.alerts || []).filter(a => !a.ends || a.ends > Date.now());
  return main;
}

const s2ms = (s) => (s == null ? null : s * 1000);

export async function openMeteo(place) {
  const cur = 'temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,visibility';
  const hr = 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,uv_index,is_day';
  const dy = 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max';
  const url = `${OM}?latitude=${place.lat}&longitude=${place.lon}&current=${cur}&hourly=${hr}&daily=${dy}` +
    `&minutely_15=precipitation&forecast_minutely_15=12&past_minutely_15=0` +
    `&timezone=auto&timeformat=unixtime&forecast_days=10&wind_speed_unit=kmh`;
  const j = await getJSON(url);
  return normalizeOpenMeteo(j, place);
}

export function normalizeOpenMeteo(j, place) {
  const c = j.current, H = j.hourly, D = j.daily, M = j.minutely_15;
  const nowEpoch = s2ms(c.time);
  // hourly: begin at the hour containing "now"
  let start = H.time.findIndex(t => t * 1000 > nowEpoch) - 1;
  if (start < 0) start = 0;
  const hourly = [];
  // Open-Meteo's hourly precipitation, precipitation_probability and weather_code at time T describe the
  // PRECEDING hour (T-1h → T). We label hours by their start, so those fields come from index i+1.
  const nx = (arr, i) => (i + 1 < arr.length ? arr[i + 1] : arr[i]);
  for (let i = start; i < Math.min(H.time.length, start + 48); i++) {
    hourly.push({
      epoch: s2ms(H.time[i]), tempC: H.temperature_2m[i], feelsC: H.apparent_temperature[i],
      pop: nx(H.precipitation_probability, i), precipMm: nx(H.precipitation, i),
      cond: fromWMO(nx(H.weather_code, i), nx(H.cloud_cover, i)), windKph: H.wind_speed_10m[i], gustKph: H.wind_gusts_10m[i],
      uv: H.uv_index[i], isDay: !!H.is_day[i], humidity: H.relative_humidity_2m[i],
    });
  }
  const daily = D.time.map((t, i) => ({
    epoch: s2ms(t), hiC: D.temperature_2m_max[i], loC: D.temperature_2m_min[i],
    feelsHiC: D.apparent_temperature_max[i], feelsLoC: D.apparent_temperature_min[i],
    pop: D.precipitation_probability_max[i], precipMm: D.precipitation_sum[i], snowCm: D.snowfall_sum[i],
    cond: fromWMO(D.weather_code[i]), windKph: D.wind_speed_10m_max[i], gustKph: D.wind_gusts_10m_max[i],
    uvMax: D.uv_index_max[i], sunrise: s2ms(D.sunrise[i]) || null, sunset: s2ms(D.sunset[i]) || null,
  }));
  // Open-Meteo has no "precip chance" for 15-min steps; borrow the hourly chance for that hour.
  const popAt = (e) => { const h = hourly.find(h => e >= h.epoch && e < h.epoch + 3600000); return h ? h.pop : null; };
  const nextHour = M && M.time ? {
    // each 15-min value is the sum over the PRECEDING 15 minutes, so its period starts 15 min earlier
    minutes: M.time.map((t, i) => ({ epoch: s2ms(t) - 900000, mmHr: (M.precipitation[i] ?? 0) * 4, chance: popAt(s2ms(t) - 900000) }))
      .filter(m => m.epoch + 900000 > nowEpoch),
  } : null;
  let cnd = fromWMO(c.weather_code, c.cloud_cover);
  if (!['thunder', 'thunder-severe'].includes(cnd) && c.wind_speed_10m >= 40 && !/rain|snow|drizzle|sleet/.test(cnd)) cnd = 'windy';
  return {
    source: 'open-meteo', sourceLabel: 'Open-Meteo · NOAA GFS/HRRR blend', fetchedAt: Date.now(),
    place: { ...pick(place), tz: j.timezone },
    now: {
      epoch: nowEpoch, tempC: c.temperature_2m, feelsC: c.apparent_temperature, humidity: c.relative_humidity_2m,
      dewC: c.dew_point_2m, windKph: c.wind_speed_10m, gustKph: c.wind_gusts_10m, windDeg: c.wind_direction_10m,
      cond: cnd, cloud: c.cloud_cover, precipMm: c.precipitation, isDay: !!c.is_day, uv: c.uv_index ?? null,
      visibilityKm: c.visibility != null ? c.visibility / 1000 : null, pressureHpa: c.pressure_msl ?? null,
    },
    nextHour, hourly, daily, aqi: null, alerts: [],
  };
}

function pick(p) { return { name: p.name, admin1: p.admin1 || '', country: p.country || '', countryCode: p.countryCode || '', lat: p.lat, lon: p.lon, tz: p.tz || '' }; }

async function airQuality(place) {
  const j = await getJSON(`${OM_AQ}?latitude=${place.lat}&longitude=${place.lon}&current=us_aqi,pm2_5&timezone=auto`, { timeout: 8000 });
  if (!j.current || j.current.us_aqi == null) return null;
  return { usAqi: Math.round(j.current.us_aqi), pm25: j.current.pm2_5 };
}

async function nwsAlerts(place) {
  const lat = (+place.lat).toFixed(4), lon = (+place.lon).toFixed(4);
  const j = await getJSON(`${NWS}?point=${lat},${lon}`, { timeout: 8000, headers: { Accept: 'application/geo+json' } });
  const rank = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4 };
  return (j.features || []).map(f => f.properties).filter(p => p.status === 'Actual' && p.messageType !== 'Cancel').map(p => ({
    event: p.event, severity: p.severity || 'Unknown', urgency: p.urgency || '', headline: p.headline || p.event,
    description: p.description || '', instruction: p.instruction || '',
    onset: Date.parse(p.onset || p.effective) || null, ends: Date.parse(p.ends || p.expires) || null,
    sender: p.senderName || 'National Weather Service', url: p['@id'] || null,
  })).sort((a, b) => (rank[a.severity] ?? 5) - (rank[b.severity] ?? 5));
}

// ---------------- Apple WeatherKit (through the Cloudflare Worker in /worker) ----------------
export async function weatherKit(place, proxyUrl) {
  if (!place.tz) {
    const t = await getJSON(`${OM}?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m&timezone=auto`, { timeout: 6000 });
    place = { ...place, tz: t.timezone };
  }
  const u = new URL(proxyUrl.replace(/\/$/, '') + '/weather');
  u.searchParams.set('lat', place.lat); u.searchParams.set('lon', place.lon); u.searchParams.set('tz', place.tz);
  if (place.countryCode) u.searchParams.set('country', place.countryCode);
  const j = await getJSON(u.toString(), { timeout: 12000 });
  if (!j.currentWeather) throw new Error('WeatherKit: no currentWeather');
  return normalizeWeatherKit(j, place);
}

export function normalizeWeatherKit(j, place) {
  const c = j.currentWeather;
  const P = (x) => (x == null ? null : Math.round(x * 100));
  const ms = (iso) => (iso ? Date.parse(iso) : null);
  const nowEpoch = ms(c.asOf) || Date.now();
  const hours = (j.forecastHourly?.hours || []).filter(h => ms(h.forecastStart) + 3600000 > nowEpoch).slice(0, 48);
  const hourly = hours.map(h => ({
    epoch: ms(h.forecastStart), tempC: h.temperature, feelsC: h.temperatureApparent ?? h.temperature,
    pop: P(h.precipitationChance), precipMm: h.precipitationAmount ?? 0, cond: fromWeatherKit(h.conditionCode),
    windKph: h.windSpeed, gustKph: h.windGust ?? null, uv: h.uvIndex ?? null, isDay: !!h.daylight, humidity: P(h.humidity),
  }));
  const daily = (j.forecastDaily?.days || []).slice(0, 10).map(d => {
    const dayHours = hourly.filter(h => h.epoch >= ms(d.forecastStart) && h.epoch < ms(d.forecastEnd));
    const feels = dayHours.map(h => h.feelsC);
    return {
      epoch: ms(d.forecastStart), hiC: d.temperatureMax, loC: d.temperatureMin,
      feelsHiC: feels.length ? Math.max(...feels) : d.temperatureMax, feelsLoC: feels.length ? Math.min(...feels) : d.temperatureMin,
      pop: P(d.precipitationChance), precipMm: d.precipitationAmount ?? 0, snowCm: d.snowfallAmount != null ? d.snowfallAmount / 10 : 0,
      cond: fromWeatherKit(d.conditionCode),
      windKph: d.windSpeedMax ?? d.daytimeForecast?.windSpeed ?? null, gustKph: d.windGustSpeedMax ?? null,
      uvMax: d.maxUvIndex ?? null, sunrise: ms(d.sunrise), sunset: ms(d.sunset),
    };
  });
  const nh = j.forecastNextHour?.minutes;
  return {
    source: 'weatherkit', sourceLabel: 'Apple Weather', fetchedAt: Date.now(),
    place: { ...pick(place), tz: place.tz },
    now: {
      epoch: nowEpoch, tempC: c.temperature, feelsC: c.temperatureApparent, humidity: P(c.humidity), dewC: c.temperatureDewPoint,
      windKph: c.windSpeed, gustKph: c.windGust ?? null, windDeg: c.windDirection ?? null, cond: fromWeatherKit(c.conditionCode),
      cloud: P(c.cloudCover), precipMm: c.precipitationIntensity ?? 0, isDay: !!c.daylight, uv: c.uvIndex ?? null,
      visibilityKm: c.visibility != null ? c.visibility / 1000 : null, pressureHpa: c.pressure ?? null,
    },
    nextHour: nh && nh.length ? { minutes: nh.map(m => ({ epoch: ms(m.startTime), mmHr: m.precipitationIntensity ?? 0, chance: P(m.precipitationChance) })) } : null,
    hourly, daily, aqi: null,
    alerts: (j.weatherAlerts?.alerts || []).map(a => ({
      event: a.description, severity: cap(a.severity), urgency: a.urgency || '', headline: a.description,
      description: '', instruction: '', onset: ms(a.eventOnsetTime || a.effectiveTime), ends: ms(a.eventEndTime || a.expireTime),
      sender: a.source || '', url: a.detailsUrl || null,
    })),
    attribution: j.attribution || null,
  };
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : 'Unknown');
