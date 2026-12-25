import test from 'node:test';
import assert from 'node:assert/strict';
import { bestFor } from '../engine/rank.js';
import { DEFAULT_STATE } from '../engine/store.js';
import { ROTATING } from '../data/rotating.js';

const mk = (extra = {}) => { const s = structuredClone(DEFAULT_STATE); s.wallet = [{ cardId: 'chase-freedom-flex', ...extra }, { cardId: 'citi-double-cash' }]; return s; };
const q1 = ROTATING['chase-freedom-flex'].quarters['2027-Q1'];
const before = new Date(2027, 0, 10), after = new Date(2027, 2, 20);

test('rotating bonus assumed before activation deadline', () => {
  const r = bestFor('harris teeter', mk(), { date: before }).results[0];
  assert.equal(r.cardId, 'chase-freedom-flex');
  assert.ok(r.caveats.some(c => /activate/i.test(c)));
});
test('after deadline the bonus needs confirmation', () => {
  assert.ok(q1.activateBy, 'Q1 2027 has an activation deadline');
  const res = bestFor('harris teeter', mk(), { date: after }).results;
  const ff = res.find(r => r.cardId === 'chase-freedom-flex');
  assert.notEqual(ff.matchedBy, 'rotating');
  assert.equal(ff.needsSetup?.type, 'activate');
  assert.ok(ff.tips.some(t => /activated/.test(t)));
});
test('confirmed activation keeps the bonus after the deadline', () => {
  const r = bestFor('harris teeter', mk({ activated: { '2027-Q1': true } }), { date: after }).results[0];
  assert.equal(r.cardId, 'chase-freedom-flex');
  assert.equal(r.matchedBy, 'rotating');
});
test('explicit "not activated" turns the bonus off', () => {
  const ff = bestFor('harris teeter', mk({ activated: { '2027-Q1': false } }), { date: before }).results.find(r => r.cardId === 'chase-freedom-flex');
  assert.notEqual(ff.matchedBy, 'rotating');
});
