// Motion policy + GSAP helpers. Every animation in Clutch goes through here so the
// in-app Motion setting (full / gentle / off) and prefers-reduced-motion are always honored.

const mq = matchMedia('(prefers-reduced-motion: reduce)');
let setting = 'full';
const listeners = new Set();

export const gsap = () => window.gsap || null;

export function setMotion(value) {
  setting = value || 'full';
  apply();
}
mq.addEventListener?.('change', apply);

function apply() {
  const lvl = level();
  document.documentElement.dataset.motion = lvl;
  const g = gsap();
  if (g) g.globalTimeline.timeScale(lvl === 'off' ? 50 : 1);
  listeners.forEach(fn => fn(lvl));
}

/** Effective level: OS reduce-motion caps the in-app setting at "gentle". */
export function level() {
  if (setting === 'off') return 'off';
  if (mq.matches) return 'gentle';
  return setting;
}
export const spatial = () => level() === 'full';         // 3D, parallax, tilt, breathing
export const onMotionChange = fn => (listeners.add(fn), () => listeners.delete(fn));

/** Duration scaled for the current motion level. */
export function d(sec) {
  const l = level();
  return l === 'off' ? 0 : l === 'gentle' ? sec * 0.6 : sec;
}

/** Tween wrapper that resolves even without GSAP or with motion off. */
export function to(target, vars) {
  const g = gsap();
  if (!g || level() === 'off') {
    if (g) g.set(target, { ...vars, duration: 0 });
    vars.onComplete?.();
    return Promise.resolve();
  }
  return new Promise(res => g.to(target, { ...vars, duration: d(vars.duration ?? 0.4), onComplete() { vars.onComplete?.(); res(); } }));
}
export function fromTo(target, from, vars) {
  const g = gsap();
  if (!g || level() === 'off') { if (g) g.set(target, vars); vars.onComplete?.(); return Promise.resolve(); }
  return new Promise(res => g.fromTo(target, from, { ...vars, duration: d(vars.duration ?? 0.4), onComplete() { vars.onComplete?.(); res(); } }));
}

/** Spring press feedback on anything with .press (delegated, one listener for the app). */
export function installPress(root = document) {
  const g = gsap();
  let active = null;
  const release = () => {
    if (!active) return;
    const el = active; active = null;
    if (g && level() !== 'off') g.to(el, { scale: 1, duration: d(0.55), ease: 'elastic.out(1, 0.45)' });
    else el.style.transform = '';
  };
  root.addEventListener('pointerdown', e => {
    const el = e.target.closest('.press');
    if (!el || el.disabled) return;
    active = el;
    if (g && level() !== 'off') g.to(el, { scale: el.dataset.pressScale ? +el.dataset.pressScale : 0.965, duration: 0.12, ease: 'power2.out' });
  }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave', 'dragstart'].forEach(t => root.addEventListener(t, release, { passive: true, capture: t === 'pointerleave' }));
  window.addEventListener('blur', release);
}

/** Cross-fade + slide between two tab screens. dir: 1 forward, -1 back. */
export function swapScreens(outEl, inEl, dir = 1) {
  const g = gsap();
  if (outEl) outEl.hidden = true;
  inEl.hidden = false;
  if (!g || level() === 'off') return;
  const dx = level() === 'full' ? 28 * dir : 0;
  g.killTweensOf(inEl);
  g.fromTo(inEl, { opacity: 0, x: dx, filter: level() === 'full' ? 'blur(6px)' : 'none' },
    { opacity: 1, x: 0, filter: 'blur(0px)', duration: d(0.42), ease: 'power3.out', clearProps: 'transform,filter,opacity' });
}

/** Stagger children in when they first appear (used sparingly: answer reveal, sheet content). */
export function stagger(els, { y = 14, delay = 0, each = 0.045 } = {}) {
  const g = gsap();
  if (!g || level() === 'off' || !els.length) return;
  g.fromTo(els, { opacity: 0, y: level() === 'full' ? y : 0 }, { opacity: 1, y: 0, duration: d(0.5), ease: 'power3.out', stagger: each, delay, clearProps: 'transform,opacity' });
}

/** Count a number up inside an element (money totals). */
export function countUp(el, value, format) {
  const g = gsap();
  if (!g || level() === 'off') { el.textContent = format(value); return; }
  const o = { v: 0 };
  g.to(o, { v: value, duration: d(0.9), ease: 'power2.out', onUpdate: () => { el.textContent = format(o.v); } });
}
