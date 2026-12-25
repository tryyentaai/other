// Pay (home): ask → answer. Voice, live suggestions, near me, 3D hero, cheat sheet, expiring perks, recents.
import { icon } from '../icons.js';
import { esc, announce, debounce, isDesktop, greeting, toast } from '../dom.js';
import { cardArt, cardLabel } from '../cardart.js';
import { catMeta, money, cents, rateToken, daysLeftLabel } from '../common.js';
import { openSheet } from '../sheet.js';
import { renderAnswer } from '../answer.js';
import { mountHero } from '../hero3d.js';
import { spatial, gsap, stagger } from '../motion.js';
import * as store from '../../engine/store.js';
import { walletCards, getCard } from '../../engine/catalog.js';
import { bestFor, rank, cheatSheet } from '../../engine/rank.js';
import { suggest as engineSuggest } from '../../engine/parse.js';
import { walletBenefits } from '../../engine/benefits.js';
import { getPosition, nearbyPlaces } from '../../engine/nearby.js';
import { distance as fmtDistance } from '../../engine/format.js';
import { MERCHANTS } from '../../data/merchants.js';
import { CATEGORIES } from '../../data/categories.js';
import { openPerkSheet } from '../perksheet.js';
import { DEMO_IDS } from '../demo.js';

const QUICK = [
  { q: 'gas', label: 'Gas', cat: 'gas' },
  { q: 'groceries', label: 'Groceries', cat: 'groceries' },
  { q: 'dinner', label: 'Eating out', cat: 'dining' },
  { q: 'amazon', label: 'Amazon', cat: 'online_retail' },
  { q: 'flight', label: 'Flights', cat: 'flights' },
];

let index = null;
function suggestIndex() {
  if (index) return index;
  index = [
    ...MERCHANTS.map(m => ({ type: 'merchant', id: m.id, name: m.name, cat: m.cat, keys: [m.name, ...(m.aliases || [])].map(s => String(s).toLowerCase()) })),
    ...CATEGORIES.map(c => ({ type: 'category', id: c.id, name: c.label, cat: c.id, keys: [c.label, ...(c.synonyms || [])].map(s => String(s).toLowerCase()) })),
  ];
  return index;
}
function suggest(text) {
  const t = text.toLowerCase().replace(/^\$?\d+(\.\d+)?\s*(at|on|for)?\s*/, '').replace(/\s+\$?\d+(\.\d+)?$/, '').trim();
  if (t.length < 1) return [];
  try {
    const eng = engineSuggest(t, 6);
    if (eng?.length) return eng.map(o => o.kind === 'merchant'
      ? { type: 'merchant', id: o.merchantId, name: o.label, cat: o.category }
      : { type: 'category', id: o.category, name: o.label, cat: o.category });
  } catch { /* fall back to the local index */ }
  const scored = [];
  for (const e of suggestIndex()) {
    let s = 0;
    for (const k of e.keys) {
      if (k === t) { s = Math.max(s, 5); break; }
      if (k.startsWith(t)) s = Math.max(s, 4);
      else if (k.split(/[\s'’-]+/).some(w => w.startsWith(t))) s = Math.max(s, 3);
      else if (t.length > 2 && k.includes(t)) s = Math.max(s, 1);
    }
    if (s) scored.push({ ...e, s: s + (e.type === 'category' ? 0.5 : 0) });
  }
  scored.sort((a, b) => b.s - a.s || a.name.length - b.name.length);
  return scored.slice(0, 6);
}

export function createPay(root, ctx) {
  let hero = null, triggers = [], recog = null, listening = false, activeSug = -1, sugs = [];
  let lastAnswer = null;

  root.innerHTML = `
    <div class="grid-12 pay-layout">
      <div class="lg-span-7 pay-main">
        <div class="pay-head" style="order:1">
          <p class="greet" data-greet></p>
          <h1 class="pay-title" id="t-pay" data-title="Pay">Where are you paying?</h1>
        </div>
        <form class="ask" role="search" style="order:2" data-ask>
          <label for="ask-input" class="sr-only">Store, restaurant, or what you’re buying</label>
          <div class="ask-bar">
            ${icon('search')}
            <input id="ask-input" class="ask-input" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
              placeholder="Starbucks, gas, $120 at Costco…" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ask-sug">
            <button type="button" class="icon-btn ask-btn mic press" data-mic aria-label="Say where you are" hidden>${icon('mic')}</button>
            <button type="submit" class="btn btn-primary ask-btn go press" data-go aria-label="Find my card" hidden style="width:auto;padding:0 18px">Go</button>
          </div>
          <div class="suggest" id="ask-sug" role="listbox" aria-label="Suggestions" hidden></div>
        </form>
        <div class="chips scroll quick" style="order:3" aria-label="Quick picks">
          <button type="button" class="chip near press" data-near>${icon('near-me')}Near me</button>
          ${QUICK.map(x => `<button type="button" class="chip press" data-hue="${x.cat}" data-q="${esc(x.q)}">${icon(catMeta(x.cat).icon)}${esc(x.label)}</button>`).join('')}
        </div>
        <div class="answer-pane" style="order:4" aria-live="off"></div>
        <section class="section" data-expiring style="order:6" aria-labelledby="exp-h"></section>
        <section class="section recents" data-recents style="order:8" aria-labelledby="rec-h"></section>
      </div>
      <div class="lg-span-5 pay-side lg-sticky">
        <div class="hero-slot" data-hero style="order:5"></div>
        <section class="section" data-cheat style="order:7;margin-top:4px" aria-labelledby="cheat-h"></section>
      </div>
    </div>`;

  // phone: interleave the two columns via order
  const style = document.createElement('style');
  style.textContent = `@media (max-width:1023px){.pay-main,.pay-side{display:contents}.pay-layout>.pay-main>*,.pay-layout>.pay-side>*{grid-column:span 12}}`;
  root.appendChild(style);

  const $ = s => root.querySelector(s);
  const input = $('#ask-input');
  const sugEl = $('#ask-sug');
  const mic = $('[data-mic]');
  const go = $('[data-go]');
  const pane = $('.answer-pane');

  // ── voice ────────────────────────────────────────────
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function syncButtons() {
    const has = input.value.trim().length > 0;
    mic.hidden = !SR || has;
    go.hidden = !has && !!SR;
  }
  syncButtons();
  mic.addEventListener('click', () => {
    if (!SR) return;
    if (listening) { recog?.stop(); return; }
    recog = new SR();
    recog.lang = 'en-US'; recog.interimResults = true; recog.maxAlternatives = 1;
    recog.onstart = () => { listening = true; mic.classList.add('is-listening'); mic.setAttribute('aria-label', 'Listening. Tap to stop'); input.placeholder = 'Listening… say a store or a category'; announce('Listening'); };
    recog.onresult = e => {
      const r = e.results[e.results.length - 1];
      input.value = r[0].transcript;
      if (r.isFinal) { recog.stop(); submit(input.value); }
    };
    recog.onerror = e => { if (e.error === 'not-allowed') toast('Turn on microphone access for this site in Settings to use voice.', { ico: 'mic' }); };
    recog.onend = () => { listening = false; mic.classList.remove('is-listening'); mic.setAttribute('aria-label', 'Say where you are'); input.placeholder = 'Starbucks, gas, $120 at Costco…'; syncButtons(); };
    try { recog.start(); } catch { /* already started */ }
  });

  // ── suggestions ──────────────────────────────────────
  function bestLine(res) {
    const r = rank(res, store.get()).filter(x => !x.excluded)[0];
    return r ? `${cardArt(r.card, { item: r.item, size: 'xs', label: false })}<span class="num">${esc(rateToken(r.headline))}</span>` : '';
  }
  const showSug = debounce(() => {
    const t = input.value.trim();
    sugs = t ? suggest(t) : [];
    activeSug = -1;
    if (!sugs.length) { sugEl.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    const hasWallet = store.get().wallet.length > 0;
    sugEl.innerHTML = sugs.map((s, i) => {
      const m = catMeta(s.cat);
      return `<button type="button" class="sug" role="option" id="sug-${i}" aria-selected="false" data-i="${i}" tabindex="-1">
        <span class="row-ico" data-hue="${m.id}">${icon(m.icon)}</span>
        <span><span class="sug-name">${esc(s.name)}</span><br><span class="sug-cat">${s.type === 'merchant' ? esc(m.label) : 'Any store'}</span></span>
        ${hasWallet ? `<span class="sug-best">${bestLine(s.type === 'merchant' ? { merchantId: s.id, category: s.cat } : { category: s.id })}</span>` : ''}
      </button>`;
    }).join('');
    sugEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }, 70);
  function hideSug() { sugEl.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
  function moveSug(dir) {
    if (sugEl.hidden || !sugs.length) return;
    activeSug = (activeSug + dir + sugs.length) % sugs.length;
    sugEl.querySelectorAll('.sug').forEach((b, i) => b.setAttribute('aria-selected', String(i === activeSug)));
    input.setAttribute('aria-activedescendant', `sug-${activeSug}`);
  }
  function pickSug(i) {
    const s = sugs[i];
    if (!s) return;
    const amt = (input.value.match(/\$?\s*(\d+(?:\.\d{1,2})?)/) || [])[1];
    hideSug();
    input.value = s.name;
    syncButtons();
    const resolution = s.type === 'merchant'
      ? { kind: 'merchant', merchantId: s.id, category: s.cat, label: s.name, amount: amt ? +amt : undefined, confidence: 1, alternatives: [] }
      : { kind: 'category', category: s.id, label: s.name, amount: amt ? +amt : undefined, confidence: 1, alternatives: [] };
    answerResolved(resolution, s.name);
  }
  input.addEventListener('input', () => { syncButtons(); showSug(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSug(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSug(-1); }
    else if (e.key === 'Escape') hideSug();
    else if (e.key === 'Enter' && activeSug >= 0 && !sugEl.hidden) { e.preventDefault(); pickSug(activeSug); }
  });
  input.addEventListener('blur', () => setTimeout(hideSug, 150));
  sugEl.addEventListener('pointerdown', e => e.preventDefault());
  sugEl.addEventListener('click', e => { const b = e.target.closest('.sug'); if (b) pickSug(+b.dataset.i); });
  $('[data-ask]').addEventListener('submit', e => { e.preventDefault(); submit(input.value); });

  // ── answering ────────────────────────────────────────
  function submit(text) {
    const t = String(text || '').trim();
    if (!t) { input.focus(); return; }
    hideSug();
    input.blur();
    const s = store.get();
    const { resolution, results } = bestFor(t, s);
    store.addRecent(t);
    show({ query: t, resolution, results });
  }
  function answerResolved(resolution, label) {
    const s = store.get();
    const results = rank({ category: resolution.category, merchantId: resolution.merchantId, amount: resolution.amount, portal: resolution.portal ? (resolution.portalIssuer || true) : false, portalIssuer: resolution.portalIssuer, date: new Date() }, s);
    if (label) store.addRecent(label);
    show({ query: label || resolution.label, resolution, results });
  }
  let answerEl = null;
  const handlers = {
    get valuation() { return store.get().settings.valuation || 'cash'; },
    onValuation: v => {
      ctx.setSetting('valuation', v);
      if (!lastAnswer || !answerEl) return;
      const r = lastAnswer.resolution;
      const results = rank({ category: r.category, merchantId: r.merchantId, amount: r.amount, portal: r.portal ? (r.portalIssuer || true) : false, portalIssuer: r.portalIssuer, date: new Date() }, store.get());
      lastAnswer = { ...lastAnswer, results };
      renderAnswer(answerEl, lastAnswer, handlers);
      toast(v === 'travel' ? 'Now valuing points for travel' : 'Now valuing points as cash back', { ico: v === 'travel' ? 'flights' : 'wallet' });
    },
    onPick: r => answerResolved(r, r.label),
    onAddCards: () => ctx.goto('wallet', { add: true }),
    onOpenCard: id => ctx.openCard(id),
  };
  function show(ans) {
    lastAnswer = ans;
    if (isDesktop()) {
      pane.className = 'answer-pane answer-inline';
      answerEl = pane;
      renderAnswer(pane, ans, handlers);
      const top = pane.getBoundingClientRect().top;
      if (top > innerHeight * 0.6 || top < 0) window.scrollTo({ top: window.scrollY + top - 120, behavior: spatial() ? 'smooth' : 'auto' });
      return;
    }
    openSheet({
      title: 'Best card', hideTitle: true,
      html: '<div data-answer></div>',
      onMount(body) { answerEl = body.querySelector('[data-answer]'); renderAnswer(answerEl, ans, handlers); },
      onClose() { answerEl = null; },
    });
  }

  // ── near me ──────────────────────────────────────────
  $('[data-near]').addEventListener('click', openNear);
  function openNear() {
    openSheet({
      title: 'Near you',
      html: `<p class="muted" style="margin-bottom:12px;font-size:var(--t-sm)">Places within a short walk, each with the card to use. Your location stays on this phone.</p>
        <div data-near-list><div class="list">${Array.from({ length: 5 }, () => '<div class="row"><span class="skeleton" style="width:40px;height:40px"></span><span class="row-main"><span class="skeleton" style="display:block;height:14px;width:60%"></span><span class="skeleton" style="display:block;height:12px;width:35%;margin-top:8px"></span></span></div>').join('')}</div></div>`,
      async onMount(body, api) {
        const out = body.querySelector('[data-near-list]');
        try {
          const pos = await getPosition();
          const places = await nearbyPlaces(pos, 600);
          if (!places.length) { out.innerHTML = `<div class="empty">${icon('near-me')}<h3>Nothing close by</h3><p>No stores showed up within a few blocks. Type the store name instead.</p></div>`; return; }
          places.sort((a, b) => (a.distance || 0) - (b.distance || 0));
          const s = store.get();
          out.innerHTML = `<div class="list near-list">${places.slice(0, 25).map((p, i) => {
            const m = catMeta(p.category);
            const r = rank({ category: p.category, merchantId: p.merchantId }, s).filter(x => !x.excluded)[0];
            return `<button type="button" class="row press" data-i="${i}">
              <span class="row-ico" data-hue="${m.id}">${icon(m.icon)}</span>
              <span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-sub">${esc(m.label)} · <span class="near-dist">${esc(fmtDistance(p.distance))}</span></span></span>
              ${r ? `<span class="row-end">${cardArt(r.card, { item: r.item, size: 'xs', label: false })}<span class="num" style="color:var(--good);font-weight:600">${esc(rateToken(r.headline))}</span></span>` : ''}
            </button>`;
          }).join('')}</div>`;
          out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
            const p = places[+b.dataset.i];
            api.close('pick');
            answerResolved({ kind: p.merchantId ? 'merchant' : 'category', merchantId: p.merchantId, category: p.category, label: p.name, confidence: 1, alternatives: [] }, p.name);
          });
          announce(`${places.length} places nearby`);
        } catch (err) {
          out.innerHTML = `<div class="empty">${icon('near-me')}<h3>Couldn’t find where you are</h3><p>${esc(err?.message || 'Location is off. Type the store name instead.')}</p>
            <button type="button" class="btn btn-secondary press" data-retry>Try again</button></div>`;
          out.querySelector('[data-retry]').onclick = () => { api.close('retry'); setTimeout(openNear, 350); };
        }
      },
    });
  }

  // ── quick chips / delegated ──────────────────────────
  root.addEventListener('click', e => {
    const q = e.target.closest('[data-q]');
    if (q) { input.value = q.dataset.label || q.dataset.q; syncButtons(); submit(q.dataset.q); return; }
    const c = e.target.closest('[data-cheat]');
    if (c) { const cat = c.dataset.cheat; answerResolved({ kind: 'category', category: cat, label: catMeta(cat).label, confidence: 1, alternatives: [] }, catMeta(cat).label); return; }
    const exp = e.target.closest('[data-exp]');
    if (exp) {
      const st = walletBenefits(store.get(), new Date()).find(x => `${x.card.id}:${x.benefit.id}:${x.key || ''}` === exp.dataset.exp);
      if (st) openPerkSheet(st, { onUsed: () => renderExpiring() });
    }
  });

  // ── sections ─────────────────────────────────────────
  function heroEntries() {
    const s = store.get();
    const w = walletCards(s);
    if (w.length) return w;
    return DEMO_IDS.map(id => getCard(id, s)).filter(Boolean).map(card => ({ card, item: null }));
  }
  function renderHero() {
    const el = $('[data-hero]');
    const entries = heroEntries();
    if (!hero) hero = mountHero(el, { entries, onCardTap: id => (store.get().wallet.some(w => w.cardId === id) ? ctx.openCard(id) : ctx.goto('wallet', { add: true })), label: 'Your cards, fanned out. Tap one for details.' });
    else hero.setEntries(entries);
  }
  function renderCheat() {
    const el = $('[data-cheat]');
    const s = store.get();
    if (!s.wallet.length) {
      el.innerHTML = `<div class="section-head"><h2 class="section-title" id="cheat-h">Your cheat sheet</h2></div>
        <div class="empty">${icon('wallet')}<h3>Add your cards</h3><p>Pick the cards in your wallet and Clutch fills this in with the best one for each kind of store.</p>
        <button type="button" class="btn btn-primary press" data-add-cards>${icon('plus')}Add my cards</button></div>`;
      el.querySelector('[data-add-cards]').onclick = () => ctx.goto('wallet', { add: true });
      return;
    }
    const rows = cheatSheet(s);
    el.innerHTML = `<div class="section-head"><h2 class="section-title" id="cheat-h">Your cheat sheet</h2><button type="button" class="link-btn" data-wallpaper>${icon('lock-screen', { size: 18 })}Lock screen</button></div>
      <div class="cheat">${rows.map(r => {
        const card = r.best ? getCard(r.best.cardId, s) : null;
        const item = s.wallet.find(w => w.cardId === r.best?.cardId);
        const m = catMeta(r.category);
        return `<button type="button" class="cheat-tile press" data-hue="${esc(r.category)}" data-cheat="${esc(r.category)}">
          <span class="cheat-top">${icon(m.icon)}<span class="cheat-rate">${esc(rateToken(r.best?.headline || ''))}</span></span>
          <span class="cheat-label">${esc(m.short)}</span>
          <span class="cheat-card">${card ? cardArt(card, { item, size: 'xs', label: false }) : ''}<span class="cheat-name"><span class="sr-only">use </span>${esc(card ? cardLabel(card, item) : 'any card')}</span></span><span class="sr-only">, ${esc(r.best?.headline || '')}</span>
        </button>`;
      }).join('')}</div>`;
    el.querySelector('[data-wallpaper]').onclick = () => ctx.openWallpaper();
  }
  function renderExpiring() {
    const el = $('[data-expiring]');
    const s = store.get();
    const list = s.wallet.length ? walletBenefits(s, new Date()).filter(x => (x.remaining || 0) > 0 && (x.urgency === 'urgent' || x.urgency === 'soon')).slice(0, 8) : [];
    if (!list.length) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<div class="section-head"><h2 class="section-title" id="exp-h">Use it or lose it</h2><button type="button" class="link-btn" data-goto-perks>All perks</button></div>
      <div class="strip">${list.map(x => `<button type="button" class="mini-coupon press" data-exp="${esc(`${x.card.id}:${x.benefit.id}:${x.key || ''}`)}">
        <span class="stub"><span class="num" style="${x.urgency === 'urgent' ? 'color:var(--warn)' : ''}">${money(x.remaining, { whole: true })}</span></span>
        <span class="body"><span class="t">${esc(x.benefit.name)}</span><span class="s">${esc(cardLabel(x.card, x.item))}</span><span class="badge ${x.urgency === 'urgent' ? 'warn' : 'accent'}">${icon('clock')}${esc(daysLeftLabel(x.daysLeft))}</span></span>
      </button>`).join('')}</div>`;
    el.querySelector('[data-goto-perks]').onclick = () => ctx.goto('perks');
  }
  function renderRecents() {
    const el = $('[data-recents]');
    const rec = store.get().recent || [];
    if (!rec.length) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<div class="section-head"><h2 class="section-title" id="rec-h">Recent</h2><button type="button" class="link-btn" data-clear-rec>Clear</button></div>
      <div class="chips">${rec.map(r => `<button type="button" class="chip press" data-q="${esc(typeof r === 'string' ? r : r.q)}">${icon('clock')}${esc(typeof r === 'string' ? r : r.q)}</button>`).join('')}</div>`;
    el.querySelector('[data-clear-rec]').onclick = () => store.update(d => { d.recent = []; });
  }
  function renderHead() {
    const s = store.get();
    $('[data-greet]').textContent = greeting(s.settings?.name);
    if (isDesktop() && !lastAnswer) {
      pane.className = 'answer-pane answer-pane-empty';
      pane.innerHTML = s.wallet.length ? `<p>Type a store, a category, or an amount. Your answer shows up here.</p>` : '';
    }
  }

  function setupScroll() {
    triggers.forEach(t => t.kill()); triggers = [];
    const ST = window.ScrollTrigger, g = gsap();
    if (!ST || !g || !hero) return;
    const heroEl = $('[data-hero]');
    const cheat = $('[data-cheat]');
    if (isDesktop()) { hero.setProgress(0); return; }
    triggers.push(ST.create({
      trigger: heroEl, start: 'top 30%', endTrigger: cheat, end: 'top 25%', scrub: spatial() ? 0.5 : true,
      onUpdate: self => hero.setProgress(self.progress),
    }));
    const tiles = cheat.querySelectorAll('.cheat-tile');
    if (spatial() && tiles.length) {
      const tw = g.fromTo(tiles, { y: 36, opacity: 0, rotateX: -18 }, {
        y: 0, opacity: 1, rotateX: 0, stagger: 0.06, ease: 'power2.out',
        scrollTrigger: { trigger: cheat, start: 'top 92%', end: 'top 45%', scrub: 0.6 },
      });
      triggers.push(tw.scrollTrigger, { kill: () => { tw.kill(); g.set(tiles, { clearProps: 'all' }); } });
    }
  }

  function renderAll() {
    renderHead(); renderHero(); renderExpiring(); renderCheat(); renderRecents();
  }
  renderAll();

  return {
    title: 'Pay',
    onShow() { renderHead(); requestAnimationFrame(() => { setupScroll(); window.ScrollTrigger?.refresh(); }); },
    onHide() { triggers.forEach(t => t.kill()); triggers = []; hide(); },
    onState() { renderAll(); requestAnimationFrame(() => { if (!root.hidden) { setupScroll(); window.ScrollTrigger?.refresh(); } }); },
    ask(text) { input.value = text; syncButtons(); submit(text); },
    focusAsk() { input.focus(); },
  };
  function hide() { hideSug(); }
}
