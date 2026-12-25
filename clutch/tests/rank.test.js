import { makeState, ALL_IDS } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, bestFor, cheatSheet, walletGaps, scoreCard, choiceGroups, issuerKey } from '../engine/rank.js';
import { markUsed } from '../engine/benefits.js';
import { newCustomCard } from '../engine/catalog.js';

const ids = rs => rs.map(r => r.cardId);
const top = rs => rs[0];

test('dining at Starbucks: Amex Gold beats Sapphire Preferred (travel valuation)', () => {
  const s = makeState(['chase-sapphire-preferred', 'amex-gold'], { valuation: 'travel' });
  const r = rank({ merchantId: 'starbucks', date: '2026-12-10' }, s);
  assert.equal(top(r).cardId, 'amex-gold');
  assert.equal(top(r).headline, '4x Amex points');
  assert.equal(top(r).centsPerDollar, 6.4);
  assert.equal(top(r).unit, 'x');
  assert.equal(top(r).matchedBy, 'category');
  assert.match(top(r).why, /^Use your Amex Gold — Starbucks counts as dining, so it earns 4x points, about 6\.4¢ back for every \$1\.$/);
  assert.ok(top(r).caveats.some(c => /\$50,000/.test(c)), 'cap surfaced');
  assert.equal(r[1].cardId, 'chase-sapphire-preferred');
  assert.equal(r[1].centsPerDollar, 4.5);
});

test('cash valuation is honest: Sapphire Preferred (3¢) beats Amex Gold (2.4¢) for dining', () => {
  const s = makeState(['chase-sapphire-preferred', 'amex-gold'], { valuation: 'cash' });
  const r = rank({ category: 'dining' }, s);
  assert.deepEqual(ids(r), ['chase-sapphire-preferred', 'amex-gold']);
  assert.equal(r[1].centsPerDollar, 2.4);
});

test('per-program cpp override beats the default valuation', () => {
  const s = makeState(['chase-sapphire-preferred', 'amex-gold'], { valuation: 'cash', cpp: { MR: 2 } });
  const r = rank({ category: 'dining' }, s);
  assert.equal(top(r).cardId, 'amex-gold');
  assert.equal(top(r).centsPerDollar, 8);
});

test('Costco: non-Visa cards are excluded with a caveat; Costco Visa wins', () => {
  const s = makeState(['amex-gold', 'citi-costco', 'chase-freedom-flex', 'chase-sapphire-preferred']);
  const r = rank({ merchantId: 'costco', date: '2026-12-10' }, s);
  assert.equal(top(r).cardId, 'citi-costco');
  assert.equal(top(r).rate, 2);
  assert.equal(top(r).matchedBy, 'merchant');
  const amex = r.find(x => x.cardId === 'amex-gold');
  const flex = r.find(x => x.cardId === 'chase-freedom-flex');
  assert.ok(amex.excluded && flex.excluded);
  assert.equal(amex.centsPerDollar, 0);
  assert.match(amex.caveats[0], /Costco only takes Visa/);
  assert.deepEqual(ids(r).slice(-2).sort(), ['amex-gold', 'chase-freedom-flex']);
});

test('Costco gas: merchant rule (5%) beats the gas category rule (4%)', () => {
  const s = makeState(['citi-costco', 'apple-card']);
  const r = bestFor('costco gas', s).results;
  assert.equal(top(r).cardId, 'citi-costco');
  assert.equal(top(r).rate, 5);
  assert.ok(r.find(x => x.cardId === 'apple-card').excluded, 'Apple Card (Mastercard) excluded at Costco gas');
});

test('Amazon with Prime picks Prime Visa (5%); without Prime it drops to 3% and tips', () => {
  const wallet = ['chase-prime-visa', 'apple-card', 'chase-sapphire-preferred'];
  let r = rank({ merchantId: 'amazon' }, makeState(wallet, { prime: true }));
  assert.equal(top(r).cardId, 'chase-prime-visa');
  assert.equal(top(r).rate, 5);
  assert.equal(top(r).headline, '5% Amazon cash back');
  r = rank({ merchantId: 'amazon' }, makeState(wallet, { prime: false }));
  const pv = r.find(x => x.cardId === 'chase-prime-visa');
  assert.equal(pv.rate, 3);
  assert.ok(pv.tips.some(t => /5% if you have Amazon Prime/.test(t)));
  assert.equal(top(r).cardId, 'chase-prime-visa');
});

test('Apple Pay toggle changes the Apple Card rate', () => {
  const wallet = ['apple-card', 'chase-sapphire-preferred'];
  let r = rank({ category: 'other' }, makeState(wallet, { applePay: true }));
  assert.equal(top(r).cardId, 'apple-card');
  assert.equal(top(r).rate, 2);
  assert.ok(top(r).caveats.includes('Only when you pay with Apple Pay'));
  r = rank({ category: 'other' }, makeState(wallet, { applePay: false }));
  const ac = r.find(x => x.cardId === 'apple-card');
  assert.equal(ac.rate, 1);
  assert.ok(ac.tips.some(t => /2% if you pay with Apple Pay/.test(t)));
  // Apple merchant 3% applies regardless of Apple Pay
  r = rank({ merchantId: 'apple' }, makeState(wallet, { applePay: false }));
  assert.equal(r.find(x => x.cardId === 'apple-card').rate, 3);
});

test('Freedom Flex rotating categories follow the query date quarter', () => {
  const s = makeState(['chase-freedom-flex']);
  const q3 = rank({ category: 'gas', date: '2026-08-15' }, s)[0];
  assert.equal(q3.rate, 5);
  assert.equal(q3.matchedBy, 'rotating');
  assert.ok(q3.caveats.some(c => /\$1,500/.test(c)), 'rotating cap shown');
  assert.ok(q3.caveats.some(c => /Activate/.test(c)), 'activation reminder');
  assert.match(q3.why, /gas is one of this quarter's bonus categories/);
  assert.equal(rank({ category: 'gas', date: '2026-10-01' }, s)[0].rate, 1, 'Q4 gas back to base');
  assert.equal(rank({ category: 'gas', date: '2026-09-30' }, s)[0].rate, 5, 'Sep 30 still Q3');
  assert.equal(rank({ category: 'groceries', date: '2026-12-31' }, s)[0].rate, 5);
  assert.equal(rank({ merchantId: 'target', date: '2026-11-02' }, s)[0].rate, 5, 'rotating merchant');
  assert.equal(rank({ merchantId: 'walmart', category: 'groceries', date: '2026-11-02' }, s)[0].rate, 1, 'excluded merchant');
});

test('Freedom Flex unknown quarter: base rate + caveat + needsSetup; user override applies', () => {
  let s = makeState(['chase-freedom-flex']);
  const r = rank({ category: 'gas', date: '2027-01-01' }, s)[0];
  assert.equal(r.rate, 1);
  assert.ok(r.caveats.includes("This quarter's 5% categories aren't announced yet — tap to set them"));
  assert.deepEqual(r.needsSetup, { type: 'rotating', cardId: 'chase-freedom-flex', quarter: '2027-Q1' });
  s = makeState([{ cardId: 'chase-freedom-flex', rotatingOverride: { '2027-Q1': ['gas', 'amazon'] } }]);
  const o = rank({ category: 'gas', date: '2027-02-10' }, s)[0];
  assert.equal(o.rate, 5);
  assert.ok(!o.caveats.some(c => /aren't announced/.test(c)));
  assert.equal(rank({ merchantId: 'amazon', date: '2027-02-10' }, s)[0].rate, 5, 'override can name merchants');
});

test('Citi Custom Cash: no choice → assumes the category qualifies (with caveat); choice → only that category', () => {
  let s = makeState(['citi-custom-cash']);
  let r = rank({ category: 'gas' }, s)[0];
  assert.equal(r.rate, 5);
  assert.equal(r.assumed, true);
  assert.ok(r.caveats.some(c => /only if gas is your top spending category/.test(c)));
  assert.equal(rank({ category: 'online_retail' }, s)[0].rate, 1, 'not an option category');
  s = makeState([{ cardId: 'citi-custom-cash', choice: 'dining' }]);
  r = rank({ category: 'dining' }, s)[0];
  assert.equal(r.rate, 5);
  assert.equal(r.assumed, false);
  assert.ok(!r.caveats.some(c => /top spending category/.test(c)));
  assert.equal(rank({ category: 'gas' }, s)[0].rate, 1);
});

test('US Bank Cash+: chooseCategory picks (2), second group, alsoCovers, and the "pick" caveat', () => {
  let s = makeState(['usbank-cash-plus']);
  let r = rank({ category: 'utilities' }, s)[0];
  assert.equal(r.rate, 1);
  assert.ok(r.caveats.some(c => /Pick utilities as this card's bonus category to get 5%/.test(c)));
  assert.equal(r.needsSetup.type, 'choice');
  s = makeState([{ cardId: 'usbank-cash-plus', choice: ['utilities', 'streaming', 'fitness'], choice2: 'gas' }]);
  assert.equal(rank({ category: 'utilities' }, s)[0].rate, 5);
  assert.equal(rank({ category: 'streaming' }, s)[0].rate, 5);
  assert.equal(rank({ category: 'fitness' }, s)[0].rate, 1, 'only 2 picks count');
  assert.equal(rank({ category: 'gas' }, s)[0].rate, 2);
  const ev = rank({ category: 'ev_charging' }, s)[0];
  assert.equal(ev.rate, 2, 'gas pick also covers EV charging');
  assert.match(ev.why, /you picked gas as its bonus category/);
  const groups = choiceGroups(rank({ category: 'gas' }, s)[0].card, s.wallet[0]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].picks, 2);
  assert.deepEqual(groups[1].current, ['gas']);
});

test('portal rules are tips unless booking through that issuer portal', () => {
  const s = makeState(['chase-sapphire-preferred', 'amex-gold']);
  let r = rank({ category: 'hotels' }, s);
  const csp = r.find(x => x.cardId === 'chase-sapphire-preferred');
  assert.equal(csp.rate, 2);
  assert.equal(csp.matchedBy, 'parent');
  assert.ok(csp.tips.includes('5x if you book through Chase Travel'));
  r = rank({ category: 'hotels', portal: 'chase' }, s);
  assert.equal(top(r).cardId, 'chase-sapphire-preferred');
  assert.equal(top(r).rate, 5);
  assert.equal(top(r).matchedBy, 'portal');
  assert.ok(top(r).caveats.includes('Only when you book through Chase Travel'));
  const gold = r.find(x => x.cardId === 'amex-gold');
  assert.equal(gold.rate, 1, 'Chase portal does not unlock Amex Travel rate');
  assert.ok(gold.tips.includes('2x if you book through Amex Travel'));
  r = rank({ category: 'hotels', portal: true }, s);
  assert.equal(r.find(x => x.cardId === 'amex-gold').rate, 2, 'generic portal unlocks every portal');
  const b = bestFor('booking a hotel on chase travel', s);
  assert.equal(b.resolution.portal, true);
  assert.equal(b.resolution.portalIssuer, 'chase');
  assert.equal(b.results[0].rate, 5);
});

test('parent category fallback: flights → travel → other', () => {
  const s = makeState(['chase-sapphire-preferred', 'amex-gold', 'chase-freedom-flex'], { valuation: 'cash' });
  const r = rank({ category: 'flights' }, s);
  const csp = r.find(x => x.cardId === 'chase-sapphire-preferred');
  assert.equal(csp.rate, 2);
  assert.equal(csp.matchedBy, 'parent');
  assert.match(csp.why, /on all travel, including flights/);
  assert.equal(r.find(x => x.cardId === 'amex-gold').rate, 3);
  assert.equal(r.find(x => x.cardId === 'amex-gold').matchedBy, 'category');
  const flex = r.find(x => x.cardId === 'chase-freedom-flex');
  assert.equal(flex.rate, 1);
  assert.equal(flex.matchedBy, 'base');
  assert.equal(rank({ category: 'car_rental' }, makeState(['amex-gold']))[0].rate, 1);
});

test('ties: no foreign fee first, then lower annual fee', () => {
  let r = rank({ category: 'other', date: '2026-11-01' }, makeState(['usbank-cash-plus', 'chase-prime-visa']));
  assert.deepEqual(ids(r), ['chase-prime-visa', 'usbank-cash-plus']);
  const a = { ...newCustomCard({ name: 'Fee card', annualFee: 95, rates: { other: 2 } }), foreignFee: 0 };
  const b = { ...newCustomCard({ name: 'Free card', annualFee: 0, rates: { other: 2 } }), foreignFee: 0 };
  const s = makeState([a.id, b.id], {}, { custom: [a, b] });
  r = rank({ category: 'other' }, s);
  assert.deepEqual(ids(r), [b.id, a.id]);
});

test('value for an amount, with cap blending', () => {
  const s = makeState(['amex-gold'], { valuation: 'travel' });
  const r = bestFor('$120 at whole foods', s).results[0];
  assert.equal(r.value, 7.68);
  assert.match(r.why, /That's about \$7\.68 back on this purchase\./);
  const big = rank({ category: 'dining', amount: 60000 }, s)[0];
  assert.equal(big.value, (50000 * 4 + 10000 * 1) * 1.6 / 100);
  const cash = rank({ merchantId: 'amazon', amount: 40 }, makeState(['chase-prime-visa'], { prime: true }))[0];
  assert.equal(cash.value, 2);
});

test('benefitHit when a remaining credit matches the merchant', () => {
  const s = makeState(['amex-gold', 'apple-card']);
  let r = rank({ merchantId: 'uber', date: '2026-12-10' }, s);
  const gold = r.find(x => x.cardId === 'amex-gold');
  assert.ok(gold.benefitHit);
  assert.equal(gold.benefitHit.remaining, 10);
  assert.equal(gold.benefitHit.text, 'You still have $10 of Uber Cash this month');
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2026-12-05');
  r = rank({ merchantId: 'uber-eats', date: '2026-12-10' }, s);
  assert.equal(r.find(x => x.cardId === 'amex-gold').benefitHit, undefined);
  r = rank({ merchantId: 'uber-eats', date: '2027-01-02' }, s);
  assert.ok(r.find(x => x.cardId === 'amex-gold').benefitHit, 'new month, credit is back');
});

test('why/headline strings are plain English (no MR / UR / cpp jargon)', () => {
  const s = makeState(ALL_IDS, { valuation: 'travel', prime: true });
  for (const q of ['starbucks', 'costco', 'amazon', 'flight', 'hotel', 'gas', 'phone bill', 'whole foods', 'uber']) {
    for (const r of bestFor(q, s, { date: '2026-12-10' }).results) {
      for (const t of [r.why, r.headline, ...r.caveats, ...r.tips]) {
        assert.ok(!/\b(MR|UR|TYP|cpp)\b/.test(t), `jargon in "${t}"`);
        assert.ok(!/undefined|NaN|\[object/.test(t), `broken text "${t}"`);
      }
    }
  }
});

test('only wallet cards are ranked; unknown wallet ids are ignored; empty wallet → []', () => {
  const s = makeState(['amex-gold', 'nope-card']);
  assert.deepEqual(ids(rank({ category: 'dining' }, s)), ['amex-gold']);
  assert.deepEqual(rank({ category: 'dining' }, makeState([])), []);
});

test('custom cards: cash and points with their own cpp', () => {
  const c = newCustomCard({ name: 'Credit Union Visa', rates: { groceries: 3, other: 1.5 } });
  const p = newCustomCard({ name: 'Store points', cashBack: false, cpp: 0.5, rates: { groceries: 10 } });
  const s = makeState([c.id, p.id], {}, { custom: [c, p] });
  const r = rank({ category: 'groceries' }, s);
  assert.equal(top(r).cardId, p.id);
  assert.equal(top(r).centsPerDollar, 5);
  assert.equal(r[1].centsPerDollar, 3);
  assert.equal(rank({ category: 'gas' }, s).find(x => x.cardId === c.id).rate, 1.5);
});

test('cheatSheet covers the everyday categories with wallet cards; top-category card wins at most one', () => {
  const s = makeState(ALL_IDS, { valuation: 'travel' });
  const cs = cheatSheet(s, { date: '2026-11-10' });
  assert.equal(cs.length, 10);
  assert.deepEqual(cs.map(c => c.category).slice(0, 3), ['dining', 'groceries', 'gas']);
  for (const c of cs) {
    assert.ok(c.best && ALL_IDS.includes(c.best.cardId), c.category);
    assert.ok(c.label && c.best.headline);
  }
  assert.ok(cs.filter(c => c.best.cardId === 'citi-custom-cash' && c.best.assumed).length <= 1);
  assert.equal(cs.find(c => c.category === 'dining').best.cardId, 'amex-gold');
  assert.deepEqual(cheatSheet(makeState([])).map(c => c.best), new Array(10).fill(null));
});

test('walletGaps suggests cards you do not have, with $ per $1,000', () => {
  const s = makeState(['apple-card']);
  const g = walletGaps(s, { date: '2026-11-10' });
  assert.ok(g.length >= 3);
  for (const x of g) {
    assert.notEqual(x.suggestion.cardId, 'apple-card');
    assert.ok(x.suggestion.gainPer1000 >= 10);
    assert.match(x.note, /would add about \$\d+ for every \$1,000/);
  }
  assert.ok(g.every((x, i) => i === 0 || g[i - 1].suggestion.gainPer1000 >= x.suggestion.gainPer1000), 'sorted by gain');
  assert.ok(!g.some(x => x.suggestion.cardId === 'chase-freedom-flex' && x.category === 'groceries'), 'no rotating-quarter suggestions');
  assert.ok(g.filter(x => x.suggestion.cardId === 'citi-custom-cash').length <= 1);
});

test('scoreCard and issuerKey helpers', () => {
  const s = makeState([]);
  const card = rank({ category: 'dining' }, makeState(['amex-gold']))[0].card;
  const r = scoreCard(card, { cardId: card.id }, { category: 'groceries' }, s);
  assert.equal(r.rate, 4);
  assert.equal(issuerKey('American Express'), 'amex');
  assert.equal(issuerKey('Capital One'), 'capitalone');
});
