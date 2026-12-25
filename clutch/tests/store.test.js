import './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../engine/store.js';

function fakeStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}

test('memory fallback in Node; load() returns a full default state', () => {
  store.setStorage(null);
  assert.equal(store.isPersistent(), false);
  const s = store.load();
  assert.deepEqual(s.wallet, []);
  assert.equal(s.settings.valuation, 'cash');
  assert.equal(s.settings.applePay, true);
  assert.equal(s.v, 1);
  assert.equal(store.STORAGE_KEY, 'clutch:v1');
});

test('update() mutates a draft, saves under clutch:v1 and notifies subscribers; unsubscribe works', () => {
  const fs = fakeStorage();
  store.setStorage(fs);
  store.load();
  let calls = 0, last;
  const off = store.subscribe(s => { calls++; last = s; });
  const before = store.get();
  const next = store.update(d => { d.wallet.push({ cardId: 'amex-gold' }); d.settings.prime = true; });
  assert.equal(calls, 1);
  assert.equal(last.wallet[0].cardId, 'amex-gold');
  assert.equal(before.wallet.length, 0, 'previous state object not mutated');
  assert.equal(JSON.parse(fs._m.get('clutch:v1')).settings.prime, true);
  store.update(() => ({ ...next, onboarded: true }));
  assert.equal(store.get().onboarded, true, 'fn may return a new state');
  off();
  store.update(d => { d.onboarded = false; });
  assert.equal(calls, 2);
});

test('a subscriber that throws does not break others', () => {
  store.setStorage(null);
  store.load();
  let ok = 0;
  const a = store.subscribe(() => { throw new Error('boom'); });
  const b = store.subscribe(() => { ok++; });
  const origError = console.error; console.error = () => {};
  try { store.update(d => { d.onboarded = true; }); } finally { console.error = origError; }
  a(); b();
  assert.equal(ok, 1);
});

test('broken storage never throws (private mode / quota)', () => {
  const evil = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  store.setStorage(evil);
  assert.doesNotThrow(() => store.load());
  assert.doesNotThrow(() => store.update(d => { d.wallet.push({ cardId: 'x' }); }));
  assert.equal(store.get().wallet.length, 1, 'kept in memory');
  assert.doesNotThrow(() => store.reset());
});

test('corrupt JSON in storage → defaults; migrate/normalize fill missing fields', () => {
  const fs = fakeStorage();
  fs.setItem('clutch:v1', '{not json');
  store.setStorage(fs);
  assert.deepEqual(store.load().wallet, []);
  const m = store.migrate({ wallet: [{ cardId: 'a' }, null, { nope: 1 }], settings: { theme: 'light' } });
  assert.deepEqual(m.wallet, [{ cardId: 'a' }]);
  assert.equal(m.settings.theme, 'light');
  assert.equal(m.settings.valuation, 'cash');
  assert.deepEqual(m.usage, {});
});

test('exportJSON / importJSON round-trip; invalid backups throw friendly errors', () => {
  store.setStorage(null);
  store.load();
  store.update(d => { d.wallet = [{ cardId: 'amex-gold', nickname: 'Gold' }]; d.settings.valuation = 'travel'; });
  const text = store.exportJSON();
  assert.match(text, /"app": "clutch"/);
  store.reset();
  assert.equal(store.get().wallet.length, 0);
  const s = store.importJSON(text);
  assert.equal(s.wallet[0].nickname, 'Gold');
  assert.equal(s.settings.valuation, 'travel');
  assert.equal(s.app, undefined);
  assert.throws(() => store.importJSON('nope'), /isn't a Clutch backup/);
  assert.throws(() => store.importJSON('[1,2]'), /isn't a Clutch backup/);
});

test('addRecent keeps 8 most-recent unique searches', () => {
  store.setStorage(null);
  store.load();
  for (const t of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'B']) store.addRecent(t);
  const r = store.get().recent;
  assert.equal(r.length, 8);
  assert.equal(r[0], 'B');
  assert.equal(r.filter(x => x.toLowerCase() === 'b').length, 1);
});
