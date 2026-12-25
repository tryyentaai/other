// Bottom sheets (phone) / side drawer (desktop): drag-to-dismiss, focus trap, Esc closes, stackable.
import { icon } from './icons.js';
import { esc, isDesktop, haptic } from './dom.js';
import { gsap, level, d } from './motion.js';

const stack = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * openSheet({ title, html, onMount(body, api), onClose, cls, label })
 * returns api { el, body, close(), setTitle(t) }
 */
export function openSheet({ title = '', html = '', onMount, onClose, cls = '', label, hideTitle = false } = {}) {
  const root = document.getElementById('sheets');
  const prevFocus = document.activeElement;
  const id = `sheet-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const wrap = document.createElement('div');
  wrap.className = `sheet-wrap ${cls}`;
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="${id}-t" tabindex="-1">
      <div class="sheet-grab" aria-hidden="true"><span></span></div>
      <header class="sheet-head ${hideTitle ? 'is-quiet' : ''}">
        <h2 id="${id}-t" class="sheet-title">${esc(title || label || '')}</h2>
        <button type="button" class="icon-btn sheet-x press" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet-body">${html}</div>
    </section>`;
  root.appendChild(wrap);
  document.documentElement.classList.add('sheet-open');
  const sheet = wrap.querySelector('.sheet');
  const body = wrap.querySelector('.sheet-body');
  const backdrop = wrap.querySelector('.sheet-backdrop');
  const desk = isDesktop();
  let closed = false;

  // background inert for screen readers
  const app = document.getElementById('app');
  if (stack.length === 0) app?.setAttribute('inert', '');
  stack.forEach(s => s.wrap.setAttribute('inert', ''));

  const api = {
    el: sheet, body, wrap,
    close: (reason) => close(reason),
    setTitle: t => { wrap.querySelector('.sheet-title').textContent = t; },
  };
  stack.push(api);

  // enter
  const g = gsap();
  if (g && level() !== 'off') {
    g.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: d(0.3) });
    if (desk) g.fromTo(sheet, { xPercent: 100 }, { xPercent: 0, duration: d(0.5), ease: 'expo.out' });
    else g.fromTo(sheet, { yPercent: 100 }, { yPercent: 0, duration: d(0.55), ease: 'expo.out' });
  }

  wrap.addEventListener('click', e => { if (e.target.closest('[data-close]')) close('dismiss'); });
  wrap.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); close('esc'); }
    if (e.key === 'Tab') trap(e);
  });
  function trap(e) {
    const f = [...sheet.querySelectorAll(FOCUSABLE)].filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // drag to dismiss (phone)
  if (!desk) {
    let startY = 0, dy = 0, dragging = false, t0 = 0, armed = false;
    const canStart = e => {
      if (e.target.closest('input,select,textarea,[data-nodrag]')) return false;
      const inHead = e.target.closest('.sheet-grab,.sheet-head');
      return inHead || body.scrollTop <= 0;
    };
    sheet.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !canStart(e)) return;
      armed = true; dragging = false; startY = e.clientY; dy = 0; t0 = performance.now();
    });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    function onMove(e) {
      if (!armed || closed) return;
      dy = e.clientY - startY;
      if (!dragging && dy > 8) { dragging = true; sheet.setPointerCapture?.(e.pointerId); sheet.classList.add('is-dragging'); }
      if (!dragging) return;
      if (dy < 0) dy = dy * 0.2;
      sheet.style.transform = `translateY(${dy}px)`;
      backdrop.style.opacity = String(Math.max(0.2, 1 - dy / 500));
    }
    function onUp() {
      if (!armed) return;
      armed = false;
      if (!dragging) return;
      dragging = false; sheet.classList.remove('is-dragging');
      const v = dy / Math.max(1, performance.now() - t0);
      if (dy > 140 || v > 0.6) { close('drag'); return; }
      const gg = gsap();
      if (gg) gg.to(sheet, { y: 0, duration: 0.45, ease: 'elastic.out(1,.7)', onComplete: () => { sheet.style.transform = ''; } }), gg.to(backdrop, { opacity: 1, duration: 0.2 });
      else { sheet.style.transform = ''; backdrop.style.opacity = ''; }
    }
    api._cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }

  function close(reason) {
    if (closed) return;
    closed = true;
    api._cleanup?.();
    const i = stack.indexOf(api);
    if (i >= 0) stack.splice(i, 1);
    const finish = () => {
      wrap.remove();
      if (stack.length === 0) { app?.removeAttribute('inert'); document.documentElement.classList.remove('sheet-open'); }
      else stack[stack.length - 1].wrap.removeAttribute('inert');
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
      onClose?.(reason);
    };
    const gg = gsap();
    if (gg && level() !== 'off') {
      gg.to(backdrop, { opacity: 0, duration: d(0.25) });
      const cur = sheet.getBoundingClientRect();
      if (desk) gg.to(sheet, { xPercent: 100, duration: d(0.32), ease: 'power3.in', onComplete: finish });
      else gg.to(sheet, { y: cur.height + 40, duration: d(0.32), ease: 'power3.in', onComplete: finish });
    } else finish();
  }

  onMount?.(body, api);
  requestAnimationFrame(() => {
    const auto = sheet.querySelector('[autofocus]');
    (auto && !matchMedia('(pointer: coarse)').matches ? auto : sheet).focus({ preventScroll: true });
  });
  haptic(6);
  return api;
}

export function closeAllSheets() { [...stack].reverse().forEach(s => s.close('all')); }
export const sheetCount = () => stack.length;

/** Confirmation dialog as a sheet. Resolves true/false. */
export function confirmSheet({ title, body = '', confirm = 'Confirm', cancel = 'Cancel', danger = false, ico = 'alert' }) {
  return new Promise(resolve => {
    let answered = false;
    openSheet({
      title, cls: 'sheet-confirm',
      html: `<div class="confirm-ico ${danger ? 'is-danger' : ''}">${icon(ico, { size: 28 })}</div>
        <p class="confirm-body">${body}</p>
        <div class="btn-row stack">
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-block press" data-yes>${esc(confirm)}</button>
          <button type="button" class="btn btn-ghost btn-block press" data-no>${esc(cancel)}</button>
        </div>`,
      onMount(b, api) {
        b.querySelector('[data-yes]').onclick = () => { answered = true; resolve(true); api.close('yes'); };
        b.querySelector('[data-no]').onclick = () => api.close('no');
      },
      onClose() { if (!answered) resolve(false); },
    });
  });
}
