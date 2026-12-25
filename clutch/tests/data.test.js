// LEDGER data integrity tests. Run: node --test tests/data.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, PARENT, EVERYDAY } from '../data/categories.js';
import { PROGRAMS } from '../data/programs.js';
import { CARDS } from '../data/cards.js';
import { MERCHANTS, merchantById } from '../data/merchants.js';
import { ROTATING } from '../data/rotating.js';

const REQUIRED_CATS = ['dining', 'groceries', 'gas', 'ev_charging', 'travel', 'flights', 'hotels', 'car_rental', 'transit',
  'rideshare', 'streaming', 'drugstores', 'online_retail', 'wholesale', 'home_improvement', 'entertainment', 'phone_internet',
  'utilities', 'department_stores', 'fitness', 'other'];
const PERIODS = ['month', 'quarter', 'half', 'year', 'cardyear', 'every4y', 'every5y'];
const CAP_PERIODS = ['month', 'quarter', 'year', 'cardyear'];
const NETWORKS = ['amex', 'visa', 'mastercard', 'discover'];
const TIERS = ['premium', 'mid', 'no-fee'];
const FINISHES = ['metal', 'matte', 'gloss'];
const HEX = /^#[0-9a-f]{6}$/i;

const catIds = new Set(CATEGORIES.map(c => c.id));
const merchIds = new Set(MERCHANTS.map(m => m.id));
const dupes = arr => arr.filter((x, i) => arr.indexOf(x) !== i);
const asArr = v => (Array.isArray(v) ? v : v == null ? [] : [v]);

test('categories: exact required ids, unique, labelled, synonyms', () => {
  const ids = CATEGORIES.map(c => c.id);
  assert.deepEqual(dupes(ids), []);
  for (const id of REQUIRED_CATS) assert.ok(catIds.has(id), `missing category ${id}`);
  assert.equal(ids.length, REQUIRED_CATS.length, 'no extra categories');
  for (const c of CATEGORIES) {
    assert.equal(c.icon, c.id, `${c.id} icon key`);
    assert.ok(c.label && c.blurb, `${c.id} label/blurb`);
    assert.ok(Array.isArray(c.synonyms) && c.synonyms.length >= 3, `${c.id} synonyms`);
    for (const s of c.synonyms) assert.equal(s, s.toLowerCase(), `${c.id} synonym lower-case: ${s}`);
  }
  for (const [k, v] of Object.entries(PARENT)) { assert.ok(catIds.has(k)); assert.ok(catIds.has(v)); }
  assert.deepEqual(PARENT, { flights: 'travel', hotels: 'travel', car_rental: 'travel', transit: 'travel', rideshare: 'travel' });
  assert.deepEqual(EVERYDAY, ['dining', 'groceries', 'gas', 'online_retail', 'travel', 'drugstores', 'streaming', 'wholesale', 'home_improvement', 'other']);
});

test('programs: sane values', () => {
  for (const [k, p] of Object.entries(PROGRAMS)) {
    assert.ok(p.name && p.short && p.unit, `${k} fields`);
    assert.ok(p.cashCpp > 0 && p.cashCpp <= 2, `${k} cashCpp`);
    assert.ok(p.travelCpp >= p.cashCpp && p.travelCpp <= 2.5, `${k} travelCpp`);
    if (p.unit === '%') assert.equal(p.cashCpp, 1, `${k} cash program cpp = 1`);
  }
  for (const k of ['MR', 'UR', 'TYP', 'C1', 'BILT', 'CASH', 'WF', 'BOA', 'USB', 'DISCOVER', 'TRUIST', 'HILTON', 'MARRIOTT',
    'HYATT', 'IHG', 'DELTA', 'UNITED', 'AA', 'SOUTHWEST', 'ALASKA']) assert.ok(PROGRAMS[k], `program ${k}`);
});

test('merchants: >= 250, unique ids, valid categories, lower-case aliases, osm brands', () => {
  assert.ok(MERCHANTS.length >= 250, `only ${MERCHANTS.length} merchants`);
  assert.deepEqual(dupes(MERCHANTS.map(m => m.id)), []);
  for (const m of MERCHANTS) {
    assert.match(m.id, /^[a-z0-9-]+$/, `merchant id ${m.id}`);
    assert.ok(m.name, `${m.id} name`);
    assert.ok(catIds.has(m.cat), `${m.id} bad cat ${m.cat}`);
    assert.ok(Array.isArray(m.aliases), `${m.id} aliases`);
    for (const a of m.aliases) assert.equal(a, a.toLowerCase(), `${m.id} alias not lower-case: ${a}`);
    assert.ok(m.osm && Array.isArray(m.osm.brand) && m.osm.brand.length, `${m.id} osm.brand`);
    if (m.accepts) for (const n of m.accepts) assert.ok(NETWORKS.includes(n), `${m.id} accepts ${n}`);
  }
  assert.equal(merchantById('costco').cat, 'wholesale');
  assert.deepEqual(merchantById('costco').accepts, ['visa']);
  assert.equal(merchantById('walmart').cat, 'other');
  assert.equal(merchantById('target').cat, 'other');
  assert.equal(merchantById('whole-foods').cat, 'groceries');
  assert.equal(merchantById('starbucks').cat, 'dining');
  assert.equal(merchantById('doordash').cat, 'dining');
  assert.equal(merchantById('uber').cat, 'rideshare');
  assert.equal(merchantById('amazon').cat, 'online_retail');
  assert.equal(merchantById('duke-energy').cat, 'utilities');
  for (const id of ['harris-teeter', 'publix', 'food-lion', 'lowes-foods', 'ingles', 'aldi', 'trader-joes', 'wegmans', 'sprouts', 'earth-fare'])
    assert.equal(merchantById(id)?.cat, 'groceries', id);
  assert.equal(merchantById('nope'), null);
});

test('cards: >= 45, unique ids, required fields, sane numbers', () => {
  assert.ok(CARDS.length >= 45, `only ${CARDS.length} cards`);
  assert.deepEqual(dupes(CARDS.map(c => c.id)), []);
  const popular = CARDS.filter(c => c.popular).length;
  assert.ok(popular >= 12 && popular <= 20, `popular count ${popular}`);
  for (const c of CARDS) {
    const ctx = c.id;
    assert.match(c.id, /^[a-z0-9-]+$/, ctx);
    assert.ok(c.name && c.short && c.issuer, `${ctx} names`);
    assert.ok(NETWORKS.includes(c.network), `${ctx} network`);
    assert.ok(PROGRAMS[c.program], `${ctx} program ${c.program}`);
    assert.ok(TIERS.includes(c.tier), `${ctx} tier`);
    assert.ok(Number.isFinite(c.annualFee) && c.annualFee >= 0 && c.annualFee <= 1000, `${ctx} fee`);
    if (c.tier === 'no-fee') assert.equal(c.annualFee, 0, `${ctx} no-fee tier with fee`);
    assert.ok(Number.isFinite(c.foreignFee) && c.foreignFee >= 0 && c.foreignFee <= 3, `${ctx} foreignFee`);
    assert.ok(HEX.test(c.art.from) && HEX.test(c.art.to) && HEX.test(c.art.ink), `${ctx} art colors`);
    assert.ok(FINISHES.includes(c.art.finish), `${ctx} art finish`);
    assert.equal(c.verified, '2026-12', `${ctx} verified`);
    assert.match(c.source, /^https:\/\//, `${ctx} source`);

    assert.ok(Array.isArray(c.earn) && c.earn.length, `${ctx} earn`);
    const baseRules = c.earn.filter(r => r.cat === 'other' && !r.requires && !r.via && !r.merchants);
    assert.equal(baseRules.length, 1, `${ctx} needs exactly one plain base 'other' rule`);
    for (const r of c.earn) {
      assert.ok(Number.isFinite(r.rate) && r.rate > 0 && r.rate <= 15, `${ctx} rate ${r.rate}`);
      assert.ok(r.cat || r.merchants, `${ctx} rule needs cat or merchants`);
      if (r.cat) assert.ok(catIds.has(r.cat), `${ctx} unknown cat ${r.cat}`);
      for (const m of asArr(r.merchants)) assert.ok(merchIds.has(m), `${ctx} unknown merchant ${m}`);
      if (r.via) assert.equal(r.via, 'portal', `${ctx} via`);
      for (const q of asArr(r.requires)) assert.ok(['apple_pay', 'prime'].includes(q), `${ctx} requires ${q}`);
      if (r.cap) {
        assert.ok(r.cap.amount > 0, `${ctx} cap amount`);
        assert.ok(CAP_PERIODS.includes(r.cap.period), `${ctx} cap period`);
        assert.ok(Number.isFinite(r.after) && r.after < r.rate, `${ctx} after-cap rate`);
      }
    }
    const pcpp = PROGRAMS[c.program].travelCpp;
    assert.ok(Math.max(...c.earn.map(r => r.rate)) * pcpp <= 25, `${ctx} implausible value`);

    if (c.rotating) assert.ok(ROTATING[c.rotating], `${ctx} rotating key ${c.rotating}`);
    for (const g of asArr(c.chooseCategory)) {
      assert.ok(g.options.length >= 2 && g.rate > 0, `${ctx} chooseCategory`);
      for (const o of g.options) assert.ok(catIds.has(o), `${ctx} chooseCategory option ${o}`);
      if (g.default) assert.ok(g.options.includes(g.default), `${ctx} default`);
      for (const [k, v] of Object.entries(g.alsoCovers || {})) { assert.ok(g.options.includes(k)); v.forEach(x => assert.ok(catIds.has(x))); }
    }
    if (c.topCategory) {
      for (const o of c.topCategory.options) assert.ok(catIds.has(o), `${ctx} topCategory option ${o}`);
      assert.ok(c.topCategory.cap && CAP_PERIODS.includes(c.topCategory.cap.period));
    }
  }
});

test('benefits: globally unique ids, valid periods/merchants/categories, plain how-to', () => {
  const ids = [];
  for (const c of CARDS) {
    for (const b of c.benefits) {
      ids.push(b.id);
      assert.ok(b.id.startsWith(c.id + '-'), `${b.id} prefix`);
      assert.ok(b.name, `${b.id} name`);
      assert.ok(PERIODS.includes(b.period), `${b.id} period ${b.period}`);
      assert.ok(Number.isFinite(b.amount) && b.amount >= 0 && b.amount <= 1000, `${b.id} amount`);
      if (b.amount === 0) assert.ok(b.valueNote, `${b.id} non-cash perk needs valueNote`);
      assert.ok(b.how && b.how.length >= 10, `${b.id} how`);
      assert.equal(typeof b.enroll, 'boolean', `${b.id} enroll`);
      for (const m of asArr(b.merchants)) assert.ok(merchIds.has(m), `${b.id} unknown merchant ${m}`);
      if (b.cat) assert.ok(catIds.has(b.cat), `${b.id} cat`);
    }
  }
  assert.deepEqual(dupes(ids), []);
});

test('rotating: quarters well-formed, references valid', () => {
  for (const [k, R] of Object.entries(ROTATING)) {
    assert.ok(R.name && R.rate > 0 && R.cap > 0, `${k} header`);
    assert.ok(R.quarters['2026-Q4'] && R.quarters['2027-Q1'], `${k} needs 2026-Q4 and 2027-Q1`);
    for (const [q, Q] of Object.entries(R.quarters)) {
      assert.match(q, /^\d{4}-Q[1-4]$/, `${k} ${q}`);
      assert.equal(typeof Q.known, 'boolean', `${k} ${q} known`);
      if (Q.known) assert.ok(asArr(Q.cats).length || asArr(Q.merchants).length, `${k} ${q} known but empty`);
      for (const c of asArr(Q.cats)) assert.ok(catIds.has(c), `${k} ${q} cat ${c}`);
      for (const m of asArr(Q.merchants).concat(asArr(Q.excludeMerchants))) assert.ok(merchIds.has(m), `${k} ${q} merchant ${m}`);
    }
  }
  assert.equal(ROTATING['chase-freedom-flex'].quarters['2027-Q1'].known, true);
  assert.equal(ROTATING['discover-it'].quarters['2027-Q1'].known, true);
});

test('Truist cards present and verified', () => {
  for (const id of ['truist-enjoy-cash', 'truist-enjoy-travel', 'truist-enjoy-beyond']) {
    const c = CARDS.find(x => x.id === id);
    assert.ok(c, id);
    assert.ok(!c.unverified, `${id} should be verified`);
    assert.match(c.source, /truist\.com/);
  }
});
