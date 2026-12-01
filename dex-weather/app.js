import { searchPlaces, reverseGeocode, boundary, getForecast, placeLabel } from './providers.js';
import { mountMap } from './map.js';
import { mountFX } from './fx.js';
import { mountDex } from './dex.js';
import { briefing, answer, greeting, foundLine, QUESTIONS } from './script.js';
import * as F from './fmt.js';
import { cond } from './conditions.js';

const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- persistent state ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('dex.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dex.' + k, JSON.stringify(v)); } catch {} },
};
const defaultUnits = (navigator.language || 'en-US').match(/-(US|LR|MM)$/) ? 'us' : (navigator.language || '').startsWith('en-US') ? 'us' : 'metric';
const settings = Object.assign({ units: defaultUnits, voiceOn: true, voiceName: '', wkUrl: '' }, store.get('settings', {}));
if (store.get('settingsV', 1) < 2) { settings.voiceOn = true; store.set('settingsV', 2); store.set('settings', settings); } // voice is on by default now
const saveSettings = () => store.set('settings', settings);

// ---------- mount ----------
const dex = mountDex($('#dex'));
dex.el.style.left = innerWidth < 600 ? '21%' : '22%';
const mapCtl = mountMap($('#map'));
const fx = mountFX($('#fx'), { reduced });

let fc = null, place = null, beats = [], beatIdx = 0, runToken = 0, autoTimer = 0;

// ---------- speech bubble + voice ----------
let sayToken = 0, typingDone = null;
function bestVoice() {
  const vs = speechSynthesis.getVoices().filter(v => /^en(-|_)/i.test(v.lang));
  if (settings.voiceName) { const v = vs.find(v => v.name === settings.voiceName); if (v) return v; }
  const score = (v) => (/premium/i.test(v.name) ? 40 : 0) + (/enhanced|neural|natural/i.test(v.name) ? 30 : 0) +
    (/Evan|Nathan|Aaron|Tom|Reed|Daniel|Alex|Guy|Christopher|Eric|Andrew|Brian/i.test(v.name) ? 12 : 0) +
    (/en-US/i.test(v.lang) ? 6 : 0) + (v.localService ? 2 : 0) - (/Compact|Novelty|Bad News|Bells|Boing|Bubbles|Cellos|Whisper|Zarvox|Trinoids|Albert|Jester|Organ|Superstar|Wobble|Bahh|Junior|Ralph|Fred/i.test(v.name) ? 100 : 0);
  return vs.sort((a, b) => score(b) - score(a))[0] || null;
}
function speak(text, token) {
  return new Promise(res => {
    if (!settings.voiceOn || !('speechSynthesis' in window)) return res();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/°F?/g, ' degrees').replace(/(\d+) mph/g, '$1 miles an hour'));
    const v = bestVoice(); if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = 0.98; u.pitch = 0.92;
    u.onend = u.onerror = () => res();
    if (token !== sayToken) return res();
    speechSynthesis.speak(u);
    setTimeout(res, 25000);
  });
}
async function say(lines, { type = true } = {}) {
  const text = (Array.isArray(lines) ? lines : [lines]).filter(Boolean).join(' ');
  const my = ++sayToken;
  const el = $('#bubbleText');
  $('#srSay').textContent = text;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  dex.setTalking(true);
  const spoken = speak(text, my);
  if (!type || reduced) { el.textContent = text; }
  else {
    let i = 0, skip = false;
    typingDone = () => { skip = true; };
    while (i < text.length && !skip && my === sayToken) {
      i = Math.min(text.length, i + (text[i] === ' ' ? 2 : 1));
      el.innerHTML = esc(text.slice(0, i)) + '<span class="caret"></span>';
      await wait(text[i - 1] === '.' ? 160 : 26);
    }
    if (my !== sayToken) return;
    el.textContent = text;
  }
  if (!settings.voiceOn) { await wait(Math.min(900, 120 + text.length * 4)); }
  await spoken;
  if (my === sayToken) dex.setTalking(false);
}
$('#bubble').addEventListener('click', () => { if (typingDone) typingDone(); });

// ---------- sky + fx ----------
function skyFor(f) {
  const n = f.now, c = cond(n.cond), d0 = f.daily[0];
  if (!n.isDay) return 'night';
  if (c.storm) return 'storm';
  if (c.frozen) return 'snow';
  if (c.wet) return 'rain';
  if (['fog', 'haze', 'smoke'].includes(n.cond)) return 'fog';
  if (d0 && d0.sunset && d0.sunset - n.epoch < 45 * 60000 && d0.sunset > n.epoch) return 'dusk';
  if (['mostly-cloudy', 'cloudy'].includes(n.cond)) return 'day-cloudy';
  return 'day-clear';
}
const fxForSky = { night: 'night', storm: 'storm', snow: 'snow', rain: 'rain', fog: 'fog', 'day-clear': 'sun', dusk: 'none', 'day-cloudy': 'none' };

// ---------- search ----------
const q = $('#q'), sugg = $('#sugg');
let sTimer = 0, sResults = [], sSel = -1, sSeq = 0;
q.addEventListener('input', () => {
  clearTimeout(sTimer); sSeq++; sResults = []; sSel = -1;
  const v = q.value.trim();
  if (v.length < 2) { closeSugg(); return; }
  sTimer = setTimeout(async () => {
    const my = ++sSeq;
    sugg.hidden = false; sugg.innerHTML = '<li class="muted"><span class="loading-dots">Dex is flipping through the atlas</span></li>';
    const res = await searchPlaces(v);
    if (my !== sSeq) return;
    sResults = res; sSel = res.length ? 0 : -1;
    renderSugg();
  }, 260);
});
q.addEventListener('keydown', (e) => {
  if (sugg.hidden) return;
  if (e.key === 'ArrowDown') { sSel = Math.min(sResults.length - 1, sSel + 1); renderSugg(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { sSel = Math.max(0, sSel - 1); renderSugg(); e.preventDefault(); }
  if (e.key === 'Escape') closeSugg();
});
$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearTimeout(sTimer);
  if (sResults[sSel]) return choose(sResults[sSel]);
  const my = ++sSeq;
  const res = await searchPlaces(q.value);
  if (my !== sSeq) return;
  if (res[0]) choose(res[0]);
  else { say(`Couldn't find "${q.value.trim()}" on any map I own. Try a city name or ZIP.`); dex.setMood('concerned'); }
});
function renderSugg() {
  if (!sResults.length) { sugg.innerHTML = '<li class="muted">Nothing by that name. Try a city or ZIP.</li>'; return; }
  sugg.innerHTML = sResults.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === sSel}">${esc(p.name)} <small>${esc([p.admin1, p.countryCode !== 'US' ? p.country : ''].filter(Boolean).join(', '))}</small></li>`).join('');
}
sugg.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(sResults[+li.dataset.i]); } });
function closeSugg() { sugg.hidden = true; sugg.innerHTML = ''; sResults = []; sSel = -1; }
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search')) closeSugg(); });
function choose(p) { clearTimeout(sTimer); sSeq++; closeSugg(); q.value = ''; q.blur(); go(p); }

// ---------- location ----------
async function useLocation() {
  if (!navigator.geolocation) return say("This browser won't tell me where you are. Type a city and I'll find it.");
  dex.setMood('chill');
  say('Checking where you are.', { type: false });
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const p = await reverseGeocode(+pos.coords.latitude.toFixed(4), +pos.coords.longitude.toFixed(4));
    p.isHere = true;
    go(p);
  }, () => { dex.setMood('concerned'); say("Location's switched off for this page. No problem, just type a city."); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
}
$('#locBtn').addEventListener('click', useLocation);
$('#startLoc').addEventListener('click', useLocation);

function renderRecents() {
  const rs = store.get('recents', []);
  $('#recents').innerHTML = rs.map((p, i) => `<button class="chip" data-r="${i}">${esc(placeLabel(p))}</button>`).join('');
}
$('#recents').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) go(store.get('recents', [])[+b.dataset.r]); });
function remember(p) {
  const rs = store.get('recents', []).filter(r => !(Math.abs(r.lat - p.lat) < 0.01 && Math.abs(r.lon - p.lon) < 0.01));
  rs.unshift({ name: p.name, admin1: p.admin1, country: p.country, countryCode: p.countryCode, lat: p.lat, lon: p.lon, tz: p.tz || '', osm: p.osm });
  store.set('recents', rs.slice(0, 6)); store.set('last', rs[0]);
}

// ---------- forecast fetch with a short cache ----------
async function loadForecast(p, { force = false } = {}) {
  const key = `fc:${(+p.lat).toFixed(2)},${(+p.lon).toFixed(2)}:${settings.wkUrl ? 'wk' : 'om'}`;
  const hit = store.get(key, null);
  if (!force && hit && Date.now() - hit.fetchedAt < 10 * 60000) return hit;
  const f = await getForecast(p, { weatherkitUrl: settings.wkUrl });
  try { store.set(key, f); } catch {}
  return f;
}

// ---------- the main journey ----------
async function go(p) {
  const my = ++runToken;
  clearTimeout(autoTimer);
  place = p; remember(p);
  $('#start').hidden = true; $('#beat').hidden = true;
  $('#posterTitle').textContent = placeLabel(p);
  const fcP = loadForecast(p).catch(e => ({ error: e }));
  const geoP = boundary(p);

  dex.setOutfit({}); dex.setMood('chill'); dex.setPose('stand');
  say(p.isHere ? 'Let me find you.' : `${p.name}. One sec.`, { type: false });
  if (!reduced) await dex.rollTo(innerWidth < 600 ? 24 : 26);
  const geom = await Promise.race([geoP, wait(2600).then(() => null)]);
  if (my !== runToken) return;
  try { await mapCtl.find(p, geom, { reduced }); } catch (e) { console.warn('map', e); }
  if (my !== runToken) return;
  dex.setPose('point'); pointAtStar();
  dex.react('nod');
  const f = await fcP;
  if (my !== runToken) return;
  await say(foundLine(p));
  if (my !== runToken) return;
  if (f.error) {
    fc = null; beats = [];
    ['askBlock', 'hourlyBlock', 'dailyBlock', 'detailsBlock', 'alertsBlock'].forEach(id => { $('#' + id).hidden = true; });
    $('#source').innerHTML = '';
    fx.set('none');
    dex.setPose('shrug'); dex.setMood('concerned');
    $('#start').hidden = false;
    $('#recents').innerHTML = '<button class="chip big" id="retry">Try again</button>';
    $('#retry').onclick = () => go(p);
    return say("Found it, but the weather service isn't answering. Probably not your fault. Give it another shot.");
  }
  fc = f; place = { ...p, tz: f.place.tz };
  $('#stage').dataset.sky = skyFor(fc);
  renderAll();
  beats = briefing(fc, { units: settings.units });
  beatIdx = 0;
  showBeat(0);
}

function pointAtStar() {
  const t = mapCtl.targetPoint();
  if (t) dex.pointAt(t.x, t.y);
}

// ---------- briefing beats ----------
function showBeat(i) {
  clearTimeout(autoTimer); lastAnswer = null;
  if (!beats.length) return;
  beatIdx = Math.max(0, Math.min(beats.length - 1, i));
  const b = beats[beatIdx];
  $('#beat').hidden = false;
  $('#beatTitle').textContent = b.title;
  $('#dots').innerHTML = beats.map((x, j) => `<button role="tab" aria-selected="${j === beatIdx}" aria-label="${esc(x.title)}" data-j="${j}"></button>`).join('');
  $('#prevBtn').disabled = beatIdx === 0;
  $('#nextBtn').textContent = beatIdx === beats.length - 1 ? 'Full forecast' : 'Next';
  $('#beatCard').innerHTML = renderCard(b.card, b);
  applyDex(b);
  fx.set(b.fx && b.fx !== 'none' ? b.fx : fxForSky[$('#stage').dataset.sky]);
  const my = sayToken + 1;
  say(b.lines).then(() => {
    if (settings.voiceOn && my === sayToken && beatIdx < beats.length - 1) autoTimer = setTimeout(() => showBeat(beatIdx + 1), 900);
  });
}
function applyDex(b) {
  dex.setOutfit(b.outfit || {});
  dex.setMood(b.mood || 'chill');
  dex.setPose(b.pose || 'stand');
  if ((b.pose || '') === 'point') requestAnimationFrame(pointAtStar);
}
$('#nextBtn').addEventListener('click', () => {
  if (beatIdx >= beats.length) return showBeat(0);          // after an Ask-Dex answer: replay
  if (beatIdx === beats.length - 1) return finishBriefing();
  showBeat(beatIdx + 1);
});
$('#prevBtn').addEventListener('click', () => showBeat(beatIdx - 1));
$('#skipBtn').addEventListener('click', finishBriefing);
$('#dots').addEventListener('click', (e) => { const d = e.target.closest('[data-j]'); if (d) showBeat(+d.dataset.j); });
function finishBriefing() {
  clearTimeout(autoTimer);
  dex.setPose('sit'); dex.setMood('smirk');
  say(QUESTIONS.length ? "That's the forecast. Anything specific, just ask." : "That's the forecast.");
  $('#askBlock').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

// Ask Dex
function renderAsk() {
  $('#askChips').innerHTML = QUESTIONS.map(x => `<button class="chip" data-q="${x.id}">${esc(x.label)}</button>`).join('');
}
$('#askChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]'); if (!b || !fc) return;
  clearTimeout(autoTimer);
  showAnswer(b.dataset.q);
});
let lastAnswer = null;
function showAnswer(id, { quiet = false } = {}) {
  lastAnswer = id;
  const a = answer(fc, id, { units: settings.units });
  const b = { dataset: { q: id } };
  const label = QUESTIONS.find(x => x.id === b.dataset.q)?.label || '';
  $('#beat').hidden = false;
  $('#beatTitle').textContent = `You asked: ${label}`;
  $('#dots').innerHTML = '';
  $('#prevBtn').disabled = false;
  $('#nextBtn').textContent = 'Replay briefing';
  beatIdx = beats.length; // next → restart
  $('#beatCard').innerHTML = a.card ? renderCard(a.card, a) : '';
  applyDex(a);
  if (!quiet) { say(a.lines); $('#brief').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); }
  else $('#bubbleText').textContent = a.lines.join(' ');
}

// ---------- card renderers (numbers come straight from fc / card) ----------
const U = () => settings.units;
const tz = () => fc.place.tz;
function iconFor(k, isDay = true) {
  if (!isDay && (k === 'clear' || k === 'mostly-clear')) return '🌙';
  if (!isDay && k === 'partly-cloudy') return '☁️';
  return cond(k).icon;
}
function facts(list) {
  return `<div class="facts">${list.filter(Boolean).filter(x => x[1] != null && x[1] !== '—').map(([label, val, hl]) => `<div class="fact${hl ? ' hl' : ''}"><b>${esc(val)}</b><span>${esc(label)}</span></div>`).join('')}</div>`;
}
function renderCard(card, beat) {
  if (!card) return '';
  const u = U();
  let viz = '';
  switch (card.kind) {
    case 'alert':
      return `<div class="alert-card"><h4>${esc(card.icon || '⚠️')} ${esc(card.title)}</h4><div class="when">${esc(card.window || '')}${card.sender ? ' · ' + esc(card.sender) : ''}</div>` +
        `${card.instruction ? `<p><b>What to do:</b> ${esc(card.instruction.slice(0, 700))}</p>` : ''}${card.description ? `<details><summary>Full text</summary><p>${esc(card.description)}</p></details>` : ''}` +
        `${card.others?.length ? `<p class="muted">Also active: ${card.others.map(esc).join(', ')}</p>` : ''}${card.url ? `<p><a href="${esc(card.url)}" target="_blank" rel="noopener">Source</a></p>` : ''}</div>`;
    case 'nexthour': viz = (card.headline ? `<p class="headline">${esc(card.headline)}</p>` : '') + rainViz(card.windowHours); break;
    case 'today': case 'tonight': {
      const night = card.kind === 'tonight';
      const want = new Set((card.hours || []).map(h => h.epoch).filter(Boolean));
      let hrs = want.size > 1 ? fc.hourly.filter(h => want.has(h.epoch)) : [];
      if (hrs.length < 2) {
        if (night) { const s = fc.hourly.findIndex(h => !h.isDay); hrs = s < 0 ? [] : fc.hourly.slice(s, s + 13); const e = hrs.findIndex((h, i) => i > 0 && h.isDay); if (e > 0) hrs = hrs.slice(0, e + 1); }
        else hrs = beat?.id === 'tomorrow' ? fc.hourly.filter(h => F.localDayKey(h.epoch, tz()) === F.localDayKey(fc.daily[1]?.epoch ?? 0, tz())) : fc.hourly.slice(0, 16);
      }
      viz = spark(hrs.length > 1 ? hrs : fc.hourly.slice(0, 16)); break;
    }
  }
  const head = card.big ? `<div class="big-now"><div class="t">${esc(card.big)}</div><div><div class="c">${esc(card.icon || '')} ${esc(card.sub || '')}</div></div></div>` : '';
  const verdict = card.verdict ? `<div class="verdict">${esc(card.icon || '')} <b>${esc(card.verdict)}</b></div>` : '';
  const stats = card.stats?.length ? facts(card.stats.map(s => [s.label, s.value])) : '';
  const days = card.days?.length ? `<div class="days">${card.days.map(d => `<div class="week-row${d.highlight ? ' hl' : ''}"><b>${esc(d.label)}</b><span>${esc(d.icon || '')}</span><span class="muted">${d.snow ? '❄️ ' + esc(d.snow) : d.pop && parseInt(d.pop) >= 20 ? '💧' + esc(d.pop) : ''}</span><span>${esc(d.hi)}/<span class="muted">${esc(d.lo)}</span></span></div>`).join('')}</div>` : '';
  const hours = card.hours?.length && !viz ? `<div class="mini-hours">${card.hours.map(h => `<div><small>${esc(h.label)}</small><span>${esc(h.icon || '')}</span><b>${esc(h.temp)}</b><small class="p">${esc(h.pop || '')}</small></div>`).join('')}</div>` : '';
  const note = card.note ? `<p class="note">${esc(card.note)}</p>` : '';
  return verdict + head + viz + hours + days + stats + note;
}
function rainViz(windowHours) {
  const u = U(), mins = fc.nextHour?.minutes || [], hrs = fc.hourly.slice(0, Math.max(3, Math.min(24, windowHours || 12)));
  let html = '';
  if (mins.length && mins.some(m => m.mmHr > 0)) {
    const max = Math.max(1, ...mins.map(m => m.mmHr));
    html += `<div class="chart-label">Rain intensity, 15-minute steps</div><div class="bars">${mins.map(m => `<i class="${m.mmHr > 0 ? '' : 'dry'}" style="height:${Math.max(3, (m.mmHr / max) * 100)}%" title="${F.time(m.epoch, tz())}"></i>`).join('')}</div><div class="axis"><span>Now</span><span>${F.time(mins[mins.length - 1].epoch + 900000, tz())}</span></div>`;
  }
  const maxPop = Math.max(0, ...hrs.map(h => h.pop || 0));
  if (maxPop < 20 && !html) return `<div class="dry-note"><b>🌂</b><div>No rain or snow through ${F.hour(hrs[hrs.length - 1].epoch + 3600000, tz())}.<br><span class="muted">Highest hourly chance: ${F.pct(maxPop)}</span></div></div>`;
  html += `<div class="chart-label">Chance of rain or snow by hour</div><div class="bars">${hrs.map(h => `<i class="${h.pop >= 30 ? '' : 'dry'}" style="height:${Math.max(3, h.pop || 0)}%" title="${F.hour(h.epoch, tz())}: ${F.pct(h.pop)}"></i>`).join('')}</div><div class="axis">${[0, Math.round(hrs.length / 3), Math.round((2 * hrs.length) / 3), hrs.length - 1].map(k => hrs[k] ? `<span>${k === 0 ? 'Now' : F.hour(hrs[k].epoch, tz())}</span>` : '').join('')}</div>`;
  return html;
}
function spark(hrs) {
  if (hrs.length < 2) return '';
  const u = U(), W = 320, Hh = 70, temps = hrs.map(h => F.tempNum(h.tempC, u));
  const lo = Math.min(...temps), hi = Math.max(...temps), span = Math.max(1, hi - lo);
  const x = (i) => 12 + (i / (hrs.length - 1)) * (W - 24), y = (t) => 18 + (1 - (t - lo) / span) * (Hh - 36);
  const pts = temps.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ');
  const lbl = [0, Math.floor(hrs.length / 2), hrs.length - 1].map(i => `<text x="${x(i)}" y="${y(temps[i]) - 6}" text-anchor="middle" font-size="11" fill="#1d2433">${temps[i]}°</text><text x="${x(i)}" y="${Hh - 2}" text-anchor="middle" font-size="10" fill="#5f6675">${F.hour(hrs[i].epoch, tz())}</text>`).join('');
  const rain = hrs.map((h, i) => h.pop >= 30 ? `<rect x="${x(i) - 5}" y="${Hh - 14 - h.pop / 10}" width="10" height="${h.pop / 10}" rx="2" fill="#3e8ede" opacity=".6"/>` : '').join('');
  return `<svg class="spark" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Temperature trend">${rain}<polyline points="${pts}" fill="none" stroke="#c9383f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${lbl}</svg>`;
}

// ---------- dashboard ----------
function renderAll() {
  if (!fc) return;
  const u = U(), z = tz(), n = fc.now, d0 = fc.daily[0];
  renderAsk();
  ['askBlock', 'hourlyBlock', 'dailyBlock', 'detailsBlock'].forEach(id => { $('#' + id).hidden = false; });

  // alerts
  const ab = $('#alertsBlock');
  ab.hidden = !fc.alerts.length;
  ab.innerHTML = fc.alerts.length ? `<h3>Alerts</h3>` + fc.alerts.map((a, i) => `<button class="alert-banner" aria-expanded="false" data-a="${i}"><b>⚠️ ${esc(a.event)}</b><small>${a.ends ? `Until ${F.weekdayShort(a.ends, z)} ${F.time(a.ends, z)}` : ''} · ${esc(a.sender)}</small><div class="body">${esc(a.headline)}\n\n${esc(a.description)}${a.instruction ? '\n\n' + esc(a.instruction) : ''}</div></button>`).join('') : '';

  // hourly
  let prevDay = F.localDayKey(fc.hourly[0]?.epoch || n.epoch, z);
  $('#hourly').innerHTML = fc.hourly.map((h, i) => {
    const day = F.localDayKey(h.epoch, z), brk = day !== prevDay; prevDay = day;
    return `<div class="hcell${i === 0 ? ' now' : ''}${brk ? ' day-break' : ''}"><div>${i === 0 ? 'Now' : brk ? F.weekdayShort(h.epoch, z) : F.hour(h.epoch, z)}</div><div class="i">${iconFor(h.cond, h.isDay)}</div><b>${F.temp(i === 0 ? n.tempC : h.tempC, u)}</b><div class="p">${h.pop >= 10 ? F.pct(h.pop) : ''}</div></div>`;
  }).join('');

  // daily: day | icon + rain chance | low | range bar | high
  const lo = Math.min(...fc.daily.map(d => d.loC)), hi = Math.max(...fc.daily.map(d => d.hiC)), span = Math.max(1, hi - lo);
  $('#daily').innerHTML = fc.daily.map((d, i) => {
    const l = ((d.loC - lo) / span) * 100, r = ((d.hiC - lo) / span) * 100;
    const dot = i === 0 ? `<b style="left:${Math.min(100, Math.max(0, ((n.tempC - lo) / span) * 100))}%"></b>` : '';
    return `<li><span class="d">${i === 0 ? 'Today' : F.weekdayShort(d.epoch, z)}</span><span class="ic">${iconFor(d.cond)}<span class="p">${d.pop >= 10 ? F.pct(d.pop) : ''}</span></span><span class="lo">${F.temp(d.loC, u)}</span><span class="range"><i style="left:${l}%;right:${100 - r}%"></i>${dot}</span><span>${F.temp(d.hiC, u)}</span></li>`;
  }).join('');

  // details
  const tiles = [
    ['Feels like', F.temp(n.feelsC, u), Math.abs(n.feelsC - n.tempC) < 1.5 ? 'About what it says' : n.feelsC < n.tempC ? (n.windKph >= 16 ? 'Wind chill' : 'Feels cooler than it is') : (n.humidity >= 50 ? 'Humidity is adding to it' : 'Sun is adding to it')],
    ['Wind', F.wind(n.windKph, u), `${F.compass(n.windDeg) ? 'From the ' + F.compass(n.windDeg) : ''}${n.gustKph != null ? ` · gusts ${F.wind(n.gustKph, u)}` : ''}`],
    ['Humidity', F.pct(n.humidity), n.dewC != null ? `Dew point ${F.temp(n.dewC, u)}` : ''],
    ['UV index', n.uv != null ? String(Math.round(n.uv)) : '—', d0?.uvMax != null ? `${F.uvCategory(n.uv) || ''} now · peak ${Math.round(d0.uvMax)} today` : ''],
    fc.aqi && ['Air quality', String(fc.aqi.usAqi), `${F.aqiCategory(fc.aqi.usAqi).label} (US AQI)`],
    [d0?.snowCm > 0 ? 'Snow today' : 'Rain today', d0?.snowCm > 0 ? F.snow(d0.snowCm, u) : F.precip(d0?.precipMm, u), d0?.pop != null ? `${F.pct(d0.pop)} chance` : ''],
    d0?.sunrise && ['Sunrise', F.time(d0.sunrise, z), d0.sunset ? `Sunset ${F.time(d0.sunset, z)}` : ''],
    n.visibilityKm != null && ['Visibility', F.dist(n.visibilityKm, u), n.visibilityKm < 2 ? 'Low' : 'Clear view'],
    n.pressureHpa != null && ['Pressure', u === 'us' ? `${(n.pressureHpa * 0.02953).toFixed(2)} inHg` : `${Math.round(n.pressureHpa)} hPa`, ''],
  ].filter(Boolean);
  $('#details').innerHTML = tiles.map(([a, b, c]) => `<div class="tile"><span>${esc(a)}</span><b>${esc(b)}</b><small>${esc(c)}</small></div>`).join('');

  // source & attribution
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tzNote = myTz !== z ? `Times are ${esc(fc.place.name)} time (${F.tzAbbr(n.epoch, z)}). ` : '';
  const src = fc.source === 'weatherkit'
    ? `Forecast:  Apple Weather · <a href="${fc.attribution?.url || 'https://weatherkit.apple.com/legal-attribution.html'}" target="_blank" rel="noopener">Data sources</a>`
    : `Forecast: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (NOAA GFS/HRRR in the US, CC BY 4.0)`;
  $('#source').innerHTML = `${src}${fc.alerts.length || fc.place.countryCode === 'US' ? ' · Alerts: National Weather Service' : ''}${fc.aqi ? ' · Air quality: Open-Meteo/CAMS' : ''}<br>` +
    `${fc.fallback ? '<span class="warn">Apple Weather didn\'t answer, so this is Open-Meteo. </span>' : ''}${tzNote}Updated ${F.time(fc.fetchedAt, z)} · <a href="#" id="refresh">Refresh</a><br>Dex Gale is a cartoon. The numbers are real.`;
  $('#refresh').onclick = async (e) => { e.preventDefault(); await refresh(true); };
}
$('#alertsBlock').addEventListener('click', (e) => { const b = e.target.closest('.alert-banner'); if (b) b.setAttribute('aria-expanded', b.getAttribute('aria-expanded') === 'true' ? 'false' : 'true'); });

async function refresh(force) {
  if (!place) return;
  try {
    fc = await loadForecast(place, { force });
    $('#stage').dataset.sky = skyFor(fc);
    renderAll();
    const idx = beatIdx; beats = briefing(fc, { units: settings.units });
    if (!$('#beat').hidden && idx < beats.length) { $('#beatCard').innerHTML = renderCard(beats[idx].card, beats[idx]); }
    if (force) { dex.react('nod'); say('Fresh numbers. Same sky, probably.'); }
  } catch (e) { if (force) say("Couldn't refresh just now. What you're seeing is from " + F.time(fc.fetchedAt, fc.place.tz) + '.'); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && fc && Date.now() - fc.fetchedAt > 15 * 60000) refresh(false); });
addEventListener('resize', () => { mapCtl.invalidate(); if (beats[beatIdx]?.pose === 'point') pointAtStar(); });

// ---------- settings ----------
const dlg = $('#settings');
$('#setBtn').addEventListener('click', () => {
  dlg.querySelectorAll('input[name=units]').forEach(r => { r.checked = r.value === settings.units; });
  $('#voiceOn').checked = settings.voiceOn; $('#wkUrl').value = settings.wkUrl; $('#wkStatus').textContent = '';
  fillVoices(); dlg.showModal();
});
dlg.addEventListener('change', (e) => {
  if (e.target.name === 'units') {
    settings.units = e.target.value; saveSettings();
    if (fc) { const keep = lastAnswer; renderAll(); beats = briefing(fc, { units: settings.units }); keep ? showAnswer(keep, { quiet: true }) : showBeat(Math.min(beatIdx, beats.length - 1)); }
  }
  if (e.target.id === 'voiceOn') setVoice(e.target.checked);
  if (e.target.id === 'voicePick') { settings.voiceName = e.target.value; saveSettings(); speak('Dex here. This is how I sound.', sayToken); }
  if (e.target.id === 'wkUrl') { settings.wkUrl = e.target.value.trim(); saveSettings(); }
});
$('#wkTest').addEventListener('click', async () => {
  const url = $('#wkUrl').value.trim(); const s = $('#wkStatus');
  if (!url) { s.textContent = 'Paste the Worker URL first.'; return; }
  s.textContent = 'Testing…';
  try {
    const { weatherKit } = await import('./providers.js');
    const f = await weatherKit(place || { name: 'Waxhaw', lat: 34.9246, lon: -80.7434, countryCode: 'US', tz: 'America/New_York' }, url);
    s.textContent = `Works. Apple says ${F.temp(f.now.tempC, settings.units)} in ${f.place.name}.`;
    settings.wkUrl = url; saveSettings();
  } catch (e) { s.textContent = `No luck: ${e.message}`; }
});
dlg.addEventListener('close', () => { if (place) refresh(false); });
function fillVoices() {
  if (!('speechSynthesis' in window)) { $('#voicePick').innerHTML = '<option>Not supported here</option>'; return; }
  const vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
  const best = bestVoice();
  $('#voicePick').innerHTML = vs.map(v => `<option value="${esc(v.name)}" ${v === best ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('') || '<option>Loading voices…</option>';
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = fillVoices;
function setVoice(on) {
  settings.voiceOn = on; saveSettings();
  $('#voiceBtn').setAttribute('aria-pressed', String(on));
  if (!on && 'speechSynthesis' in window) speechSynthesis.cancel();
  if (on) { const t = $('#bubbleText').textContent; if (t) speak(t, sayToken); }
}
$('#voiceBtn').addEventListener('click', () => setVoice(!settings.voiceOn));
// Phones only allow speech after the first tap. Use that tap to have Dex say whatever is in his bubble.
let voiceUnlocked = false;
addEventListener('pointerdown', (e) => {
  if (voiceUnlocked || !('speechSynthesis' in window)) return;
  voiceUnlocked = true;
  if (!settings.voiceOn || e.target.closest('#voiceBtn')) return;
  const t = $('#bubbleText').textContent;
  if (t && !speechSynthesis.speaking) speak(t, sayToken);
}, { capture: true });

// ---------- boot ----------
$('#voiceBtn').setAttribute('aria-pressed', String(settings.voiceOn));
renderRecents();
dex.setPose('sit'); dex.setMood('chill');
const last = store.get('last', null);
say(greeting(null, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone));
if (last) setTimeout(() => go(last), reduced ? 0 : 1400);

// iOS ignores SVG touch icons: rasterize ours to a 180px PNG so "Add to Home Screen" gets Dex, not a screenshot.
(function touchIcon() {
  const img = new Image();
  img.onload = () => {
    try {
      const c = Object.assign(document.createElement('canvas'), { width: 180, height: 180 });
      const g = c.getContext('2d'); g.fillStyle = '#3e8ede'; g.fillRect(0, 0, 180, 180); g.drawImage(img, 0, 0, 180, 180);
      $('#touchIcon').href = c.toDataURL('image/png');
    } catch (e) { /* keep the SVG */ }
  };
  img.src = 'icon.svg';
})();

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
