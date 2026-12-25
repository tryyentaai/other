// First run (≤ 60 s): welcome → tap your cards → how you use rewards → done.
// Also the "Setting this up for someone else?" path, which builds a wallet and hands it to the Share sheet.
import { icon } from '../icons.js';
import { esc, announce, haptic, toast, pickFile } from '../dom.js';
import { cardArt, cardLabel } from '../cardart.js';
import { catMeta, rateToken } from '../common.js';
import { mountHero } from '../hero3d.js';
import { mountPicker } from '../picker.js';
import { openShareSheet } from '../sharesheet.js';
import { gsap, level, d, spatial, stagger } from '../motion.js';
import * as store from '../../engine/store.js';
import { getCard } from '../../engine/catalog.js';
import { cheatSheet } from '../../engine/rank.js';
import { DEMO_IDS } from '../demo.js';

const MARK = `<svg class="brand-mark" viewBox="0 0 40 28" aria-hidden="true"><use href="#bm"/></svg>`;

export function startOnboarding(el, ctx, { mode = 'self', startAt = 'welcome' } = {}) {
  const s0 = store.get();
  const st = {
    mode,
    selected: new Set(mode === 'self' ? s0.wallet.map(w => w.cardId) : []),
    valuation: s0.settings.valuation || 'cash',
    applePay: s0.settings.applePay !== false,
    prime: !!s0.settings.prime,
  };
  let hero = null;
  el.hidden = false;
  document.documentElement.classList.add('is-onboarding');

  const progress = n => `<div class="ob-progress" role="img" aria-label="Step ${n} of 3">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const head = (n, back) => `<div class="ob-head"><button type="button" class="icon-btn press" data-back="${back}" aria-label="Back">${icon('chevron-left')}</button>${progress(n)}<span style="width:48px"></span></div>`;

  function go(step, dir = 1) {
    hero?.destroy(); hero = null;
    const g = gsap();
    const swap = () => {
      el.innerHTML = '';
      ({ welcome, pick, style, done })[step]();
      el.scrollTop = 0;
      const h = el.querySelector('h1,h2');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
      if (g && level() !== 'off') g.fromTo(el.firstElementChild, { opacity: 0, x: spatial() ? 40 * dir : 0 }, { opacity: 1, x: 0, duration: d(0.45), ease: 'power3.out', clearProps: 'transform,opacity' });
    };
    if (g && level() !== 'off' && el.firstElementChild) g.to(el.firstElementChild, { opacity: 0, x: spatial() ? -30 * dir : 0, duration: d(0.2), ease: 'power2.in', onComplete: swap });
    else swap();
  }

  function welcome() {
    el.innerHTML = `<section class="ob-step ob-welcome" aria-labelledby="ob-t">
      <div class="ob-brand">${MARK}<span class="brand-word">Clutch</span></div>
      <div data-hero></div>
      <div class="ob-hello">
        <h1 class="ob-title" id="ob-t">The right card. Every time.</h1>
        <p class="ob-sub">Tell Clutch which cards you carry. It tells you which one to use at any store, and reminds you about credits before they expire.</p>
        <div class="ob-trust"><span class="badge good">${icon('shield')}No bank logins</span><span class="badge good">${icon('lock-screen')}No card numbers</span><span class="badge good">${icon('check')}Free</span></div>
        <div class="ob-actions">
          <button type="button" class="btn btn-primary btn-lg press" data-next>Let’s set up your wallet</button>
          <button type="button" class="link-btn" style="justify-content:center" data-other>${icon('people', { size: 18 })}Setting this up for someone else?</button>
          <button type="button" class="link-btn" style="justify-content:center;color:var(--text-2);font-weight:500" data-restore>I have a backup file</button>
        </div>
      </div>
    </section>`;
    const entries = DEMO_IDS.map(id => getCard(id, store.get())).filter(Boolean).map(card => ({ card, item: null }));
    hero = mountHero(el.querySelector('[data-hero]'), { entries, label: 'A fan of popular credit cards' });
    el.querySelector('[data-next]').onclick = () => { st.mode = 'self'; go('pick'); };
    el.querySelector('[data-other]').onclick = () => { st.mode = 'other'; st.selected = new Set(); go('pick'); };
    el.querySelector('[data-restore]').onclick = async () => {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try { store.importJSON(await f.text()); store.update(d => { d.onboarded = true; }); ctx.applySettings(); finish(); toast('Backup restored'); }
      catch (e) { toast(e.message || 'That file isn’t a Clutch backup.', { ico: 'alert' }); }
    };
    stagger([...el.querySelectorAll('.ob-title, .ob-sub, .ob-trust, .ob-actions')], { delay: 0.15, each: 0.08, y: 18 });
  }

  function pick() {
    const other = st.mode === 'other';
    el.innerHTML = `<section class="ob-step" aria-labelledby="ob-pick">
      ${head(1, 'welcome')}
      <h1 class="ob-h" id="ob-pick">${other ? 'Tap the cards they have' : 'Tap the cards you have'}</h1>
      <p class="ob-p">Just the kind of card. Never the number.</p>
      <div class="ob-pick-wrap" data-picker></div>
    </section>
    <div class="tray" data-tray><div class="tray-inner">
      <div class="tray-stack" data-stack aria-hidden="true"></div>
      <div class="tray-count" data-count aria-live="polite"></div>
      <button type="button" class="btn btn-primary press" data-next>Continue</button>
    </div></div>`;
    const tray = el.querySelector('[data-stack]');
    const count = el.querySelector('[data-count]');
    const next = el.querySelector('[data-next]');
    const paintTray = () => {
      const ids = [...st.selected];
      tray.innerHTML = ids.slice(-4).map((id, i) => { const c = getCard(id, store.get()); return c ? `<div style="left:${i * 10}px;transform:rotate(${(i - 1.5) * 4}deg)">${cardArt(c, { size: 'xs', label: false })}</div>` : ''; }).join('');
      tray.querySelectorAll(':scope > div').forEach(x => { x.style.position = 'absolute'; x.style.top = '0'; });
      const n = ids.length;
      count.innerHTML = n ? `<b>${n} card${n === 1 ? '' : 's'}</b>${other ? 'in their wallet' : 'in your wallet'}` : `<b>None yet</b>Tap every card ${other ? 'they carry' : 'you carry'}`;
      next.disabled = n === 0;
    };
    paintTray();
    mountPicker(el.querySelector('[data-picker]'), {
      state: store.get(), selected: st.selected, idPrefix: 'ob',
      onToggle(card, on, tile) {
        if (on) fly(tile.querySelector('.cardart'), tray);
        paintTray();
        announce(`${card.short || card.name} ${on ? 'added' : 'removed'}. ${st.selected.size} selected.`);
      },
    });
    next.onclick = () => go('style');
    el.querySelector('[data-back]').onclick = () => go('welcome', -1);
  }

  function fly(src, target) {
    const g = gsap();
    if (!g || !src || level() === 'off') return;
    const a = src.getBoundingClientRect(), b = target.getBoundingClientRect();
    const clone = src.cloneNode(true);
    clone.classList.add('flyer');
    Object.assign(clone.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, margin: 0, '--w': `${a.width}px` });
    document.body.appendChild(clone);
    const scale = 60 / a.width;
    g.to(clone, {
      x: b.left + 20 - a.left - (a.width * (1 - scale)) / 2, y: b.top - a.top - (a.height * (1 - scale)) / 2,
      scale, rotate: spatial() ? -8 : 0, duration: d(0.62), ease: 'power3.inOut',
      onComplete: () => { clone.remove(); haptic(12); g.fromTo(target, { scale: 1.12 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1,.5)' }); },
    });
  }

  function style() {
    const other = st.mode === 'other';
    el.innerHTML = `<section class="ob-step" aria-labelledby="ob-style">
      ${head(2, 'pick')}
      <h1 class="ob-h" id="ob-style">${other ? 'How do they use rewards?' : 'How do you use rewards?'}</h1>
      <p class="ob-p">This changes which card wins. You can switch it any time in More.</p>
      <div role="radiogroup" aria-label="Rewards style">
        <button type="button" class="choice press" role="radio" data-val="cash" aria-checked="${st.valuation === 'cash'}">
          <span class="row-ico">${icon('wallet')}</span><span><span class="choice-title">Cash back or statement credit</span><span class="choice-sub" style="display:block">Keep it simple. Rewards come off the bill or go to the bank.</span></span></button>
        <button type="button" class="choice press" role="radio" data-val="travel" aria-checked="${st.valuation === 'travel'}">
          <span class="row-ico">${icon('flights')}</span><span><span class="choice-title">Travel</span><span class="choice-sub" style="display:block">Points go toward flights and hotels, where they’re worth more.</span></span></button>
      </div>
      ${other ? '' : `
      <div class="ob-q"><h3 id="q-ap">Do you pay with Apple Pay?</h3><p>Some cards pay extra when you do.</p>
        <div class="seg" role="radiogroup" aria-labelledby="q-ap"><button type="button" role="radio" data-ap="1" aria-checked="${st.applePay}">Yes</button><button type="button" role="radio" data-ap="0" aria-checked="${!st.applePay}">No</button></div></div>
      <div class="ob-q"><h3 id="q-pr">Are you an Amazon Prime member?</h3><p>Prime cards earn more at Amazon and Whole Foods.</p>
        <div class="seg" role="radiogroup" aria-labelledby="q-pr"><button type="button" role="radio" data-pr="1" aria-checked="${st.prime}">Yes</button><button type="button" role="radio" data-pr="0" aria-checked="${!st.prime}">No</button></div></div>`}
      <div class="ob-foot"><button type="button" class="btn btn-primary btn-lg btn-block press" data-next>${other ? 'Make their wallet' : 'Finish'}</button></div>
    </section>`;
    el.addEventListener('click', onStyleClick);
    function onStyleClick(e) {
      const v = e.target.closest('[data-val]'), ap = e.target.closest('[data-ap]'), pr = e.target.closest('[data-pr]');
      if (v) { st.valuation = v.dataset.val; el.querySelectorAll('[data-val]').forEach(x => x.setAttribute('aria-checked', String(x === v))); }
      if (ap) { st.applePay = ap.dataset.ap === '1'; el.querySelectorAll('[data-ap]').forEach(x => x.setAttribute('aria-checked', String(x === ap))); }
      if (pr) { st.prime = pr.dataset.pr === '1'; el.querySelectorAll('[data-pr]').forEach(x => x.setAttribute('aria-checked', String(x === pr))); }
    }
    el.querySelector('[data-next]').onclick = () => { el.removeEventListener('click', onStyleClick); commit(); go('done'); };
    el.querySelector('[data-back]').onclick = () => { el.removeEventListener('click', onStyleClick); go('pick', -1); };
  }

  function buildState() {
    const base = st.mode === 'self' ? store.get() : store.defaultState?.() || JSON.parse(JSON.stringify(store.DEFAULT_STATE));
    const keep = new Map((base.wallet || []).map(w => [w.cardId, w]));
    return {
      ...base,
      wallet: [...st.selected].map(id => keep.get(id) || { cardId: id }),
      settings: { ...base.settings, valuation: st.valuation, ...(st.mode === 'self' ? { applePay: st.applePay, prime: st.prime } : {}) },
      onboarded: true,
    };
  }
  function commit() {
    if (st.mode !== 'self') return;
    const next = buildState();
    store.update(d => { d.wallet = next.wallet; d.settings = next.settings; });
  }

  function done() {
    const other = st.mode === 'other';
    const temp = buildState();
    const rows = cheatSheet(temp).slice(0, 4);
    el.innerHTML = `<section class="ob-step" aria-labelledby="ob-done">
      ${head(3, 'style')}
      <h1 class="ob-h" id="ob-done">${other ? 'Their wallet is ready.' : 'You’re set.'}</h1>
      <p class="ob-p">${other ? 'Send it to them. When they open the link, Clutch sets itself up with these cards.' : 'Here’s a taste. At any store, open Clutch and type or say where you are.'}</p>
      <div class="list ob-done-list">${rows.map(r => {
        const c = getCard(r.best?.cardId, temp);
        const m = catMeta(r.category);
        return `<div class="row"><span class="row-ico" data-hue="${m.id}">${icon(m.icon)}</span><span class="row-main"><span class="row-title">${esc(m.short)}</span><span class="row-sub">Use ${esc(c ? cardLabel(c) : '—')}</span></span>
          <span class="row-end">${c ? cardArt(c, { size: 'xs', label: false }) : ''}<span class="num" style="color:var(--good);font-weight:600">${esc(rateToken(r.best?.headline || ''))}</span></span></div>`;
      }).join('')}</div>
      <div class="ob-foot">
        ${other ? `<button type="button" class="btn btn-primary btn-lg btn-block press" data-share>${icon('share')}Send it to them</button>
          <button type="button" class="btn btn-ghost btn-block press" data-finish>${store.get().onboarded ? 'Done' : 'Now set up my own wallet'}</button>`
          : `<button type="button" class="btn btn-primary btn-lg btn-block press" data-finish>Start using Clutch</button>`}
      </div>
    </section>`;
    stagger([...el.querySelectorAll('.ob-done-list .row')], { delay: 0.1, each: 0.07 });
    el.querySelector('[data-back]').onclick = () => go('style', -1);
    el.querySelector('[data-share]')?.addEventListener('click', () => openShareSheet(temp, { title: 'Send their wallet', from: store.get().settings.name || '' }));
    el.querySelector('[data-finish]').onclick = () => {
      if (other && !store.get().onboarded) { st.mode = 'self'; st.selected = new Set(); go('welcome', -1); return; }
      if (!other) store.update(d => { d.onboarded = true; });
      finish();
    };
  }

  function finish() {
    hero?.destroy(); hero = null;
    const g = gsap();
    const end = () => { el.hidden = true; el.innerHTML = ''; document.documentElement.classList.remove('is-onboarding'); ctx.onboardingDone(); };
    if (g && level() !== 'off') g.to(el, { opacity: 0, duration: d(0.35), onComplete: () => { g.set(el, { clearProps: 'opacity' }); end(); } });
    else end();
  }

  go(startAt);
  return { finish };
}
