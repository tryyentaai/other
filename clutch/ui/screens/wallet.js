// Wallet: a physical stack you flick through (GSAP Draggable), card list, add / custom card.
import { icon } from '../icons.js';
import { esc, announce, toast, haptic } from '../dom.js';
import { cardArt, cardLabel } from '../cardart.js';
import { catMeta, money, rateToken } from '../common.js';
import { openSheet } from '../sheet.js';
import { mountPicker } from '../picker.js';
import { gsap, level, d } from '../motion.js';
import * as store from '../../engine/store.js';
import { walletCards, allCards, newCustomCard } from '../../engine/catalog.js';
import { rank } from '../../engine/rank.js';

const SWATCHES = [
  { from: '#3a3f4b', to: '#14161b', ink: '#F6F0E3' },
  { from: '#d9b45a', to: '#8c6a24', ink: '#1b1406' },
  { from: '#c9ccd3', to: '#7d828c', ink: '#15171a' },
  { from: '#2a4d8f', to: '#0f1f3d', ink: '#F6F0E3' },
  { from: '#1f6b52', to: '#0b2a20', ink: '#F6F0E3' },
  { from: '#8f2b3a', to: '#3a0d15', ink: '#F6F0E3' },
  { from: '#5b3f8f', to: '#221338', ink: '#F6F0E3' },
  { from: '#e9e4da', to: '#b9b0a0', ink: '#1b1914' },
];
const CUSTOM_CATS = ['dining', 'groceries', 'gas', 'travel', 'online_retail', 'drugstores', 'streaming', 'other'];

const CAPTION_CATS = ['dining', 'groceries', 'gas', 'travel', 'online_retail', 'streaming', 'drugstores', 'wholesale'];
/** Caption for the stack: where this card wins in your wallet, else what it's best at on its own. */
function bestFor(card, s) {
  const wins = [];
  let own = null;
  for (const c of CAPTION_CATS) {
    const res = rank({ category: c }, s).filter(x => !x.excluded);
    if (res[0]?.cardId === card.id) wins.push({ c, r: res[0] });
    const mine = res.find(x => x.cardId === card.id);
    if (mine && (!own || mine.rawCentsPerDollar > own.r.rawCentsPerDollar)) own = { c, r: mine };
  }
  return { wins, own };
}

export function createWallet(root, ctx) {
  let pos = 0, entries = [], drag = null, proxy = null, snapTween = null;

  root.innerHTML = `
    <div class="page-head">
      <h1 class="page-title" id="t-wallet" data-title="Wallet">Wallet</h1>
      <p class="page-sub" data-sub></p>
    </div>
    <div class="grid-12">
      <div class="lg-span-7">
        <div class="wallet-stage" data-stage tabindex="0" role="region" aria-roledescription="card stack" aria-label="Your cards. Swipe left or right, or use the arrow keys.">
          <div class="wallet-track" data-track></div>
        </div>
        <div class="wallet-meta" data-meta aria-live="polite"></div>
        <div class="pager" data-pager role="group" aria-label="Choose a card"></div>
        <div class="wallet-actions" data-actions></div>
      </div>
      <div class="lg-span-5">
        <section class="section" aria-labelledby="w-all">
          <div class="section-head"><h2 class="section-title" id="w-all">All cards</h2><span class="section-note" data-count></span></div>
          <div data-rows></div>
          <div class="btn-row" style="margin-top:14px">
            <button type="button" class="btn btn-primary press" data-act="add">${icon('plus')}Add a card</button>
            <button type="button" class="btn btn-ghost press" data-act="custom">${icon('edit')}Custom card</button>
          </div>
        </section>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const stage = $('[data-stage]'), track = $('[data-track]');

  function cardW() { return track.querySelector('.wallet-slot .cardart')?.getBoundingClientRect().width || 300; }

  function layout() {
    const slots = track.children;
    const n = slots.length;
    const w = cardW();
    for (let i = 0; i < n; i++) {
      const dd = i - pos;
      const el = slots[i];
      let x, y, s, rz, ry, o, z;
      if (dd >= 0) {
        // waiting in the stack: tucked behind, rising toward the front
        const k = Math.min(dd, 4);
        x = k * 9; y = -k * 15; s = 1 - k * 0.055; rz = k * 1.2; ry = 0; o = dd > 4.5 ? 0 : 1; z = 100 - i;
      } else {
        // flicked off to the left
        const k = -dd;
        x = -k * w * 1.08; y = k * 12; s = 1 - Math.min(k, 1) * 0.04; rz = -k * 9; ry = k * 14; o = Math.max(0, 1 - Math.max(0, k - 0.6) * 2.5); z = 100 + i;
      }
      el.style.zIndex = z;
      el.style.opacity = o;
      el.style.transform = `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) rotateZ(${rz}deg) rotateY(${ry}deg) scale(${s})`;
      el.setAttribute('aria-hidden', String(Math.round(pos) !== i));
    }
  }

  function current() { return Math.max(0, Math.min(entries.length - 1, Math.round(pos))); }

  function renderMeta() {
    const i = current();
    const e = entries[i];
    const meta = $('[data-meta]');
    if (!e) { meta.innerHTML = ''; return; }
    const s = store.get();
    const { wins, own } = bestFor(e.card, s);
    const fee = e.card.annualFee ? `${money(e.card.annualFee)} a year` : 'No annual fee';
    const line = wins.length
      ? `Your pick for ${wins.slice(0, 3).map(w => esc(catMeta(w.c).short.toLowerCase())).join(', ')}`
      : own ? `Earns most on ${esc(catMeta(own.c).short.toLowerCase())} (${esc(rateToken(own.r.headline))})` : 'Everyday backup';
    meta.innerHTML = `<h2>${esc(cardLabel(e.card, e.item))}</h2><p>${line}</p><p>${fee}</p>`;
    $('[data-pager]').querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
  }

  function snapTo(target, { animate = true } = {}) {
    target = Math.max(0, Math.min(entries.length - 1, target));
    const changed = target !== current();
    snapTween?.kill();
    const g = gsap();
    if (!g || !animate || level() === 'off') { pos = target; layout(); renderMeta(); }
    else snapTween = g.to({ v: pos }, { v: target, duration: d(0.55), ease: 'power3.out', onUpdate() { pos = this.targets()[0].v; layout(); }, onComplete: renderMeta });
    if (changed) { haptic(6); announce(`${cardLabel(entries[target].card, entries[target].item)}, card ${target + 1} of ${entries.length}`); }
    if (!animate || level() === 'off') renderMeta();
  }

  function setupDrag() {
    drag?.kill(); drag = null;
    const D = window.Draggable;
    if (!D || entries.length < 2) return;
    proxy = proxy || document.createElement('div');
    let startPos = 0, lastX = 0, lastT = 0, vel = 0;
    [drag] = D.create(proxy, {
      type: 'x', trigger: stage, lockAxis: true, minimumMovement: 6, allowContextMenu: true, zIndexBoost: false,
      onPress() { snapTween?.kill(); startPos = pos; lastX = 0; lastT = performance.now(); vel = 0; gsap()?.set(proxy, { x: 0 }); },
      onDrag() {
        const w = cardW();
        const now = performance.now();
        vel = (this.x - lastX) / Math.max(1, now - lastT); lastX = this.x; lastT = now;
        let p = startPos - this.x / w;
        if (p < 0) p = p * 0.3; if (p > entries.length - 1) p = entries.length - 1 + (p - entries.length + 1) * 0.3;
        pos = p; layout();
      },
      onRelease() {
        if (!this.isDragging && Math.abs(this.x) < 6) return;
        const projected = pos - vel * 0.35 * (1000 / cardW());
        let target = Math.round(projected);
        target = Math.max(Math.round(startPos) - 1, Math.min(Math.round(startPos) + 1, target));
        snapTo(target);
      },
      onClick(e) {
        const slot = e.target.closest?.('.wallet-slot');
        if (slot && +slot.dataset.i === current()) ctx.openCard(entries[current()].card.id);
        else if (slot) snapTo(+slot.dataset.i);
      },
    });
  }

  function renderStack() {
    const s = store.get();
    entries = walletCards(s);
    const n = entries.length;
    $('[data-sub]').textContent = n ? `${n} card${n === 1 ? '' : 's'}. Swipe the stack, tap a card for its details.` : 'Your cards live here. Add the ones you carry.';
    if (!n) {
      track.innerHTML = '';
      stage.style.display = 'none';
      $('[data-meta]').innerHTML = `<div class="empty">${icon('wallet')}<h3>Your wallet is empty</h3><p>Tap “Add a card” and pick the cards you have. It takes about a minute, and you never type a card number.</p></div>`;
      $('[data-pager]').innerHTML = ''; $('[data-actions]').innerHTML = '';
      drag?.kill(); drag = null;
      return;
    }
    stage.style.display = '';
    track.innerHTML = entries.map(({ card, item }, i) => `<div class="wallet-slot" data-i="${i}">${cardArt(card, { item, size: 'xl', tilt: true, label: `${cardLabel(card, item)}, card ${i + 1} of ${n}` })}</div>`).join('');
    $('[data-pager]').innerHTML = n > 1 ? entries.map(({ card, item }, i) => `<button type="button" aria-label="${esc(cardLabel(card, item))}"><i></i></button>`).join('') : '';
    $('[data-actions]').innerHTML = `<button type="button" class="btn btn-secondary press" data-act="details">${icon('card')}Card details</button>`;
    pos = Math.min(pos, n - 1);
    layout(); renderMeta(); setupDrag();
  }

  function renderRows() {
    const s = store.get();
    const w = walletCards(s);
    $('[data-count]').textContent = w.length ? `${money(w.reduce((t, e) => t + (e.card.annualFee || 0), 0))} a year in fees` : '';
    $('[data-rows]').innerHTML = w.length ? `<div class="list wallet-rows">${w.map(({ card, item }) => `
      <button type="button" class="row press" data-open="${esc(card.id)}">
        ${cardArt(card, { item, size: 'xs', label: false })}
        <span class="row-main"><span class="row-title">${esc(cardLabel(card, item))}</span><span class="row-sub">${esc(card.custom ? 'Custom card' : card.issuer || '')}${card.annualFee ? ` · ${money(card.annualFee)}/yr` : ' · No fee'}</span></span>
        <span class="row-end">${icon('chevron-right')}</span>
      </button>`).join('')}</div>` : '';
  }

  // events
  stage.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); snapTo(current() + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); snapTo(current() - 1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (entries[current()]) ctx.openCard(entries[current()].card.id); }
  });
  if (!window.Draggable) stage.addEventListener('click', () => entries[current()] && ctx.openCard(entries[current()].card.id));
  root.addEventListener('click', e => {
    const p = e.target.closest('[data-pager] button');
    if (p) { snapTo([...p.parentNode.children].indexOf(p)); return; }
    const o = e.target.closest('[data-open]');
    if (o) { ctx.openCard(o.dataset.open); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'add') openAdd();
    if (a.dataset.act === 'custom') openCustom();
    if (a.dataset.act === 'details' && entries[current()]) ctx.openCard(entries[current()].card.id);
  });
  window.addEventListener('resize', () => { if (!root.hidden) layout(); });

  function openAdd() {
    const s = store.get();
    const owned = new Set(s.wallet.map(w => w.cardId));
    const picked = new Set();
    openSheet({
      title: 'Add a card',
      html: `<div data-picker></div><div style="position:sticky;bottom:0;padding:12px 0 0;background:inherit"><button type="button" class="btn btn-primary btn-block btn-lg press" data-done disabled>Add cards</button></div>`,
      onMount(body, api) {
        const btn = body.querySelector('[data-done]');
        mountPicker(body.querySelector('[data-picker]'), {
          state: s, selected: picked, exclude: owned, idPrefix: 'add',
          onToggle() { btn.disabled = picked.size === 0; btn.textContent = picked.size ? `Add ${picked.size} card${picked.size === 1 ? '' : 's'}` : 'Add cards'; },
        });
        btn.onclick = () => { ctx.addCards([...picked]); api.close('added'); };
      },
    });
  }

  function openCustom() {
    const s = store.get();
    const catalog = allCards(s).filter(c => !c.custom);
    let sw = 0;
    openSheet({
      title: 'Add a custom card',
      html: `<p class="muted" style="font-size:var(--t-sm);margin-bottom:14px">For a card Clutch doesn’t know yet, or to set your own rates. Rates are cash back per $1 (2 means 2%).</p>
        <form data-custom>
          <label class="field" style="margin-bottom:12px"><span>Start from a card (optional)</span>
            <select class="input" name="base"><option value="">Start blank</option>${catalog.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
          <div class="form-grid">
            <label class="field full"><span>Card name</span><input class="input" name="name" required maxlength="40" placeholder="e.g. Credit union Visa"></label>
            <label class="field"><span>Yearly fee</span><div class="input-money"><input class="input" name="fee" type="number" inputmode="decimal" min="0" value="0"></div></label>
            <label class="field"><span>Network</span><select class="input" name="network"><option value="visa">Visa</option><option value="mastercard">Mastercard</option><option value="amex">American Express</option><option value="discover">Discover</option></select></label>
          </div>
          <div class="sheet-section"><h3>${icon('sparkle')}Cash back rates</h3>
            <div class="form-grid">${CUSTOM_CATS.map(c => `<label class="field"><span>${icon(catMeta(c).icon, { size: 16 })} ${esc(catMeta(c).label)}</span><input class="input mono" name="r_${c}" type="number" inputmode="decimal" min="0" step="0.25" placeholder="${c === 'other' ? '1' : '—'}"></label>`).join('')}</div>
          </div>
          <div class="sheet-section"><h3>${icon('card')}Color</h3>
            <div class="color-swatches" role="radiogroup" aria-label="Card color">${SWATCHES.map((x, i) => `<button type="button" class="swatch press" role="radio" aria-checked="${i === 0}" aria-label="Color ${i + 1}" data-sw="${i}" style="background:linear-gradient(135deg,${x.from},${x.to})"></button>`).join('')}</div>
          </div>
          <button type="submit" class="btn btn-primary btn-block btn-lg press" style="margin-top:22px">${icon('plus')}Add card</button>
        </form>`,
      onMount(body, api) {
        const f = body.querySelector('[data-custom]');
        f.base.addEventListener('change', () => {
          const c = catalog.find(x => x.id === f.base.value);
          if (!c) return;
          f.name.value = `${c.short || c.name} (my rates)`.slice(0, 40);
          f.fee.value = c.annualFee || 0;
          f.network.value = c.network || 'visa';
          CUSTOM_CATS.forEach(cat => {
            const r = rank({ category: cat }, { ...store.get(), wallet: [{ cardId: c.id }] })[0];
            f[`r_${cat}`].value = r ? (Math.round(r.centsPerDollar * 4) / 4) : '';
          });
        });
        body.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => { sw = +b.dataset.sw; body.querySelectorAll('[data-sw]').forEach(x => x.setAttribute('aria-checked', String(x === b))); });
        f.addEventListener('submit', e => {
          e.preventDefault();
          const rates = {};
          CUSTOM_CATS.forEach(c => { const v = parseFloat(f[`r_${c}`].value); if (v > 0) rates[c] = v; });
          const card = newCustomCard({ name: f.name.value.trim(), annualFee: +f.fee.value || 0, rates, network: f.network.value, cashBack: true, art: { ...SWATCHES[sw], finish: 'matte' } });
          store.update(d => { d.custom.push(card); d.wallet.push({ cardId: card.id }); });
          api.close('added');
          toast(`${card.name} added`);
        });
      },
    });
  }

  renderStack(); renderRows();
  return {
    title: 'Wallet',
    onShow(opts = {}) { layout(); if (opts.add) setTimeout(openAdd, 250); },
    onState() { renderStack(); renderRows(); },
    openAdd, openCustom,
    focusCard(id) { const i = entries.findIndex(e => e.card.id === id); if (i >= 0) snapTo(i, { animate: false }); },
  };
}
