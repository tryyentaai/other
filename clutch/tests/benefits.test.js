import { makeState } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodBounds, periodKey, benefitStatus, walletBenefits, markUsed, setUsed, feeScoreboard, upcoming, benefitTotals, benefitMatches, usageKey } from '../engine/benefits.js';
import { getCard } from '../engine/catalog.js';
import { ymd } from '../engine/dates.js';

const B = (p, d, o) => { const b = periodBounds(p, d, o); return [ymd(b.start), ymd(b.end), b.key]; };
const gold = () => getCard('amex-gold');
const uber = () => gold().benefits.find(b => b.id === 'amex-gold-uber');

test('month boundaries: Dec 31 and Jan 1', () => {
  assert.deepEqual(B('month', '2026-12-31'), ['2026-12-01', '2026-12-31', '2026-12']);
  assert.deepEqual(B('month', '2027-01-01'), ['2027-01-01', '2027-01-31', '2027-01']);
  assert.deepEqual(B('month', new Date(2026, 11, 31, 23, 59, 59)), ['2026-12-01', '2026-12-31', '2026-12'], 'late-night local time stays in December');
  assert.deepEqual(B('month', new Date(2027, 0, 1, 0, 0, 1)), ['2027-01-01', '2027-01-31', '2027-01']);
});

test('leap years: February has 29 days in 2028, 28 in 2027; 2100 is not leap', () => {
  assert.deepEqual(B('month', '2028-02-10'), ['2028-02-01', '2028-02-29', '2028-02']);
  assert.deepEqual(B('month', '2027-02-10'), ['2027-02-01', '2027-02-28', '2027-02']);
  assert.equal(B('month', '2100-02-01')[1], '2100-02-28');
  assert.equal(B('month', '2000-02-01')[1], '2000-02-29');
});

test('quarter and half boundaries', () => {
  assert.deepEqual(B('quarter', '2026-03-31'), ['2026-01-01', '2026-03-31', '2026-Q1']);
  assert.deepEqual(B('quarter', '2026-04-01'), ['2026-04-01', '2026-06-30', '2026-Q2']);
  assert.deepEqual(B('quarter', '2026-12-31'), ['2026-10-01', '2026-12-31', '2026-Q4']);
  assert.deepEqual(B('half', '2026-06-30'), ['2026-01-01', '2026-06-30', '2026-H1']);
  assert.deepEqual(B('half', '2026-07-01'), ['2026-07-01', '2026-12-31', '2026-H2']);
  assert.deepEqual(B('year', '2026-12-31'), ['2026-01-01', '2026-12-31', '2026']);
  assert.equal(periodKey('year', '2027-01-01'), '2027');
  assert.deepEqual(B('bogus', '2026-05-05'), ['2026-01-01', '2026-12-31', '2026'], 'unknown period → calendar year');
});

test('cardyear runs from the openedAt anniversary month; calendar year when unknown', () => {
  assert.deepEqual(B('cardyear', '2026-06-30', '2023-07'), ['2025-07-01', '2026-06-30', 'CY-2025-07']);
  assert.deepEqual(B('cardyear', '2026-07-01', '2023-07'), ['2026-07-01', '2027-06-30', 'CY-2026-07']);
  assert.deepEqual(B('cardyear', '2026-01-01', '2020-01'), ['2026-01-01', '2026-12-31', 'CY-2026-01']);
  assert.deepEqual(B('cardyear', '2026-12-31', '2020-01'), ['2026-01-01', '2026-12-31', 'CY-2026-01']);
  assert.deepEqual(B('cardyear', '2028-02-29', '2024-02'), ['2028-02-01', '2029-01-31', 'CY-2028-02'], 'leap day inside a Feb card year');
  assert.deepEqual(B('cardyear', '2027-03-01', '2024-03'), ['2027-03-01', '2028-02-29', 'CY-2027-03'], 'ends on a leap day');
  assert.deepEqual(B('cardyear', '2026-05-05'), ['2026-01-01', '2026-12-31', 'CY-2026-01']);
  assert.deepEqual(B('cardyear', '2026-05-05', 'garbage'), ['2026-01-01', '2026-12-31', 'CY-2026-01']);
});

test('every4y / every5y windows from openedAt, fixed windows when unknown', () => {
  assert.deepEqual(B('every4y', '2026-02-28', '2022-03'), ['2022-03-01', '2026-02-28', 'P4-2022-03']);
  assert.deepEqual(B('every4y', '2026-03-01', '2022-03'), ['2026-03-01', '2030-02-28', 'P4-2026-03']);
  assert.deepEqual(B('every5y', '2026-06-01', '2025-01'), ['2025-01-01', '2029-12-31', 'P5-2025-01']);
  assert.deepEqual(B('every4y', '2026-06-01'), ['2024-01-01', '2027-12-31', 'P4-2024-01']);
  assert.equal(periodKey('every4y', '2027-12-31'), periodKey('every4y', '2024-01-01'), 'available once per window');
});

test('benefitStatus urgency: urgent ≤ 5 days, soon ≤ 14, ok, done', () => {
  const s = makeState(['amex-gold']);
  const item = s.wallet[0];
  let st = benefitStatus(uber(), item, s, '2026-12-27');
  assert.equal(st.daysLeft, 4);
  assert.equal(st.urgency, 'urgent');
  assert.equal(st.remaining, 10);
  assert.equal(st.card.id, 'amex-gold');
  assert.equal(benefitStatus(uber(), item, s, '2026-12-31').daysLeft, 0);
  assert.equal(benefitStatus(uber(), item, s, '2026-12-26').urgency, 'urgent');
  assert.equal(benefitStatus(uber(), item, s, '2026-12-25').urgency, 'soon');
  assert.equal(benefitStatus(uber(), item, s, '2026-12-17').urgency, 'soon');
  assert.equal(benefitStatus(uber(), item, s, '2026-12-16').urgency, 'ok');
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2026-12-27');
  st = benefitStatus(uber(), item, s, '2026-12-28');
  assert.equal(st.urgency, 'done');
  assert.equal(st.remaining, 0);
  assert.equal(st.used, 10);
});

test('markUsed: partial, full, clamped, non-mutating; setUsed undoes', () => {
  const s = makeState(['amex-gold']);
  const before = JSON.stringify(s);
  const u1 = markUsed(s, 'amex-gold-uber', 'amex-gold', 4, '2026-12-05');
  assert.equal(JSON.stringify(s), before, 'input not mutated');
  assert.deepEqual(u1[usageKey('amex-gold', 'amex-gold-uber')]['2026-12'], { used: 4, at: '2026-12-05' });
  const s2 = { ...s, usage: u1 };
  assert.equal(benefitStatus(uber(), s.wallet[0], s2, '2026-12-06').remaining, 6);
  const u2 = markUsed(s2, 'amex-gold-uber', 'amex-gold', 50, '2026-12-07');
  assert.equal(u2['amex-gold/amex-gold-uber']['2026-12'].used, 10, 'clamped to the credit amount');
  const u3 = setUsed({ ...s, usage: u2 }, 'amex-gold-uber', 'amex-gold', 0, '2026-12-08');
  assert.equal(u3['amex-gold/amex-gold-uber'], undefined, 'undo removes the entry');
  assert.deepEqual(markUsed(s, 'nope', 'amex-gold', null, '2026-12-01'), {}, 'unknown benefit → unchanged');
  // legacy numeric usage entries are read too
  const legacy = { ...s, usage: { 'amex-gold/amex-gold-uber': { '2026-12': 3 } } };
  assert.equal(benefitStatus(uber(), s.wallet[0], legacy, '2026-12-09').remaining, 7);
});

test('walletBenefits sorts urgent first, then by $ remaining', () => {
  const s = makeState(['amex-gold', 'chase-sapphire-preferred']);
  const list = walletBenefits(s, '2026-12-28');
  assert.equal(list.length, 4);
  assert.equal(list[0].urgency, 'urgent');
  assert.deepEqual(list.slice(0, 2).map(x => x.benefit.id).sort(), ['amex-gold-resy', 'csp-hotel'], 'the two $50 credits ending Dec 31 first');
  assert.equal(list[2].remaining, 10);
  assert.ok(list.every(x => x.urgency === 'urgent'), 'everything ends Dec 31');
  s.usage = markUsed(s, 'amex-gold-resy', 'amex-gold', null, '2026-12-28');
  assert.equal(walletBenefits(s, '2026-12-28').at(-1).benefit.id, 'amex-gold-resy', 'used-up credits sink to the bottom');
  s.usage = {};
  const t = benefitTotals(s, '2026-12-28');
  assert.equal(t.leftThisMonth, 120);
  assert.equal(t.expiringSoon, 120);
  assert.equal(t.count, 4);
});

test('benefitMatches: merchant list or parent-aware category', () => {
  assert.equal(benefitMatches({ merchants: ['uber'] }, 'uber', 'rideshare'), true);
  assert.equal(benefitMatches({ merchants: [], cat: 'dining' }, 'starbucks', 'dining'), true);
  assert.equal(benefitMatches({ merchants: [], cat: 'travel' }, null, 'flights'), true);
  assert.equal(benefitMatches({ merchants: [], cat: 'flights' }, null, 'hotels'), false);
  assert.equal(benefitMatches({ merchants: [] }, 'uber', 'other'), false);
});

test('feeScoreboard: captured vs fee per card, totals, by calendar year', () => {
  const s = makeState([{ cardId: 'amex-gold', openedAt: '2024-03' }, 'chase-sapphire-preferred']);
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2026-11-10');
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2026-12-03');
  s.usage = markUsed(s, 'amex-gold-dining', 'amex-gold', 7.5, '2026-12-03');
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2027-01-03');
  const sb = feeScoreboard(s, 2026);
  const g = sb.find(r => r.card.id === 'amex-gold');
  assert.equal(g.fee, 325);
  assert.equal(g.captured, 27.5);
  assert.equal(g.net, -297.5);
  assert.equal(g.potential, 10 * 12 + 10 * 12 + 50 * 2);
  assert.ok(Math.abs(g.pct - 27.5 / 325) < 1e-9);
  assert.equal(sb.totals.fee, 420);
  assert.equal(sb.totals.captured, 27.5);
  assert.equal(sb.totals.year, 2026);
  assert.equal(feeScoreboard(s, 2027).totals.captured, 10);
  assert.equal(feeScoreboard(makeState([]), 2026).totals.pct, null);
});

test('upcoming: expiry reminders 3 days before end, resets, annual fee, bonus deadlines', () => {
  const s = makeState([{ cardId: 'amex-gold', openedAt: '2025-01', bonus: { spend: 6000, spent: 1500, by: '2027-01-20', reward: '60,000 points' } }]);
  const ev = upcoming(s, '2026-12-20', 45);
  const on = (d, k) => ev.filter(e => e.date === d && e.kind === k);
  const exp = on('2026-12-28', 'expiry');
  assert.equal(exp.length, 1);
  assert.equal(exp[0].amount, 70, 'Uber $10 + Dining $10 + Resy $50 all end Dec 31');
  assert.match(exp[0].title, /Use it or lose it: \$70 in Amex Gold credits/);
  assert.match(exp[0].detail, /end Dec 31/);
  assert.equal(on('2027-01-01', 'reset').length, 1);
  assert.equal(on('2027-01-01', 'fee').length, 1);
  assert.match(on('2027-01-01', 'fee')[0].title, /\$325/);
  assert.equal(on('2027-01-20', 'bonus').length, 1);
  assert.match(on('2027-01-20', 'bonus')[0].detail, /Spend \$4,500 more by Jan 20 to earn 60,000 points/);
  assert.equal(on('2027-01-06', 'bonus').length, 1, '2-week warning');
  assert.equal(on('2027-01-28', 'expiry').length, 1, 'next month reminder');
  assert.ok(ev.every((e, i) => i === 0 || ev[i - 1].date <= e.date), 'sorted');
  assert.ok(ev.every(e => e.id.startsWith('clutch-')));
  assert.equal(new Set(ev.map(e => e.id)).size, ev.length, 'unique stable ids');
  // a used-up credit gets no expiry reminder for the current period
  s.usage = markUsed(s, 'amex-gold-uber', 'amex-gold', null, '2026-12-01');
  s.usage = markUsed(s, 'amex-gold-dining', 'amex-gold', null, '2026-12-01');
  s.usage = markUsed(s, 'amex-gold-resy', 'amex-gold', null, '2026-12-01');
  assert.equal(upcoming(s, '2026-12-20', 10).filter(e => e.kind === 'expiry').length, 0);
});

test('upcoming: inside the last 3 days the reminder lands on today', () => {
  const s = makeState(['amex-gold']);
  const ev = upcoming(s, '2026-12-30', 1);
  assert.ok(ev.some(e => e.kind === 'expiry' && e.date === '2026-12-30'));
});
