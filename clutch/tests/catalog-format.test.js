import { makeState } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allCards, getCard, searchCards, walletCards, newCustomCard } from '../engine/catalog.js';
import { money, cents, rateLabel, rateShort, plural, daysLeftLabel, distance, periodLabel } from '../engine/format.js';
import { setData, getData } from '../engine/data.js';

test('allCards / getCard include custom cards from state', () => {
  const c = newCustomCard({ name: 'Local CU Visa', annualFee: 0, rates: { groceries: 3 } });
  const s = makeState(['amex-gold', c.id, 'missing-card'], {}, { custom: [c] });
  assert.equal(allCards(s).length, 10);
  assert.equal(getCard(c.id, s).custom, true);
  assert.equal(getCard('amex-gold').short, 'Amex Gold');
  assert.equal(getCard('nope'), null);
  assert.deepEqual(walletCards(s).map(x => x.card.id), ['amex-gold', c.id]);
  assert.ok(c.id.startsWith('custom-local-cu-visa-'));
  assert.deepEqual(c.earn.at(-1), { cat: 'other', rate: 1 });
});

test('searchCards: exact, initials, issuer, typo; popular first; discontinued last', () => {
  assert.equal(searchCards('amex gold')[0].id, 'amex-gold');
  assert.equal(searchCards('csp')[0].id, 'chase-sapphire-preferred');
  assert.equal(searchCards('saphire')[0].id, 'chase-sapphire-preferred', 'typo');
  assert.ok(searchCards('chase').every(c => c.issuer === 'Chase'));
  assert.equal(searchCards('costco')[0].id, 'citi-costco');
  assert.equal(searchCards('zzzz').length, 0);
  const all = searchCards('');
  assert.equal(all.length, 9);
  assert.equal(all.at(-1).id, 'usbank-cash-plus', 'non-popular last');
  // discontinued sinks
  const d = getData();
  setData({ ...d, CARDS: d.CARDS.map(c => (c.id === 'apple-card' ? { ...c, discontinued: true } : c)) });
  try {
    assert.equal(searchCards('').at(-1).id, 'apple-card');
    assert.equal(searchCards('card').at(-1).id, 'apple-card');
  } finally { setData(d); }
});

test('format helpers', () => {
  assert.equal(money(10), '$10');
  assert.equal(money(10.5), '$10.50');
  assert.equal(money(1234), '$1,234');
  assert.equal(money(1234.56), '$1,235');
  assert.equal(money(-5), '-$5');
  assert.equal(money(7.68, { cents: true }), '$7.68');
  assert.equal(cents(6.4), '6.4¢');
  assert.equal(cents(3), '3¢');
  assert.equal(cents(2.999), '3¢');
  assert.equal(rateLabel(4, 'MR'), '4x Amex points');
  assert.equal(rateLabel(3, 'CASH'), '3% cash back');
  assert.equal(rateLabel(1.5, 'UR'), '1.5x Chase points');
  assert.equal(rateLabel(2, 'CUSTOM'), '2x points');
  assert.equal(rateShort(4, 'MR'), '4x points');
  assert.equal(plural(1, 'day'), '1 day');
  assert.equal(plural(3, 'day'), '3 days');
  assert.equal(daysLeftLabel(0), 'Last day');
  assert.equal(daysLeftLabel(1), '1 day left');
  assert.equal(daysLeftLabel(9), '9 days left');
  assert.equal(daysLeftLabel(-1), 'Ended');
  assert.equal(distance(120), '390 ft');
  assert.equal(distance(1609.344), '1.0 mi');
  assert.equal(periodLabel('month'), 'this month');
});
