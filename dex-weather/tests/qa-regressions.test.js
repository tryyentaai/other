// Regression tests for the independent QA pass (items 1–10 + card.hours).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefing, answer, QUESTIONS, _quips } from '../script.js';
import * as FX from './fixtures/index.js';
import { localEpoch, minutes } from './fixtures/make.js';

const beat = (fc, id, units = 'us') => briefing(fc, { units }).find((b) => b.id === id);
const clone = (fc) => structuredClone(fc);
const H = 3600e3;

test('QA1: already snowing with a dry next-hour feed → ongoing, never "likely around"', () => {
  const fc = clone(FX.snowDay);
  fc.nextHour = minutes(fc.now.epoch, 8, () => ({ mmHr: 0, chance: 0 }));
  const nh = beat(fc, 'nexthour');
  assert.ok(!/likely|starts/i.test(nh.lines[0]), nh.lines[0]);
  assert.match(nh.lines[0], /^Snow (through about|keeps going)/);
  assert.equal(nh.card.when, 'now');
  // current condition dry but current hour 85% and minute feed dry → still "now", not skipped
  const fc2 = clone(FX.clearCool);
  fc2.now.cond = 'cloudy';
  fc2.hourly[0] = { ...fc2.hourly[0], pop: 85, precipMm: 1, cond: 'rain' };
  fc2.hourly[1] = { ...fc2.hourly[1], pop: 85, precipMm: 1, cond: 'rain' };
  const nh2 = beat(fc2, 'nexthour');
  assert.ok(!/likely around|starts in/i.test(nh2.lines[0]), nh2.lines[0]);
  assert.match(nh2.card.headline, /^Rain through about/);
});

test('QA2: next-few-hours and tonight agree on stop time, even beyond 12 hours', () => {
  const nh = beat(FX.snowDay, 'nexthour'), tn = beat(FX.snowDay, 'tonight');
  assert.equal(nh.card.stopsAt, '8:00 PM');
  assert.match(nh.lines[0], /8 PM/);
  assert.match(tn.lines.join(' '), /tapers off around 8 PM/);
  // a 14-hour rain run starting now
  const fc = clone(FX.clearCool);
  fc.now.cond = 'rain';
  fc.hourly.forEach((h, i) => Object.assign(h, i < 14 ? { pop: 90, precipMm: 2, cond: 'rain' } : { pop: 5, precipMm: 0, cond: 'clear' }));
  fc.nextHour = null;
  const stop = fc.hourly[14].epoch;
  const n2 = beat(fc, 'nexthour'), t2 = beat(fc, 'tonight');
  const label = new Intl.DateTimeFormat('en-US', { timeZone: fc.place.tz, hour: 'numeric', minute: '2-digit' }).format(stop);
  assert.equal(n2.card.stopsAt, label);
  assert.ok(t2.card.stats.some((s) => s.label === 'Dry by'), 'tonight states when it dries out');
  assert.equal(t2.card.stats.find((s) => s.label === 'Dry by').value, label.replace(':00', ''));
});

test('QA3: umbrella verdict follows precip TYPE even when only the next-hour feed is wet', () => {
  const fc = clone(FX.clearCool);
  fc.now = { ...fc.now, cond: 'cloudy', tempC: -2, feelsC: -6 };
  fc.hourly.forEach((h) => Object.assign(h, { pop: 10, precipMm: 0, cond: 'cloudy', tempC: -2, feelsC: -6 }));
  fc.nextHour = minutes(fc.now.epoch, 8, () => ({ mmHr: 1, chance: 80 }));
  const a = answer(fc, 'umbrella');
  assert.equal(a.card.verdict, 'Hood');
  assert.ok(!/Take it/.test(a.lines.join(' ')));
});

test('QA4: best-time-outside reason — wet outranks cold', () => {
  const fc = clone(FX.clearCool);
  fc.hourly.forEach((h) => Object.assign(h, { pop: 70, precipMm: 1, cond: 'rain', feelsC: 6, tempC: 7 }));
  const a = answer(fc, 'outside');
  assert.ok(!a.lines.some((l) => /Dress warm/.test(l)), a.lines.join(' / '));
  assert.ok(a.lines.includes('Bring the umbrella.'), a.lines.join(' / '));
});

test('QA5: a cool, dry weekend is fine — dress for it; only real weather makes it bad', () => {
  const ok = answer(FX.metric, 'weekend', { units: 'metric' });        // London, highs ~8°C, dry
  assert.equal(ok.card.verdict, 'Both');
  assert.match(ok.lines[0], /dress for it/);
  assert.ok(!/indoor/i.test(ok.lines.join(' ')));
  const wet = clone(FX.clearCool);
  for (const i of [4, 5]) Object.assign(wet.daily[i], { pop: 85, precipMm: 12, cond: 'rain' });
  assert.equal(answer(wet, 'weekend').card.verdict, 'Neither');
  const frigid = clone(FX.clearCool);
  for (const i of [4, 5]) Object.assign(frigid.daily[i], { hiC: -8, feelsHiC: -15, pop: 0 });
  assert.equal(answer(frigid, 'weekend').card.verdict, 'Neither');
});

test('QA6: active Severe/Extreme alert → no quips anywhere, no sunglasses, serious/concerned', () => {
  const fc = clone(FX.severe);
  // make tomorrow & later sunny so sunglasses/quips would otherwise appear
  const outs = [...briefing(fc), ...QUESTIONS.map((q) => answer(fc, q.id))];
  for (const o of outs) {
    for (const l of o.lines) assert.ok(!_quips.has(l), `quip during severe alert: ${l}`);
    assert.ok(!/It's happening|Not the cute one|Dry, at least|looking for balls/.test(o.lines.join(' ')));
    assert.equal(o.outfit.sunglasses, false);
    assert.ok(['serious', 'concerned'].includes(o.mood), o.mood);
  }
  // sanity: the same sunny day without the alert does get a quip somewhere
  const calm = clone(FX.severe); calm.alerts = [];
  const calmOut = [...briefing(calm), ...QUESTIONS.map((q) => answer(calm, q.id))];
  assert.ok(calmOut.some((o) => o.lines.some((l) => _quips.has(l))));
});

test('QA7: night-aware icons; frozen precip says snow chance, not rain chance', () => {
  const tn = beat(FX.otherTz, 'tonight');
  for (const h of tn.card.hours) assert.ok(!['☀️', '🌤️', '⛅'].includes(h.icon), `sun icon at night: ${h.label} ${h.icon}`);
  assert.equal(tn.card.icon, '🌙');
  const nh = beat(FX.otherTz, 'nexthour');
  for (const h of nh.card.hours) assert.ok(!['☀️', '🌤️', '⛅'].includes(h.icon));
  for (const id of ['now', 'nexthour', 'today', 'tonight']) {
    const b = beat(FX.snowDay, id);
    assert.ok(!/rain chance/i.test(b.lines.join(' ') + JSON.stringify(b.card.stats || [])), `${id}: ${b.lines.join(' ')}`);
  }
  assert.ok(beat(FX.snowDay, 'today').card.stats.some((s) => /^Snow chance|^Peak snow chance/.test(s.label)));
  for (const q of ['umbrella', 'golf', 'kids', 'run']) assert.ok(!/rain chance/i.test(answer(FX.snowDay, q).lines.join(' ')), q);
});

test('QA8: golf card has no duplicate stat labels', () => {
  for (const fc of Object.values(FX.ALL)) {
    const labels = answer(fc, 'golf').card.stats.map((s) => s.label);
    assert.equal(new Set(labels).size, labels.length, labels.join(', '));
  }
});

test('QA9: nexthour card has headline + windowHours matching what Dex says', () => {
  const cases = [
    [FX.rainSoon, /^Rain starts in about 40 minutes$/],
    [FX.clearCool, /^Dry for the next 6 hours$/],
    [FX.snowDay, /^Snow through about 8 PM$/],
    [FX.metric, /^Rain likely around 1 PM$/],
  ];
  for (const [fc, re] of cases) {
    const nh = beat(fc, 'nexthour', fc === FX.metric ? 'metric' : 'us');
    assert.match(nh.card.headline, re);
    assert.ok(nh.lines[0].startsWith(nh.card.headline), `${nh.lines[0]} vs ${nh.card.headline}`);
    assert.equal(typeof nh.card.windowHours, 'number');
    assert.ok(nh.card.windowHours > 0);
  }
  assert.equal(beat(FX.clearCool, 'nexthour').card.windowHours, 6);
  assert.equal(beat(FX.snowDay, 'nexthour').card.windowHours, 12);
});

test('QA10: Apple-style alert (headline === event, no instruction) is not repeated or embellished', () => {
  const fc = clone(FX.clearCool);
  fc.alerts = [{ event: 'Winter Storm Warning', severity: 'Severe', urgency: 'Expected', headline: 'Winter Storm Warning', instruction: '', description: '', onset: null, ends: fc.now.epoch + 6 * H, sender: 'Apple Weather', url: null }];
  const a = briefing(fc)[0];
  assert.equal(a.id, 'alert');
  assert.deepEqual(a.lines.slice(1), ['Details are on the card.']);
  assert.equal(a.lines.join(' ').split('Winter Storm Warning').length - 1, 1);
  assert.equal(a.card.headline, null);
});

test('today/tonight cards expose the exact continuous hours they cover', () => {
  for (const [name, fc] of Object.entries(FX.ALL)) {
    for (const b of briefing(fc, { units: name === 'metric' ? 'metric' : 'us' }).filter((x) => ['today', 'tomorrow', 'tonight'].includes(x.id))) {
      const hs = b.card.hours;
      assert.ok(Array.isArray(hs) && hs.length > 0, `${name}/${b.id}`);
      for (let i = 0; i < hs.length; i++) {
        assert.equal(typeof hs[i].epoch, 'number');
        if (i) assert.equal(hs[i].epoch - hs[i - 1].epoch, H, `${name}/${b.id} not continuous`);
      }
    }
  }
  const tn = beat(FX.clearCool, 'tonight');
  assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(tn.card.hours[0].epoch), '18');
});
