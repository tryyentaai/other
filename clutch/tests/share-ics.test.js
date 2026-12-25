import { makeState } from './fixtures/setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { encodeWallet, decodeWallet, shareUrl, qrSvg, mergeShared } from '../engine/share.js';
import { buildICS, escapeText, foldLine } from '../engine/ics.js';
import { upcoming } from '../engine/benefits.js';
import { newCustomCard } from '../engine/catalog.js';

test('share: round-trip wallet, nicknames, choices, openedAt, overrides, settings, sender', () => {
  const s = makeState([
    { cardId: 'amex-gold', nickname: 'Mom’s Gold', openedAt: '2024-03' },
    { cardId: 'citi-custom-cash', choice: 'groceries' },
    { cardId: 'chase-freedom-flex', rotatingOverride: { '2027-Q1': ['gas'] } },
    { cardId: 'usbank-cash-plus', choice: ['utilities', 'streaming'] },
  ], { valuation: 'travel', prime: true, applePay: false, name: 'Ryan' });
  const enc = encodeWallet(s);
  assert.match(enc, /^1\.[A-Za-z0-9_-]+$/, 'versioned base64url');
  const d = decodeWallet(enc);
  assert.deepEqual(d.wallet, s.wallet);
  assert.deepEqual(d.settings, { valuation: 'travel', applePay: false, prime: true });
  assert.equal(d.meta.from, 'Ryan');
  assert.equal(d.meta.count, 4);
  assert.equal(encodeWallet(s, { from: 'Dad' }).length > 0 && decodeWallet(encodeWallet(s, { from: 'Dad' })).meta.from, 'Dad');
});

test('share: 8 cards with nicknames stays short (≤ 600 chars)', () => {
  const ids = ['amex-gold', 'chase-sapphire-preferred', 'chase-freedom-flex', 'citi-custom-cash', 'apple-card', 'citi-costco', 'chase-prime-visa', 'capital-one-savor'];
  const s = makeState(ids.map((cardId, i) => ({ cardId, nickname: `Card ${i + 1}` })), { name: 'Ryan' });
  const url = shareUrl(s, 'https://tryyentaai.github.io/other/clutch/');
  const enc = url.split('#w=')[1];
  assert.ok(enc.length <= 600, `encoded length ${enc.length}`);
  assert.ok(url.startsWith('https://tryyentaai.github.io/other/clutch/#w=1.'));
  assert.equal(decodeWallet(url).wallet.length, 8, 'decodes a full URL');
  assert.equal(decodeWallet('#w=' + enc).wallet.length, 8);
});

test('share: unknown card ids dropped, garbage and wrong versions rejected', () => {
  const s = makeState(['amex-gold', 'retired-card-xyz']);
  const d = decodeWallet(encodeWallet(s));
  assert.deepEqual(d.wallet.map(w => w.cardId), ['amex-gold']);
  assert.deepEqual(d.meta.dropped, ['retired-card-xyz']);
  assert.equal(decodeWallet('garbage'), null);
  assert.equal(decodeWallet(''), null);
  assert.equal(decodeWallet('9.' + encodeWallet(s).slice(2)), null);
  assert.equal(decodeWallet('1.!!!!'), null);
  const evil = '1.' + Buffer.from(JSON.stringify({ w: [['amex-gold', '<script>x</script>', 'DROP TABLE', '2024-13']] })).toString('base64url');
  const e = decodeWallet(evil);
  assert.equal(e.wallet[0].nickname.includes('<'), false);
  assert.equal(e.wallet[0].choice, undefined, 'invalid category dropped');
  assert.equal(e.wallet[0].openedAt, undefined, 'invalid month dropped');
});

test('share: custom cards travel with the link; usage optional; mergeShared', () => {
  const c = newCustomCard({ name: 'Credit Union', rates: { groceries: 3 } });
  const s = makeState(['amex-gold', c.id], {}, { custom: [c], usage: { 'amex-gold/amex-gold-uber': { '2026-12': { used: 10, at: '2026-12-01' } } } });
  let d = decodeWallet(encodeWallet(s));
  assert.equal(d.custom.length, 1);
  assert.equal(d.custom[0].name, 'Credit Union');
  assert.deepEqual(d.custom[0].earn, [{ cat: 'groceries', rate: 3 }, { cat: 'other', rate: 1 }]);
  assert.equal(d.usage, undefined);
  d = decodeWallet(encodeWallet(s, { includeUsage: true }));
  assert.ok(d.usage['amex-gold/amex-gold-uber']);
  const draft = makeState(['apple-card']);
  mergeShared(draft, d);
  assert.deepEqual(draft.wallet.map(w => w.cardId), ['amex-gold', c.id]);
  assert.equal(draft.onboarded, true);
});

test('qrSvg: null without the library, valid SVG with vendor/qrcode.js loaded', () => {
  assert.equal(qrSvg('x'), null);
  const code = readFileSync(new URL('../vendor/qrcode.js', import.meta.url), 'utf8');
  const ctx = {};
  vm.runInNewContext(code + '\nthis.qrcode = qrcode;', ctx);
  globalThis.qrcode = ctx.qrcode;
  try {
    const svg = qrSvg('https://tryyentaai.github.io/other/clutch/#w=1.abc', 200);
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 \d+ \d+" width="200" height="200"/);
    assert.match(svg, /<path fill="#0D0C0A" d="M\d/);
    assert.ok(svg.endsWith('</svg>'));
  } finally { delete globalThis.qrcode; }
});

const unfold = t => t.replace(/\r\n /g, '');

test('ICS: RFC 5545 structure, CRLF, all-day dates, VALARM, stable UIDs', () => {
  const s = makeState([{ cardId: 'amex-gold', openedAt: '2025-01' }]);
  const events = upcoming(s, '2026-12-20', 45);
  const now = new Date(Date.UTC(2026, 11, 25, 15, 4, 5));
  const ics = buildICS(events, { calName: 'Clutch reminders', now });
  assert.ok(ics.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'every newline is CRLF');
  const lines = ics.split('\r\n').slice(0, -1);
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-1), 'END:VCALENDAR');
  assert.ok(lines.includes('VERSION:2.0'));
  assert.ok(lines.some(l => l.startsWith('PRODID:')));
  for (const l of lines) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, `line too long: ${l}`);
  const count = re => (ics.match(re) || []).length;
  assert.equal(count(/BEGIN:VEVENT/g), events.length);
  assert.equal(count(/END:VEVENT/g), events.length);
  assert.equal(count(/BEGIN:VALARM/g), events.length);
  assert.equal(count(/TRIGGER:-PT15H/g), events.length);
  assert.equal(count(/DTSTAMP:20261225T150405Z/g), events.length);
  const u = unfold(ics);
  assert.match(u, /DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261229/);
  assert.match(buildICS([{ date: '2026-12-31', title: 'x' }], { now }), /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/, 'year rollover for DTEND');
  assert.match(buildICS([{ date: '2028-02-28', title: 'x' }], { now }), /DTEND;VALUE=DATE:20280229/, 'leap day');
  assert.match(u, /UID:clutch-expiry-amex-gold-2026-12-28@clutch\.app/);
  assert.equal(buildICS(events, { now }), ics, 'deterministic');
});

test('ICS: escaping and folding of long multi-byte lines', () => {
  assert.equal(escapeText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  const long = 'SUMMARY:' + 'Use it or lose it — $10 Uber Cash, café ☕ '.repeat(6);
  const folded = foldLine(long);
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
  assert.ok(folded.split('\r\n').slice(1).every(l => l.startsWith(' ')));
  assert.equal(unfold(folded), long, 'unfolds back to the original (no split characters)');
  const ics = buildICS([{ date: '2027-03-01', title: 'Fee, due; soon', detail: 'line1\nline2' }], { alarm: false, now: new Date(0) });
  assert.match(ics, /SUMMARY:Fee\\, due\\; soon/);
  assert.match(ics, /DESCRIPTION:line1\\nline2/);
  assert.ok(!ics.includes('VALARM'));
  assert.match(ics, /UID:clutch-[a-z0-9]+@clutch\.app/);
});
