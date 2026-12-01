import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefing, answer, greeting, foundLine, QUESTIONS, _internals } from '../script.js';
import * as FX from './fixtures/index.js';

const unitsFor = (name) => (name === 'metric' ? 'metric' : 'us');
const MOODS = ['chill', 'pleased', 'serious', 'smirk', 'concerned', 'sleepy'];
const POSES = ['sit', 'stand', 'point', 'shrug', 'lean'];
const FXS = ['none', 'rain', 'snow', 'sun', 'wind', 'storm', 'fog', 'night'];
const KINDS = ['now', 'nexthour', 'today', 'alert', 'tonight', 'week', 'outside', 'air'];
const OUTFIT = ['sunglasses', 'umbrella', 'beanie', 'scarf', 'fan', 'raincoat'];

function allOutputs() {
  const out = [];
  for (const [name, fc] of Object.entries(FX.ALL)) {
    const units = unitsFor(name);
    for (const b of briefing(fc, { units })) out.push({ name, kind: 'beat', id: b.id, obj: b });
    for (const q of QUESTIONS) out.push({ name, kind: 'answer', id: q.id, obj: answer(fc, q.id, { units }) });
    // also run every fixture in the other unit system, for robustness
    const other = units === 'us' ? 'metric' : 'us';
    for (const b of briefing(fc, { units: other })) out.push({ name: name + ':' + other, kind: 'beat', id: b.id, obj: b });
    for (const q of QUESTIONS) out.push({ name: name + ':' + other, kind: 'answer', id: q.id, obj: answer(fc, q.id, { units: other }) });
  }
  return out;
}
const OUT = allOutputs();

test('every fixture produces a sensible briefing (3–8 beats, well-formed)', () => {
  for (const [name, fc] of Object.entries(FX.ALL)) {
    const beats = briefing(fc, { units: unitsFor(name) });
    assert.ok(beats.length >= 3 && beats.length <= 8, `${name}: ${beats.length} beats`);
    const ids = beats.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length, `${name}: duplicate beat ids ${ids}`);
    for (const b of beats) {
      assert.ok(b.title && typeof b.title === 'string');
      assert.ok(Array.isArray(b.lines) && b.lines.length >= 1 && b.lines.length <= 3, `${name}/${b.id} lines`);
      for (const l of b.lines) assert.ok(typeof l === 'string' && l.length > 0 && l.length <= 160, `${name}/${b.id} line length: ${l}`);
      assert.ok(MOODS.includes(b.mood), `${name}/${b.id} mood ${b.mood}`);
      assert.ok(POSES.includes(b.pose), `${name}/${b.id} pose ${b.pose}`);
      assert.ok(FXS.includes(b.fx), `${name}/${b.id} fx ${b.fx}`);
      assert.ok(KINDS.includes(b.card.kind), `${name}/${b.id} kind ${b.card.kind}`);
      for (const k of OUTFIT) assert.equal(typeof b.outfit[k], 'boolean', `${name}/${b.id} outfit.${k}`);
    }
  }
});

test('typical fixtures land in the 4–7 beat range', () => {
  for (const name of ['clearCool', 'rainSoon', 'heavyRain', 'hotHumid', 'snowDay', 'windy', 'otherTz', 'metric']) {
    const n = briefing(FX[name], { units: unitsFor(name) }).length;
    assert.ok(n >= 4 && n <= 7, `${name}: ${n}`);
  }
});

test('no null / NaN / undefined / em-dash placeholders leak into spoken text', () => {
  for (const o of OUT) {
    const text = [o.obj.title || '', ...(o.obj.lines || [])].join(' | ');
    for (const bad of ['null', 'NaN', 'undefined', '—', '[object', 'Infinity']) assert.ok(!text.includes(bad), `${o.name}/${o.id}: "${bad}" in: ${text}`);
    assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(o.obj.card)), `${o.name}/${o.id}: bad value in card`);
  }
});

test('every number Dex says appears in that beat/answer card', () => {
  for (const o of OUT) {
    const card = JSON.stringify(o.obj.card);
    for (const line of o.obj.lines) {
      const nums = line.match(/\d+(?:\.\d+)?/g) || [];
      for (const n of nums) assert.ok(card.includes(n), `${o.name}/${o.id}: "${n}" from "${line}" not in card ${card}`);
    }
  }
});

test('lines are deterministic', () => {
  for (const [name, fc] of Object.entries(FX.ALL)) {
    assert.deepEqual(briefing(fc, { units: 'us' }), briefing(fc, { units: 'us' }), name);
    for (const q of QUESTIONS) assert.deepEqual(answer(fc, q.id), answer(fc, q.id), `${name}/${q.id}`);
  }
  assert.equal(foundLine(FX.clearCool.place), foundLine(FX.clearCool.place));
});

test('severe alert: alert beat first, serious, plain, window in local time, no jokes', () => {
  const beats = briefing(FX.severe);
  const a = beats[0];
  assert.equal(a.id, 'alert');
  assert.equal(a.mood, 'serious');
  assert.match(a.lines[0], /Severe Thunderstorm Warning/);
  assert.match(a.lines[0], /4:15 PM/);                       // ends, America/New_York
  assert.match(a.lines[1], /interior room/i);
  const jokes = [...Object.values(_internals.FLAVOR).flat(), ...Object.values(_internals.TONIGHT_FLAVOR).flat()];
  for (const l of a.lines) assert.ok(!jokes.includes(l), `flavor line in alert: ${l}`);
  assert.equal(a.outfit.sunglasses, false);
  assert.equal(a.card.kind, 'alert');
  assert.deepEqual(a.card.others, ['Flood Watch']);
  assert.ok(!beats.some((b) => b.id === 'outside'), 'no "best time outside" pitch during a severe warning');
});

test('moderate-only alerts come after "now", not first', () => {
  const fc = structuredClone(FX.clearCool);
  fc.alerts = [{ event: 'Wind Advisory', severity: 'Moderate', urgency: 'Expected', headline: 'Wind Advisory', instruction: 'Secure outdoor objects.', onset: null, ends: fc.now.epoch + 5 * 3600e3, sender: 'NWS', url: null, description: '' }];
  const ids = briefing(fc).map((b) => b.id);
  assert.equal(ids[0], 'now'); assert.equal(ids[1], 'alert');
  assert.equal(briefing(fc)[1].mood, 'concerned');
});

test('expired alerts are ignored', () => {
  const fc = structuredClone(FX.clearCool);
  fc.alerts = [{ event: 'Frost Advisory', severity: 'Minor', onset: null, ends: fc.now.epoch - 3600e3, headline: 'x', instruction: null }];
  assert.ok(!briefing(fc).some((b) => b.id === 'alert'));
});

test('rain arriving in ~40 minutes is called precisely', () => {
  const nh = briefing(FX.rainSoon).find((b) => b.id === 'nexthour');
  assert.match(nh.lines[0], /Rain starts in about 40 minutes/);
  assert.equal(nh.outfit.umbrella, true);
  assert.equal(nh.fx, 'rain');
  const now = briefing(FX.rainSoon).find((b) => b.id === 'now');
  assert.ok(!/no drama|harmless|Not a problem/.test(now.lines.join(' ')), 'now flavor must not contradict incoming rain');
  assert.equal(answer(FX.rainSoon, 'umbrella').card.verdict, 'Yes');
});

test('all-day heavy rain: raincoat, umbrella verdict, no outside pitch', () => {
  const beats = briefing(FX.heavyRain);
  const today = beats.find((b) => b.id === 'today');
  assert.match(today.lines.join(' '), /most of the day/);
  assert.match(today.lines.join(' '), /1\.65 in/);
  assert.equal(today.outfit.raincoat, true);
  assert.ok(!beats.some((b) => b.id === 'outside'));
  assert.match(beats.find((b) => b.id === "nexthour").lines[0], /keeps going|through about/);
  assert.equal(answer(FX.heavyRain, 'golf').card.verdict, 'No');
});

test('hot & humid: feels-like called out, fan, heat dress, air beat with UV and AQI', () => {
  const beats = briefing(FX.hotHumid);
  const now = beats.find((b) => b.id === 'now');
  assert.match(now.lines.join(' '), /Feels like 108° with the humidity/);
  assert.equal(now.outfit.fan, true);
  const air = beats.find((b) => b.id === 'air');
  assert.ok(air, 'air beat present');
  assert.match(air.lines.join(' '), /112/);
  assert.match(air.lines.join(' '), /UV peaks at 10/);
  assert.equal(answer(FX.hotHumid, 'jacket').card.verdict, 'No');
  assert.equal(answer(FX.hotHumid, 'golf').card.verdict, 'No');
  assert.match(answer(FX.hotHumid, 'run').lines.join(' '), /AQI is 112/);
});

test('snow day: snow totals, beanie+scarf, no umbrella, boots', () => {
  const beats = briefing(FX.snowDay);
  const today = beats.find((b) => b.id === 'today');
  assert.match(today.lines.join(' '), /7\.1 in/);
  assert.equal(today.outfit.beanie, true); assert.equal(today.outfit.scarf, true);
  for (const b of beats) assert.equal(b.outfit.umbrella, false, `${b.id} should not carry an umbrella in snow`);
  const um = answer(FX.snowDay, 'umbrella');
  assert.equal(um.card.verdict, 'Hood');
  assert.match(um.lines.join(' '), /Snow chance/);
  assert.equal(answer(FX.snowDay, 'jacket').card.verdict, 'Yes');
  assert.match(answer(FX.snowDay, 'run').lines.join(' '), /ice/i);
});

test('windy day: wind + gusts in now beat, gusts in today, golf says no', () => {
  const beats = briefing(FX.windy);
  const now = beats.find((b) => b.id === 'now');
  assert.match(now.lines.join(' '), /gusts to 45 mph/);
  assert.match(now.lines.join(' '), /with the wind/);
  assert.equal(now.fx, 'wind');
  assert.match(beats.find((b) => b.id === 'today').lines.join(' '), /Gusts up to 45 mph/);
  assert.equal(answer(FX.windy, 'golf').card.verdict, 'No');
});

test('other time zone: LA at 8 PM local (11 PM in New York) uses Pacific times', () => {
  const fc = FX.otherTz;
  const beats = briefing(fc);
  const ids = beats.map((b) => b.id);
  assert.ok(ids.indexOf('tonight') < ids.indexOf('tomorrow'), 'evening order: tonight then tomorrow');
  assert.ok(!ids.includes('today'));
  const out = answer(fc, 'outside');
  assert.match(out.lines[0], /1 PM to 4 PM tomorrow/);      // would read 4 PM–7 PM if Eastern leaked in
  const g = greeting(null, fc.now.epoch, 'America/New_York');
  assert.match(g, /^(Up late|Late one)/);
  assert.match(greeting(null, fc.now.epoch, 'America/Los_Angeles'), /^Evening/);
  assert.match(answer(fc, 'golf').lines[0], /Not today/);
});

test('nulls everywhere: no crash, no invented dryness', () => {
  const beats = briefing(FX.nulls);
  assert.ok(beats.length >= 3);
  assert.ok(!beats.some((b) => b.id === 'nexthour'), 'no rain data → no "dry for N hours" claim');
  assert.ok(!beats.some((b) => b.id === 'air'));
  for (const q of QUESTIONS) assert.doesNotThrow(() => answer(FX.nulls, q.id));
  assert.equal(answer(FX.nulls, 'umbrella').card.verdict, 'Unknown');
  for (const o of OUT.filter((x) => x.name.startsWith('nulls') && x.obj.card.verdict !== 'Unknown')) assert.ok(!/\bdry\b/i.test(o.obj.lines.join(' ')) || o.id === 'week', `${o.id}: claims dry with no data`);
});

test('metric units are respected end to end', () => {
  const beats = briefing(FX.metric, { units: 'metric' });
  const text = beats.map((b) => b.lines.join(' ')).join(' ');
  assert.match(text, /High 11°, low 6°/);
  assert.ok(!/mph|°F|\bin\b total/.test(text), text);
  assert.match(JSON.stringify(beats.find((b) => b.id === 'now').card), /km\/h/);
  const us = briefing(FX.metric, { units: 'us' }).map((b) => b.lines.join(' ')).join(' ');
  assert.match(us, /High 52°, low 43°/);
});

test('weekend logic: weekday picks Sat/Sun, Saturday handles itself', () => {
  const w = answer(FX.clearCool, 'weekend');
  assert.deepEqual(w.card.days.map((d) => d.label), ['Saturday', 'Sunday']);
  const s = answer(FX.saturday, 'weekend');
  assert.match(s.lines[0], /Saturday/);
  assert.equal(s.card.verdict, 'Saturday');
  assert.match(s.lines.join(' '), /an 80% rain chance/);
  const sun = structuredClone(FX.saturday);
  const shift = 24 * 3600e3;
  sun.now.epoch += shift; sun.fetchedAt += shift;
  for (const h of sun.hourly) h.epoch += shift;
  for (const d of sun.daily) { d.epoch += shift; d.sunrise += shift; d.sunset += shift; }
  assert.match(answer(sun, 'weekend').lines[0], /Sunday/);
});

test('jacket tiers', () => {
  const j = _internals.jacket;
  assert.equal(j(-5, 0).tier, 'heavy');
  assert.equal(j(3, 10).tier, 'coat');
  assert.equal(j(10, 15).tier, 'light');
  assert.equal(j(17, 22).tier, 'layer');
  assert.equal(j(22, 28).tier, 'none');
  assert.equal(j(28, 40).tier, 'heat');
});

test('golf finds a tee time on a decent day', () => {
  const g = answer(FX.saturday, 'golf');
  assert.equal(g.card.verdict, 'Yes');
  assert.match(g.lines[0], /Tee off around \d+ (AM|PM)/);
});

test('greeting and foundLine', () => {
  assert.match(greeting(null, Date.UTC(2026, 11, 1, 14), 'America/New_York'), /^Morning/);
  assert.match(greeting(FX.clearCool, Date.UTC(2026, 11, 1, 19), 'America/New_York'), /Waxhaw/);
  const f = foundLine({ name: 'Waxhaw', admin1: 'North Carolina', countryCode: 'US' });
  assert.match(f, /Waxhaw/);
  assert.match(foundLine({ name: 'London', admin1: 'England', country: 'United Kingdom', countryCode: 'GB' }), /London/);
  assert.ok(!/undefined|null/.test(foundLine({})));
  assert.ok(answer(null, 'umbrella').lines.length);
  assert.deepEqual(briefing(null), []);
});
