import { makeState } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV, splitCSV, parseAmount, parseDate, analyze, analyzeCSV, accountsIn, guessCardForAccount, mapRawCategory } from '../engine/importer.js';

const fx = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const byDesc = (rows, re) => rows.find(r => re.test(r.description));

test('splitCSV: quoted commas, escaped quotes, newlines inside quotes, CRLF-normalized input', () => {
  const rows = splitCSV('a,"b, c","say ""hi""","multi\nline",\n1,2,3,4,5');
  assert.deepEqual(rows[0], ['a', 'b, c', 'say "hi"', 'multi\nline', '']);
  assert.deepEqual(rows[1], ['1', '2', '3', '4', '5']);
  assert.deepEqual(splitCSV('x;y\n1;2', ';'), [['x', 'y'], ['1', '2']]);
});

test('parseAmount handles $, commas, parentheses, trailing minus', () => {
  assert.equal(parseAmount('$1,234.56'), 1234.56);
  assert.equal(parseAmount('-$12.34'), -12.34);
  assert.equal(parseAmount('$-12.34'), -12.34);
  assert.equal(parseAmount('(45.00)'), -45);
  assert.equal(parseAmount('12.34-'), -12.34);
  assert.equal(parseAmount(' 7 '), 7);
  assert.ok(Number.isNaN(parseAmount('')));
  assert.ok(Number.isNaN(parseAmount('n/a')));
});

test('parseDate handles US, ISO, 2-digit years, month names; rejects impossible dates', () => {
  assert.equal(parseDate('12/03/2026'), '2026-12-03');
  assert.equal(parseDate('1/5/26'), '2026-01-05');
  assert.equal(parseDate('2026-12-03'), '2026-12-03');
  assert.equal(parseDate('2026/2/9'), '2026-02-09');
  assert.equal(parseDate('03-Dec-2026'), '2026-12-03');
  assert.equal(parseDate('Dec 3, 2026'), '2026-12-03');
  assert.equal(parseDate('02/29/2028'), '2028-02-29');
  assert.equal(parseDate('02/29/2027'), null);
  assert.equal(parseDate('13/01/2026'), null);
  assert.equal(parseDate('Total Inflows:'), null);
});

test('Quicken Classic export: BOM, CRLF, preamble, leading blank column, totals footer, transfers', () => {
  const { rows, format, errors, skipped, spendSign } = parseCSV(fx('quicken.csv'));
  assert.equal(format, 'quicken');
  assert.equal(spendSign, -1, 'Quicken shows spending as negative');
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 9);
  assert.deepEqual(skipped, { payment: 1, transfer: 1, refund: 1, fee: 0, income: 0 });
  const sb = byDesc(rows, /STARBUCKS/);
  assert.deepEqual([sb.date, sb.amount, sb.merchantId, sb.category, sb.account], ['2026-11-03', 6.45, 'starbucks', 'dining', 'Amex Gold']);
  assert.equal(byDesc(rows, /AMZN/).amount, 1049.99, 'thousands separator');
  assert.equal(byDesc(rows, /AMZN/).merchantId, 'amazon');
  assert.equal(byDesc(rows, /MARIOS/).category, 'dining', 'unknown merchant falls back to Quicken category');
  assert.equal(byDesc(rows, /HARDWARE/).category, 'home_improvement');
  assert.equal(byDesc(rows, /WHOLEFDS/).merchantId, 'whole-foods');
  assert.equal(byDesc(rows, /SHELL/).category, 'gas');
  assert.ok(rows.every(r => r.amount > 0));
  assert.deepEqual(accountsIn(rows).map(a => a.account).sort(), ['Amex Gold', 'Chase Sapphire']);
});

test('Chase export: purchases negative; payments, returns and fees skipped', () => {
  const { rows, format, skipped, spendSign } = parseCSV(fx('chase.csv'));
  assert.equal(format, 'chase');
  assert.equal(spendSign, -1);
  assert.equal(rows.length, 5);
  assert.deepEqual(skipped, { payment: 1, transfer: 0, refund: 1, fee: 1, income: 0 });
  assert.equal(byDesc(rows, /COSTCO/).merchantId, 'costco');
  assert.equal(byDesc(rows, /COSTCO/).amount, 212.4, 'quoted description with a comma');
  assert.equal(byDesc(rows, /DELTA/).category, 'flights');
  assert.equal(byDesc(rows, /NETFLIX/).merchantId, 'netflix');
  assert.equal(byDesc(rows, /CHIPOTLE/).merchantId, 'chipotle');
});

test('Amex export: purchases positive, payments negative', () => {
  const { rows, format, skipped, spendSign } = parseCSV(fx('amex.csv'));
  assert.equal(format, 'amex');
  assert.equal(spendSign, 1);
  assert.equal(rows.length, 3);
  assert.equal(skipped.payment, 1);
  assert.equal(byDesc(rows, /GRUBHUB/).merchantId, 'grubhub');
  assert.equal(byDesc(rows, /HARRIS/).merchantId, 'harris-teeter');
});

test('Citi and Capital One: separate Debit/Credit columns', () => {
  let p = parseCSV(fx('citi.csv'));
  assert.equal(p.format, 'citi');
  assert.deepEqual(p.rows.map(r => [r.merchantId, r.amount]), [['shell', 45], ['cvs', 22.18]]);
  assert.equal(p.skipped.payment, 1);
  p = parseCSV(fx('capitalone.csv'));
  assert.equal(p.format, 'capitalone');
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].merchantId, 'trader-joes');
  assert.equal(p.rows[0].account, '1234');
  assert.equal(p.rows[1].category, 'entertainment', 'bank category used for unknown merchant');
  assert.equal(p.skipped.payment, 1);
});

test('generic CSV: detects sign convention from payment rows; semicolons; junk', () => {
  const g = parseCSV('When;What;Amount\n2026-12-01;Starbucks;-5.00\n2026-12-02;AUTOPAY PAYMENT;250.00\n2026-12-03;Shell;-40\n'.replace('When', 'Date').replace('What', 'Description'));
  assert.equal(g.format, 'generic');
  assert.equal(g.spendSign, -1);
  assert.equal(g.rows.length, 2);
  const g2 = parseCSV('Date,Description,Amount\n12/01/2026,Starbucks,5.00\n12/02/2026,Shell,40\n12/03/2026,Refund thing,-3\n');
  assert.equal(g2.spendSign, 1);
  assert.equal(g2.rows.length, 2);
  assert.equal(g2.skipped.refund, 1);
  assert.equal(parseCSV('').rows.length, 0);
  assert.match(parseCSV('hello,world\n1,2').errors[0].message, /column names/);
  const bad = parseCSV('Date,Description,Amount\nnot-a-date,Starbucks,5\n12/01/2026,Shell,\n');
  assert.equal(bad.errors.length, 2);
});

test('mapRawCategory understands Quicken, Chase, Amex and Capital One categories', () => {
  assert.equal(mapRawCategory('Food & Dining:Restaurants'), 'dining');
  assert.equal(mapRawCategory('Auto & Transport:Gas & Fuel'), 'gas');
  assert.equal(mapRawCategory('Food & Drink'), 'dining');
  assert.equal(mapRawCategory('Merchandise & Supplies-Groceries'), 'groceries');
  assert.equal(mapRawCategory('Travel-Airline'), 'flights');
  assert.equal(mapRawCategory('Lodging'), 'hotels');
  assert.equal(mapRawCategory('Shopping'), null);
});

test('analyze: earned vs optimal, misses by merchant, credits detected, unmapped accounts', () => {
  const s = makeState(['amex-gold', 'chase-sapphire-preferred', 'citi-costco', 'chase-prime-visa'], { valuation: 'cash', prime: true });
  const { rows } = parseCSV(fx('quicken.csv'));
  assert.equal(guessCardForAccount('Amex Gold', s), 'amex-gold');
  assert.equal(guessCardForAccount('Chase Sapphire', s), 'chase-sapphire-preferred');
  const rep = analyze(rows, { cardIdForAccount: { 'Amex Gold': 'amex-gold', 'Chase Sapphire': 'chase-sapphire-preferred' } }, s);
  const total = rows.reduce((a, r) => a + r.amount, 0);
  assert.equal(rep.totalSpend, Math.round(total * 100) / 100);
  assert.ok(rep.optimal >= rep.earned);
  assert.equal(rep.missed, Math.round((rep.optimal - rep.earned) * 100) / 100);
  assert.equal(rep.unmapped.count, 0);
  // Amazon on Amex Gold (1x = 0.6¢) instead of Prime Visa (5%) is the biggest miss
  const am = rep.topMisses[0];
  assert.equal(am.merchantId, 'amazon');
  assert.equal(am.usedCard, 'amex-gold');
  assert.equal(am.bestCard, 'chase-prime-visa');
  assert.equal(am.missed, Math.round(1049.99 * (5 - 0.6)) / 100);
  // Uber charge + Uber Eats in different months on Amex Gold → Uber Cash likely used each month
  const uber = rep.creditsDetected.filter(c => c.benefitId === 'amex-gold-uber');
  assert.deepEqual(uber.map(c => [c.periodKey, c.amount]), [['2026-11', 10], ['2026-12', 10]]);
  const cat = rep.byCategory.find(c => c.category === 'groceries');
  assert.equal(cat.spend, 182.33);
  assert.ok(rep.transactions.every(t => 'bestCardId' in t));
  assert.equal(rep.period.from, '2026-11-03');
  assert.equal(rep.period.to, '2026-12-04');
  assert.ok(rep.annualizedMissed > rep.missed);
  // without a mapping, nothing is counted as earned/missed
  const none = analyze(rows, {}, s);
  assert.equal(none.unmapped.count, rows.length);
  assert.equal(none.earned, 0);
  assert.equal(none.missed, 0);
  // defaultCardId as a string
  assert.equal(analyze(rows, 'amex-gold', s).unmapped.count, 0);
});

test('analyzeCSV convenience and a card outside the wallet', () => {
  const s = makeState(['amex-gold']);
  const { parsed, report } = analyzeCSV(fx('chase.csv'), { defaultCardId: 'apple-card' }, s);
  assert.equal(parsed.rows.length, 5);
  assert.ok(report.earned > 0, 'earned computed for a card not in the wallet');
});
