import { makeState } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, categoryForTags, haversine, placesFromOverpass, nearbyPlaces, getPosition, withBest, matchMerchant, NearbyError, MESSAGES } from '../engine/nearby.js';

const origin = { lat: 35.0, lng: -80.8 };
const OVERPASS_JSON = {
  elements: [
    { type: 'node', id: 1, lat: 35.001, lon: -80.8, tags: { amenity: 'cafe', name: 'Starbucks', brand: 'Starbucks' } },
    { type: 'node', id: 2, lat: 35.0005, lon: -80.8, tags: { amenity: 'cafe', name: 'Starbucks' } }, // closer duplicate
    { type: 'way', id: 3, center: { lat: 35.002, lon: -80.801 }, tags: { shop: 'wholesale', name: 'Costco Wholesale', brand: 'Costco' } },
    { type: 'node', id: 4, lat: 35.0021, lon: -80.8011, tags: { amenity: 'fuel', name: 'Costco Gasoline', brand: 'Costco' } },
    { type: 'node', id: 5, lat: 35.003, lon: -80.799, tags: { amenity: 'restaurant', name: "Mario's Trattoria" } },
    { type: 'node', id: 6, lat: 35.004, lon: -80.8, tags: { shop: 'department_store', name: 'Target', brand: 'Target' } },
    { type: 'node', id: 7, lat: 35.0035, lon: -80.8, tags: { amenity: 'pharmacy', name: 'CVS Pharmacy', brand: 'CVS Pharmacy' } },
    { type: 'node', id: 8, tags: { amenity: 'cafe', name: 'No coords' } },
    { type: 'node', id: 9, lat: 35.001, lon: -80.8, tags: { amenity: 'bench' } },
  ],
};

test('Overpass query covers the tag set within the radius', () => {
  const q = buildQuery(origin, 600);
  assert.match(q, /\[out:json\]\[timeout:10\]/);
  assert.match(q, /around:600,35\.000000,-80\.800000/);
  for (const t of ['restaurant', 'cafe', 'fast_food', 'fuel', 'charging_station', 'pharmacy', 'supermarket', 'wholesale', 'hardware', 'doityourself', 'department_store', 'cinema', 'theatre']) assert.ok(q.includes(t), t);
  assert.match(q, /"tourism"~"\^\(hotel\|motel\)\$"/);
  assert.match(q, /"leisure"="fitness_centre"/);
  assert.match(q, /out center tags/);
});

test('OSM tags → categories', () => {
  assert.equal(categoryForTags({ amenity: 'restaurant' }), 'dining');
  assert.equal(categoryForTags({ amenity: 'pub' }), 'dining');
  assert.equal(categoryForTags({ shop: 'supermarket' }), 'groceries');
  assert.equal(categoryForTags({ amenity: 'fuel' }), 'gas');
  assert.equal(categoryForTags({ amenity: 'charging_station' }), 'ev_charging');
  assert.equal(categoryForTags({ shop: 'chemist' }), 'drugstores');
  assert.equal(categoryForTags({ shop: 'doityourself' }), 'home_improvement');
  assert.equal(categoryForTags({ shop: 'supermarket', brand: "Sam's Club" }), 'wholesale');
  assert.equal(categoryForTags({ tourism: 'motel' }), 'hotels');
  assert.equal(categoryForTags({ amenity: 'cinema' }), 'entertainment');
  assert.equal(categoryForTags({ leisure: 'fitness_centre' }), 'fitness');
  assert.equal(categoryForTags({ shop: 'department_store' }), 'department_stores');
  assert.equal(categoryForTags({ shop: 'clothes' }), 'other');
});

test('haversine distance', () => {
  assert.equal(Math.round(haversine(origin, { lat: 35.001, lng: -80.8 })), 111);
  assert.equal(haversine(origin, origin), 0);
});

test('places: merchant matching, Costco pumps → costco-gas, dedupe by name (keep nearest), sorted', () => {
  const p = placesFromOverpass(OVERPASS_JSON, origin);
  assert.deepEqual(p.map(x => x.name), ['Starbucks', 'Costco Wholesale', 'Costco Gasoline', "Mario's Trattoria", 'CVS Pharmacy', 'Target']);
  assert.equal(p[0].distance, 56, 'nearest Starbucks kept');
  assert.equal(p[0].merchantId, 'starbucks');
  assert.equal(p.find(x => x.name === 'Costco Wholesale').merchantId, 'costco');
  const gas = p.find(x => x.name === 'Costco Gasoline');
  assert.equal(gas.merchantId, 'costco-gas');
  assert.equal(gas.category, 'gas');
  assert.equal(p.find(x => x.name === 'Target').category, 'other', 'merchant coding beats OSM shop type');
  assert.equal(p.find(x => x.name.startsWith('Mario')).merchantId, undefined);
  assert.equal(matchMerchant({ name: 'Whole Foods Market' }).id, 'whole-foods');
});

test('nearbyPlaces: POSTs to Overpass, falls back to the second endpoint, friendly errors', async () => {
  const calls = [];
  const fetchMock = async (url, opts) => {
    calls.push({ url, opts });
    if (calls.length === 1) throw new Error('down');
    return { ok: true, json: async () => OVERPASS_JSON };
  };
  const p = await nearbyPlaces(origin, 600, { fetch: fetchMock, noCache: true });
  assert.equal(p.length, 6);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].opts.method, 'POST');
  assert.match(calls[0].opts.body, /^data=%5Bout%3Ajson%5D/);
  assert.equal(calls[1].url, 'https://overpass.kumi.systems/api/interpreter');
  await assert.rejects(nearbyPlaces(origin, 600, { fetch: async () => ({ ok: false, status: 504 }), noCache: true }),
    e => e instanceof NearbyError && e.code === 'network' && e.message === MESSAGES.network);
  await assert.rejects(nearbyPlaces({}, 600, { fetch: fetchMock }), e => e.code === 'unavailable');
  const slow = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(nearbyPlaces(origin, 600, { fetch: slow, noCache: true, timeout: 20 }), e => e.code === 'timeout');
});

test('getPosition without geolocation → friendly "unsupported" error; with a mock → coords / denied', async () => {
  await assert.rejects(getPosition(), e => e.code === 'unsupported' && /type the store name/.test(e.message));
  const hadNav = 'navigator' in globalThis;
  const orig = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNav = v => Object.defineProperty(globalThis, 'navigator', { value: v, configurable: true, writable: true });
  try {
    setNav({ geolocation: { getCurrentPosition: ok => ok({ coords: { latitude: 35, longitude: -80.8, accuracy: 20 } }) } });
    assert.deepEqual(await getPosition(), { lat: 35, lng: -80.8, accuracy: 20 });
    setNav({ geolocation: { getCurrentPosition: (ok, err) => err({ code: 1 }) } });
    await assert.rejects(getPosition(), e => e.code === 'denied' && e.message === MESSAGES.denied);
    setNav({ geolocation: { getCurrentPosition: (ok, err) => err({ code: 3 }) } });
    await assert.rejects(getPosition(), e => e.code === 'timeout');
  } finally {
    if (orig) Object.defineProperty(globalThis, 'navigator', orig); else if (!hadNav) delete globalThis.navigator;
  }
});

test('withBest adds the best wallet card per place (respecting Costco Visa-only)', () => {
  const s = makeState(['amex-gold', 'citi-costco'], { valuation: 'travel' });
  const p = withBest(placesFromOverpass(OVERPASS_JSON, origin), s);
  assert.equal(p.find(x => x.name === 'Starbucks').best.cardId, 'amex-gold');
  assert.equal(p.find(x => x.name === 'Costco Wholesale').best.cardId, 'citi-costco');
  assert.equal(p.find(x => x.name === 'Costco Gasoline').best.rate, 5);
});
