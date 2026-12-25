// Clutch — app shell: settings, router, scroll-aware header, glass dock, deep links, onboarding, service worker.
import * as store from './engine/store.js';
import { decodeWallet, mergeShared } from './engine/share.js';
import { getCard } from './engine/catalog.js';
import { icon } from './ui/icons.js';
import { $, esc, toast } from './ui/dom.js';
import { installCardDefs, installTilt, cardArt, cardLabel } from './ui/cardart.js';
import { setMotion, installPress, swapScreens, gsap, level, d, spatial } from './ui/motion.js';
import { openSheet, closeAllSheets } from './ui/sheet.js';
import { openCardSheet } from './ui/cardsheet.js';
import { createPay } from './ui/screens/pay.js';
import { createWallet } from './ui/screens/wallet.js';
import { createPerks } from './ui/screens/perks.js';
import { createInsights } from './ui/screens/insights.js';
import { createMore, openWallpaperSheet } from './ui/screens/more.js';
import { startOnboarding } from './ui/screens/onboarding.js';

const TABS = [
  { id: 'pay', label: 'Pay', ico: 'pay' },
  { id: 'wallet', label: 'Wallet', ico: 'wallet' },
  { id: 'perks', label: 'Perks', ico: 'perks' },
  { id: 'insights', label: 'Insights', ico: 'insights' },
  { id: 'more', label: 'More', ico: 'more' },
];

let current = null;
const screens = {};
const scrollMem = {};

// ── settings → document ─────────────────────────────────
const darkMq = matchMedia('(prefers-color-scheme: light)');
function applySettings() {
  const s = store.get().settings;
  const root = document.documentElement;
  const theme = s.theme === 'auto' ? (darkMq.matches ? 'light' : 'dark') : (s.theme || 'dark');
  root.dataset.theme = theme;
  root.dataset.text = s.textSize || 'normal';
  setMotion(s.motion || 'full');
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', theme === 'light' ? '#F7F3EA' : '#0D0C0A'));
  window.ScrollTrigger?.refresh();
}
darkMq.addEventListener?.('change', () => { if (store.get().settings.theme === 'auto') applySettings(); });

function setSetting(key, value) {
  store.update(d => { d.settings[key] = value; });
  if (['theme', 'textSize', 'motion'].includes(key)) applySettings();
}

// ── dock ────────────────────────────────────────────────
function buildDock() {
  const inner = $('.dock-inner');
  inner.insertAdjacentHTML('beforeend', TABS.map(t => `<button type="button" class="dock-btn press" data-press-scale=".92" data-tab-btn="${t.id}" aria-label="${t.label}">${icon(t.ico)}<span aria-hidden="true">${t.label}</span></button>`).join(''));
  inner.addEventListener('click', e => { const b = e.target.closest('[data-tab-btn]'); if (b) goto(b.dataset.tabBtn); });
  window.addEventListener('resize', () => moveIndicator(false));
}
function moveIndicator(animate = true) {
  const btn = $(`[data-tab-btn="${current}"]`);
  const ind = $('.dock-indicator');
  if (!btn || !ind) return;
  const props = { x: btn.offsetLeft - ind.offsetLeft, width: btn.offsetWidth };
  const g = gsap();
  if (g && animate && level() !== 'off') g.to(ind, { ...props, duration: d(0.5), ease: spatial() ? 'elastic.out(1, 0.75)' : 'power3.out' });
  else if (g) g.set(ind, props);
  else { ind.style.transform = `translateX(${props.x}px)`; ind.style.width = `${props.width}px`; }
}
function updateDockBadges() {
  // red dot on Perks when something expires within 5 days
  import('./engine/benefits.js').then(({ walletBenefits }) => {
    const s = store.get();
    const urgent = s.wallet.length ? walletBenefits(s, new Date()).some(x => x.urgency === 'urgent' && (x.remaining || 0) > 0) : false;
    const b = $('[data-tab-btn="perks"]');
    if (!b) return;
    b.querySelector('.dot')?.remove();
    if (urgent) b.insertAdjacentHTML('beforeend', '<span class="dot" aria-hidden="true"></span>');
    b.setAttribute('aria-label', urgent ? 'Perks, something expires soon' : 'Perks');
  }).catch(() => {});
}

// ── router ──────────────────────────────────────────────
function goto(tab, opts = {}) {
  if (!TABS.some(t => t.id === tab)) tab = 'pay';
  const prev = current;
  if (prev === tab && !opts.force) { if (!opts.add) window.scrollTo({ top: 0, behavior: spatial() ? 'smooth' : 'auto' }); screens[tab]?.onShow?.(opts); return; }
  if (prev) { scrollMem[prev] = window.scrollY; screens[prev]?.onHide?.(); }
  current = tab;
  const dir = prev ? Math.sign(TABS.findIndex(t => t.id === tab) - TABS.findIndex(t => t.id === prev)) || 1 : 1;
  swapScreens(prev ? $(`#screen-${prev}`) : null, $(`#screen-${tab}`), dir);
  document.querySelectorAll('.screen').forEach(el => { if (el.id !== `screen-${tab}`) el.hidden = true; });
  TABS.forEach(t => {
    const b = $(`[data-tab-btn="${t.id}"]`);
    if (t.id === tab) b?.setAttribute('aria-current', 'page'); else b?.removeAttribute('aria-current');
  });
  moveIndicator(!!prev);
  window.scrollTo(0, scrollMem[tab] || 0);
  const title = TABS.find(t => t.id === tab).label;
  $('#topbar-title').textContent = title;
  document.title = tab === 'pay' ? 'Clutch — the right card, every time' : `${title} · Clutch`;
  const url = new URL(location.href);
  if (tab === 'pay') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
  url.searchParams.delete('q');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
  screens[tab]?.onShow?.(opts);
  onScroll(true);
}

// ── scroll-aware header ─────────────────────────────────
let lastY = 0, ticking = false;
function onScroll(force) {
  if (ticking && !force) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const y = Math.max(0, window.scrollY);
    const bar = $('#topbar');
    bar.classList.toggle('is-condensed', y > 36);
    if (force === true) bar.classList.remove('is-hidden');
    else if (y > lastY + 8 && y > 160) bar.classList.add('is-hidden');
    else if (y < lastY - 8 || y < 80) bar.classList.remove('is-hidden');
    lastY = y;
  });
}

// ── shared actions for screens ──────────────────────────
function addCards(ids) {
  const s = store.get();
  const fresh = ids.filter(id => !s.wallet.some(w => w.cardId === id));
  if (!fresh.length) return;
  store.update(d => { fresh.forEach(id => d.wallet.push({ cardId: id })); });
  const names = fresh.map(id => getCard(id, store.get())?.short).filter(Boolean);
  toast(fresh.length === 1 ? `${names[0]} added to your wallet` : `${fresh.length} cards added to your wallet`);
}

const ctx = {
  goto,
  setSetting,
  applySettings,
  addCards,
  openCard: id => openCardSheet(id, ctx),
  openWallpaper: () => openWallpaperSheet(),
  openCustomCard: () => { goto('wallet'); setTimeout(() => screens.wallet.openCustom(), 250); },
  ask: text => { goto('pay'); setTimeout(() => screens.pay.ask(text), 60); },
  startSomeoneElse: () => runOnboarding({ mode: 'other', startAt: 'pick' }),
  restartOnboarding: () => { closeAllSheets(); runOnboarding({ mode: 'self' }); },
  onboardingDone: () => { document.getElementById('app').style.visibility = ''; goto('pay', { force: true }); refreshAll(); },
};

function runOnboarding(opts) {
  closeAllSheets();
  startOnboarding($('#onboarding'), ctx, opts);
}

function refreshAll() {
  for (const k of Object.keys(screens)) {
    try { screens[k].onState?.(store.get()); } catch (e) { console.error(`[clutch] ${k} refresh failed`, e); }
  }
  updateDockBadges();
}

// ── deep links ──────────────────────────────────────────
function handleWalletLink() {
  const m = location.hash.match(/[#&]w=([^&]+)/);
  if (!m) return false;
  const partial = decodeWallet(m[1]);
  const clean = () => history.replaceState(null, '', location.pathname + location.search);
  if (!partial || !partial.wallet?.length) { clean(); toast('That wallet link didn’t work. Ask for a new one.', { ico: 'alert' }); return false; }
  const s = store.get();
  const lookup = { ...s, custom: [...(s.custom || []), ...(partial.custom || [])] };
  const entries = partial.wallet.map(w => ({ item: w, card: getCard(w.cardId, lookup) })).filter(e => e.card);
  const from = partial.meta?.from;
  const n = entries.length;
  document.documentElement.classList.remove('is-onboarding');
  document.getElementById('app').style.visibility = '';
  let decided = false;
  openSheet({
    title: 'A wallet for you',
    html: `<div style="text-align:center">
        <div class="sheet-hero" style="position:relative;height:150px">${entries.slice(0, 4).map((e, i) => `<div style="position:absolute;left:50%;top:10px;transform:translateX(-50%) rotate(${(i - (Math.min(n, 4) - 1) / 2) * 9}deg) translateY(${Math.abs(i - (Math.min(n, 4) - 1) / 2) * 6}px);transform-origin:50% 160%">${cardArt(e.card, { item: e.item, size: 'md', label: false })}</div>`).join('')}</div>
        <h3 style="font:600 var(--t-2xl)/1.15 var(--f-display);margin:10px 0 8px">${esc(from || 'Someone')} set up a wallet for you — ${n} card${n === 1 ? '' : 's'}.</h3>
        <p class="muted">${esc(entries.map(e => cardLabel(e.card, e.item)).join(', '))}</p>
        <p class="muted" style="margin-top:8px;font-size:var(--t-sm)">Use it?${s.wallet.length ? ' It replaces the cards on this phone.' : ''}</p>
      </div>
      <div class="btn-row stack" style="margin-top:20px">
        <button type="button" class="btn btn-primary btn-lg press" data-yes>${icon('check')}Use this wallet</button>
        <button type="button" class="btn btn-ghost press" data-no>Not now</button>
      </div>`,
    onMount(body, api) {
      body.querySelector('[data-yes]').onclick = () => {
        decided = true;
        store.update(d => { mergeShared(d, partial); d.onboarded = true; });
        const ob = $('#onboarding');
        if (!ob.hidden) { ob.hidden = true; ob.innerHTML = ''; document.documentElement.classList.remove('is-onboarding'); }
        applySettings();
        api.close('yes');
        clean();
        goto('pay', { force: true });
        refreshAll();
        toast('You’re all set. Type or say where you are to get your card.', { ms: 5200 });
      };
      body.querySelector('[data-no]').onclick = () => api.close('no');
    },
    onClose() { clean(); if (!decided && !store.get().onboarded && $('#onboarding').hidden) runOnboarding({ mode: 'self' }); },
  });
  return true;
}

// ── boot ────────────────────────────────────────────────
function boot() {
  store.load();
  applySettings();
  installCardDefs();
  installTilt(document);
  installPress(document);
  if (window.gsap && window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);
  if (window.gsap && window.Draggable) window.gsap.registerPlugin(window.Draggable);
  buildDock();

  screens.pay = createPay($('#screen-pay'), ctx);
  screens.wallet = createWallet($('#screen-wallet'), ctx);
  screens.perks = createPerks($('#screen-perks'), ctx);
  screens.insights = createInsights($('#screen-insights'), ctx);
  screens.more = createMore($('#screen-more'), ctx);

  store.subscribe(() => refreshAll());
  window.addEventListener('scroll', () => onScroll(), { passive: true });
  window.addEventListener('hashchange', () => { if (/[#&]w=/.test(location.hash)) handleWalletLink(); });
  document.querySelector('[data-tab-link="pay"]').addEventListener('click', e => { e.preventDefault(); goto('pay'); });

  const params = new URLSearchParams(location.search);
  const tab = params.get('tab');
  const q = params.get('q');
  goto(TABS.some(t => t.id === tab) ? tab : 'pay', { force: true });
  updateDockBadges();

  const viaLink = handleWalletLink();
  const s = store.get();
  if (!viaLink && !s.onboarded) runOnboarding({ mode: 'self' });
  else {
    document.documentElement.classList.remove('is-onboarding');
    if (q && !viaLink) setTimeout(() => screens.pay.ask(q), 120);
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const reg = () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('[clutch] offline mode unavailable', err));
    if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg, { once: true });
  }
}

const ready = () => (window.gsap ? Promise.resolve() : new Promise(r => window.addEventListener('DOMContentLoaded', r, { once: true })));
const dropSplash = () => { const b = document.getElementById('boot'); if (!b) return; b.classList.add('gone'); setTimeout(() => b.remove(), 450); };
ready().then(() => {
  try { boot(); dropSplash(); }
  catch (e) {
    console.error('[clutch] boot failed', e); dropSplash();
    document.documentElement.classList.remove('is-onboarding');
    document.getElementById('main').innerHTML = `<div class="screen"><div class="empty" style="margin-top:40px"><h3>Clutch hit a snag</h3><p>Reload the page. If it keeps happening, go to More › Start over.</p><button class="btn btn-primary" onclick="location.reload()">Reload</button></div></div>`;
  }
});
