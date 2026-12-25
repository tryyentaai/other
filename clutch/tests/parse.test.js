import './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, suggest, cleanStatement } from '../engine/parse.js';
import { levenshtein } from '../engine/text.js';

const R = t => resolve(t);

test('exact merchants, aliases and multi-word merchants', () => {
  assert.equal(R('starbucks').merchantId, 'starbucks');
  assert.equal(R('Starbucks').confidence, 1);
  assert.equal(R('whole foods').merchantId, 'whole-foods');
  assert.equal(R('Whole Foods Market').merchantId, 'whole-foods');
  assert.equal(R("trader joe's").merchantId, 'trader-joes');
  assert.equal(R('mcdonalds').merchantId, 'mcdonalds');
  assert.equal(R("McDonald's").merchantId, 'mcdonalds');
  assert.equal(R('home depot').merchantId, 'home-depot');
  const r = R('starbucks');
  assert.equal(r.kind, 'merchant');
  assert.equal(r.category, 'dining');
  assert.equal(r.label, 'Starbucks');
});

test('longest merchant wins: "uber eats" over "uber", "costco gas" over "costco"', () => {
  assert.equal(R('uber eats').merchantId, 'uber-eats');
  assert.equal(R('uber').merchantId, 'uber');
  const cg = R('costco gas');
  assert.equal(cg.merchantId, 'costco-gas');
  assert.equal(cg.category, 'gas');
  assert.ok(cg.alternatives.some(a => a.merchantId === 'costco'));
});

test('a gas word next to a store without its own gas merchant switches the category', () => {
  const r = R('target gas');
  assert.equal(r.merchantId, 'target');
  assert.equal(r.category, 'gas');
});

test('amounts: "$120 at whole foods", "120 dollars", "uber eats 40", "$1,234.50", "40 bucks"', () => {
  let r = R('$120 at whole foods');
  assert.equal(r.amount, 120);
  assert.equal(r.merchantId, 'whole-foods');
  assert.equal(R('120 dollars at costco').amount, 120);
  r = R('uber eats 40');
  assert.equal(r.amount, 40);
  assert.equal(r.merchantId, 'uber-eats');
  assert.equal(R('$1,234.50 flight').amount, 1234.5);
  assert.equal(R('dinner 40 bucks').amount, 40);
  assert.equal(R('dinner for 62.75').amount, 62.75);
  assert.equal(R('starbucks').amount, undefined);
});

test('numbers inside merchant names are not amounts ("7-eleven 20")', () => {
  const r = R('7-eleven 20');
  assert.equal(r.merchantId, 'seven-eleven');
  assert.equal(r.amount, 20);
  assert.equal(R('7 eleven').amount, undefined);
});

test('category synonyms: dinner, groceries, flight to denver, gym, phone bill', () => {
  assert.deepEqual([R('dinner').kind, R('dinner').category], ['category', 'dining']);
  assert.equal(R('takeout').category, 'dining');
  assert.equal(R('groceries').category, 'groceries');
  assert.equal(R('flight to denver').category, 'flights');
  assert.equal(R('flights').category, 'flights');
  assert.equal(R('gym').category, 'fitness');
  assert.equal(R('phone bill').category, 'phone_internet');
  assert.equal(R('electric bill').category, 'utilities');
  assert.equal(R('rental car').category, 'car_rental');
  assert.equal(R('restaurants').category, 'dining', 'plural');
});

test('merchant beats category synonym: "dinner at chipotle"', () => {
  const r = R('dinner at chipotle');
  assert.equal(r.merchantId, 'chipotle');
  assert.ok(r.alternatives.some(a => a.category === 'dining' && !a.merchantId));
});

test('ambiguous "subway" → the restaurant, with transit as an alternative', () => {
  const r = R('subway');
  assert.equal(r.merchantId, 'subway');
  assert.ok(r.alternatives.some(a => a.category === 'transit'));
});

test('portal phrases', () => {
  let r = R('booking a hotel on chase travel');
  assert.equal(r.category, 'hotels');
  assert.equal(r.portal, true);
  assert.equal(r.portalIssuer, 'chase');
  r = R('flight through amex travel');
  assert.equal(r.category, 'flights');
  assert.equal(r.portalIssuer, 'amex');
  assert.equal(R('capital one travel hotel').portalIssuer, 'capitalone');
  assert.equal(R('citi travel').portalIssuer, 'citi');
  r = R('hotel through the portal');
  assert.equal(r.portal, true);
  assert.equal(r.portalIssuer, undefined);
  r = R('chase travel');
  assert.equal(r.category, 'travel');
  assert.equal(r.portal, true);
  assert.equal(R('starbucks').portal, undefined);
});

test('typos (edit distance ≤ 2)', () => {
  assert.equal(R('starbcks').merchantId, 'starbucks');
  assert.equal(R('strabucks').merchantId, 'starbucks', 'transposition');
  assert.equal(R('chipolte').merchantId, 'chipotle');
  assert.equal(R('wholefoods').merchantId, 'whole-foods');
  assert.equal(R('whole fods').merchantId, 'whole-foods');
  assert.equal(R('netflx').merchantId, 'netflix');
  assert.equal(R('grocerys').category, 'groceries');
  assert.ok(R('starbcks').confidence < R('starbucks').confidence);
});

test('bank statement noise', () => {
  const cases = {
    'SQ *BLUE BOTTLE 0423': 'blue-bottle',
    'TST* CHIPOTLE 1234 AUSTIN TX': 'chipotle',
    'PAYPAL *NETFLIX': 'netflix',
    'AMZN Mktp US*2K4L1': 'amazon',
    'COSTCO WHSE #0123 CHARLOTTE NC': 'costco',
    'WHOLEFDS MKT 10234': 'whole-foods',
    'STARBUCKS STORE 03456 SEATTLE WA': 'starbucks',
    'UBER *TRIP HELP.UBER.COM': 'uber',
    'UBER *EATS PENDING': 'uber-eats',
    'CVS/PHARMACY #07701': 'cvs',
    'EXXONMOBIL 4567 CHARLOTTE NC': 'exxon',
    'PURCHASE AUTHORIZED ON 12/03 HARRIS TEETER #0012': 'harris-teeter',
    'APPLE.COM/BILL 866-712-7753 CA': 'apple',
    'DELTA AIR 0062345678901': 'delta',
  };
  for (const [t, id] of Object.entries(cases)) {
    const r = R(t);
    assert.equal(r.merchantId, id, `${t} → ${r.merchantId}`);
    assert.equal(r.amount, undefined, `no amount from store numbers in "${t}"`);
  }
  assert.equal(cleanStatement('SQ *BLUE BOTTLE 0423'), 'BLUE BOTTLE 0423');
  assert.equal(cleanStatement('TST* CHIPOTLE #1234'), 'CHIPOTLE');
});

test('unknown text → kind unknown, category other, title-cased label', () => {
  const r = R('qzxv plmk');
  assert.equal(r.kind, 'unknown');
  assert.equal(r.category, 'other');
  assert.equal(r.confidence, 0);
  assert.equal(r.label, 'Qzxv Plmk');
  assert.equal(R('').kind, 'unknown');
  assert.equal(R(null).category, 'other');
});

test('partial typing resolves by prefix ("starb") and suggest() lists matches', () => {
  assert.equal(R('starb').merchantId, 'starbucks');
  const s = suggest('star');
  assert.equal(s[0].merchantId, 'starbucks');
  const g = suggest('gro');
  assert.ok(g.some(x => x.kind === 'category' && x.category === 'groceries'));
  assert.ok(suggest('who').some(x => x.merchantId === 'whole-foods'));
  assert.deepEqual(suggest(''), []);
  assert.ok(suggest('c', 3).length <= 3);
});

test('levenshtein with transpositions and early exit', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('abcd', 'abdc'), 1);
  assert.equal(levenshtein('', 'abc'), 3);
  assert.equal(levenshtein('starbucks', 'starbcks'), 1);
  assert.ok(levenshtein('abcdefgh', 'zzzzzzzz', 2) > 2);
});
