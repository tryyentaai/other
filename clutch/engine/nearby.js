// "Near me": device location → nearby places from OpenStreetMap (Overpass API) → categories/merchants.
import { idx, memo, norm } from './data.js';
import { resolve } from './parse.js';
import { rank } from './rank.js';

export const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const CACHE_MS = 5 * 60 * 1000;

export class NearbyError extends Error {
  constructor(code, message) { super(message); this.code = code; this.name = 'NearbyError'; }
}
export const MESSAGES = {
  unsupported: "This phone or browser can't share its location. Just type the store name instead.",
  denied: 'Location is turned off for Clutch. You can allow it in your phone’s Settings — or just type where you are.',
  unavailable: "We couldn't find your location right now. Step outside or try again — or type the store name.",
  timeout: 'Finding your location took too long. Try again, or type the store name.',
  offline: "You're offline, so we can't look up nearby stores. Type the store name — answers still work offline.",
  network: "We couldn't reach the map service. Try again in a moment, or type the store name.",
  empty: "We didn't find any stores right around you. Type the store name instead.",
};

/** navigator.geolocation → { lat, lng, accuracy }. Rejects with NearbyError (friendly .message). */
export function getPosition({ timeout = 8000 } = {}) {
  return new Promise((resolveP, reject) => {
    const geo = typeof navigator !== 'undefined' && navigator.geolocation;
    if (!geo) return reject(new NearbyError('unsupported', MESSAGES.unsupported));
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(new NearbyError('timeout', MESSAGES.timeout)); } }, timeout + 500);
    geo.getCurrentPosition(
      p => { if (done) return; done = true; clearTimeout(timer); resolveP({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); },
      e => {
        if (done) return; done = true; clearTimeout(timer);
        const code = e && e.code === 1 ? 'denied' : e && e.code === 3 ? 'timeout' : 'unavailable';
        reject(new NearbyError(code, MESSAGES[code]));
      },
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}

/** Great-circle distance in meters. */
export function haversine(a, b) {
  const R = 6371008.8, rad = x => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const AMENITY = 'restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|fuel|charging_station|pharmacy|cinema|theatre';
const SHOP = 'supermarket|grocery|greengrocer|convenience|chemist|wholesale|hardware|doityourself|department_store|mall';

/** Overpass QL for named places of interest within `radius` meters. */
export function buildQuery({ lat, lng }, radius = 600) {
  const a = `(around:${Math.round(radius)},${lat.toFixed(6)},${lng.toFixed(6)})`;
  return `[out:json][timeout:10];
(
  nwr${a}["amenity"~"^(${AMENITY})$"]["name"];
  nwr${a}["shop"~"^(${SHOP})$"]["name"];
  nwr${a}["shop"]["brand"];
  nwr${a}["tourism"~"^(hotel|motel)$"]["name"];
  nwr${a}["leisure"="fitness_centre"]["name"];
);
out center tags 80;`;
}

/** OSM tags → Clutch category. */
export function categoryForTags(t = {}) {
  const am = t.amenity, shop = t.shop, brand = String(t.brand || t.name || '');
  if (/^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream)$/.test(am)) return 'dining';
  if (am === 'fuel') return 'gas';
  if (am === 'charging_station') return 'ev_charging';
  if (am === 'pharmacy' || shop === 'chemist') return 'drugstores';
  if (am === 'cinema' || am === 'theatre') return 'entertainment';
  if (shop === 'wholesale' || /^(costco|sam'?s club|bj'?s)/i.test(brand)) return 'wholesale';
  if (/^(supermarket|grocery|greengrocer)$/.test(shop)) return 'groceries';
  if (shop === 'hardware' || shop === 'doityourself') return 'home_improvement';
  if (shop === 'department_store') return 'department_stores';
  if (t.tourism === 'hotel' || t.tourism === 'motel') return 'hotels';
  if (t.leisure === 'fitness_centre') return 'fitness';
  return 'other';
}

function brandIndex(I) {
  const m = new Map();
  for (const x of I.merchants) {
    const names = [...((x.osm && x.osm.brand) || []), ...((x.osm && x.osm.name) || [])];
    for (const n of names) { const k = norm(n); if (k && !m.has(k)) m.set(k, x); }
  }
  for (const x of I.merchants) { const k = norm(x.name); if (k && !m.has(k)) m.set(k, x); }
  return m;
}

/** Match an OSM element's tags to a merchant from MERCHANTS (brand first, then exact name/alias). */
export function matchMerchant(tags = {}) {
  const idxB = memo('nearby.brands', brandIndex);
  for (const v of [tags.brand, tags['brand:en'], tags.name, tags.operator]) {
    if (!v) continue;
    const hit = idxB.get(norm(v));
    if (hit) return hit;
  }
  if (tags.name) {
    const r = resolve(tags.name);
    if (r.kind === 'merchant' && r.confidence >= 0.88) return idx().merchById[r.merchantId] || null;
  }
  return null;
}

/** Turn an Overpass JSON response into sorted, de-duplicated places. */
export function placesFromOverpass(json, origin) {
  const out = [];
  for (const el of (json && json.elements) || []) {
    const t = el.tags || {};
    const lat = el.lat != null ? el.lat : el.center && el.center.lat;
    const lng = el.lon != null ? el.lon : el.center && el.center.lon;
    if (lat == null || lng == null) continue;
    const name = t.name || t.brand;
    if (!name) continue;
    const tagCat = categoryForTags(t);
    const m = matchMerchant(t);
    let category = tagCat;
    if (m && tagCat !== 'gas' && tagCat !== 'ev_charging') category = m.cat || tagCat;
    if (m && m.cat === 'gas' && tagCat === 'other') category = 'gas';
    let merchantId = m ? m.id : undefined;
    // Costco's pumps are their own merchant when we have one
    if (m && tagCat === 'gas' && m.cat !== 'gas') {
      const gasTwin = idx().merchById[`${m.id}-gas`];
      if (gasTwin) merchantId = gasTwin.id;
    }
    out.push({ name, merchantId, category, distance: Math.round(haversine(origin, { lat, lng })), lat, lng, osmId: `${el.type}/${el.id}` });
  }
  out.sort((a, b) => a.distance - b.distance);
  const seen = new Set();
  return out.filter(p => {
    const k = norm(p.name) + '|' + p.category;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function cacheGet(key) {
  try {
    const raw = globalThis.sessionStorage && sessionStorage.getItem(key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    return Date.now() - t < CACHE_MS ? v : null;
  } catch { return null; }
}
function cacheSet(key, v) {
  try { globalThis.sessionStorage && sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* ignore */ }
}

/** Nearby places for a position. opts.fetch can inject a fetch implementation (tests). */
export async function nearbyPlaces(pos, radius = 600, opts = {}) {
  const { lat, lng } = pos || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') throw new NearbyError('unavailable', MESSAGES.unavailable);
  const key = `clutch:nearby:${lat.toFixed(3)},${lng.toFixed(3)},${radius}`;
  const cached = !opts.noCache && cacheGet(key);
  if (cached) return cached;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new NearbyError('offline', MESSAGES.offline);
  const f = opts.fetch || globalThis.fetch;
  if (!f) throw new NearbyError('network', MESSAGES.network);
  const body = 'data=' + encodeURIComponent(buildQuery({ lat, lng }, radius));
  let lastErr;
  for (const url of opts.endpoints || OVERPASS) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), opts.timeout || 10000);
    try {
      const res = await f(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      clearTimeout(timer);
      const places = placesFromOverpass(json, { lat, lng }).slice(0, 30);
      cacheSet(key, places);
      return places;
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new NearbyError('offline', MESSAGES.offline);
  const err = new NearbyError(lastErr && lastErr.name === 'AbortError' ? 'timeout' : 'network', lastErr && lastErr.name === 'AbortError' ? 'The map service took too long. Try again, or type the store name.' : MESSAGES.network);
  err.cause = lastErr;
  throw err;
}

/** Add the best wallet card to each place: [{ ...place, best }] */
export function withBest(places, state, date) {
  return places.map(p => {
    const res = rank({ category: p.category, merchantId: p.merchantId, date }, state).filter(r => !r.excluded);
    return { ...p, best: res[0] || null, results: res };
  });
}

/** One call for the UI: position → places with best card. */
export async function nearMe(state, { radius = 600, fetch } = {}) {
  const pos = await getPosition();
  const places = await nearbyPlaces(pos, radius, { fetch });
  if (!places.length) throw new NearbyError('empty', MESSAGES.empty);
  return { pos, places: withBest(places, state) };
}
