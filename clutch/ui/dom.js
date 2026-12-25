// Small DOM helpers shared by every screen.
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ESC[ch]);

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function frag(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
}

let liveTimer;
/** Speak to screen readers without moving focus. */
export function announce(msg, assertive = false) {
  const el = document.getElementById(assertive ? 'live-assertive' : 'live-polite');
  if (!el) return;
  el.textContent = '';
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { el.textContent = msg; }, 60);
}

export function haptic(ms = 8) {
  try { if (navigator.userActivation && !navigator.userActivation.isActive) return; navigator.vibrate?.(ms); } catch { /* not supported */ }
}

let toastTimer;
/** Bottom toast above the dock. action: { label, run } */
export function toast(msg, { action, ico = 'check', ms = 3800 } = {}) {
  const root = document.getElementById('toast');
  if (!root) return;
  clearTimeout(toastTimer);
  root.innerHTML = `<div class="toast-inner">${icon(ico, { size: 20 })}<span>${esc(msg)}</span>${action ? `<button type="button" class="toast-act">${esc(action.label)}</button>` : ''}</div>`;
  root.hidden = false;
  root.classList.remove('out');
  requestAnimationFrame(() => root.classList.add('in'));
  if (action) root.querySelector('.toast-act').onclick = () => { action.run(); hide(); };
  const hide = () => { root.classList.remove('in'); root.classList.add('out'); setTimeout(() => { root.hidden = true; }, 260); };
  toastTimer = setTimeout(hide, ms);
  announce(msg);
}

export function download(filename, data, type = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Pick a file from disk. */
export function pickFile(accept) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.style.display = 'none';
    inp.onchange = () => { resolve(inp.files?.[0] || null); inp.remove(); };
    document.body.appendChild(inp); inp.click();
  });
}

export const isDesktop = () => matchMedia('(min-width: 1024px)').matches;

export function greeting(name) {
  const hr = new Date().getHours();
  const part = hr < 5 ? 'Up late' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name}` : part;
}
