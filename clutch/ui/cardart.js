// Card art — original, logo-free card faces drawn from each card's `art` gradient.
// DOM/CSS version (lists, sheets, wallet stack). The 3D hero draws the same design to a canvas.
import { esc } from './dom.js';
import { spatial } from './motion.js';

export const NETWORK_LABEL = { visa: 'VISA', mastercard: 'Mastercard', amex: 'AMEX', discover: 'DISCOVER' };
const DEFAULT_ART = { from: '#3a3a40', to: '#141418', ink: '#f6f0e3', finish: 'matte' };

export function artOf(card) {
  return { ...DEFAULT_ART, ...(card?.art || {}) };
}

/** Short display name: nickname wins, then short, then name. */
export function cardLabel(card, item) {
  return item?.nickname?.trim() || card?.short || card?.name || 'Card';
}

const CHIP = `<svg class="ca-chip" viewBox="0 0 40 30" aria-hidden="true"><rect x=".75" y=".75" width="38.5" height="28.5" rx="6" fill="url(#chipg)" stroke="rgba(0,0,0,.25)" stroke-width="1"/><path d="M14 1v28M26 1v28M1 10.5h13M26 10.5h13M1 19.5h13M26 19.5h13M14 15h12" stroke="rgba(60,40,10,.35)" stroke-width="1" fill="none"/></svg>`;

/**
 * @param card  catalog card
 * @param opts  { size:'xs'|'sm'|'md'|'lg'|'xl', item, tilt:bool, label:string|false, cls }
 */
export function cardArt(card, { size = 'md', item = null, tilt = false, label, cls = '', showName = true } = {}) {
  const a = artOf(card);
  const name = cardLabel(card, item);
  const aria = label === false ? 'aria-hidden="true"' : `role="img" aria-label="${esc(label || `${name} card`)}"`;
  const net = NETWORK_LABEL[card?.network] || '';
  const issuer = card?.custom ? 'Custom card' : (card?.issuer || '');
  return `<div class="cardart sz-${size} finish-${esc(a.finish)} ${cls}" ${tilt ? 'data-tilt' : ''} ${aria}
    style="--from:${esc(a.from)};--to:${esc(a.to)};--ink:${esc(a.ink)}">
    <div class="ca-face">
      <span class="ca-issuer">${esc(issuer)}</span>
      ${size === 'xs' ? '' : CHIP}
      ${showName ? `<span class="ca-name">${esc(name)}</span>` : ''}
      <span class="ca-net">${esc(net)}</span>
    </div>
    <div class="ca-sheen"></div><div class="ca-glare"></div>
  </div>`;
}

/** Shared SVG defs used by every chip (inserted once into the document). */
export function installCardDefs() {
  if (document.getElementById('cardart-defs')) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'cardart-defs';
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.innerHTML = `<defs><linearGradient id="chipg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3dfa8"/><stop offset=".5" stop-color="#c9a457"/><stop offset="1" stop-color="#e9cf8c"/></linearGradient></defs>`;
  document.body.appendChild(svg);
}

/** Pointer-tracked tilt + specular glare for any [data-tilt] card inside root (delegated). */
export function installTilt(root = document) {
  let el = null, raf = 0, px = 0, py = 0;
  const paint = () => {
    raf = 0;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (px - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (py - r.top) / r.height));
    el.style.setProperty('--rx', `${(0.5 - y) * 14}deg`);
    el.style.setProperty('--ry', `${(x - 0.5) * 18}deg`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
    el.classList.add('is-tilting');
  };
  const reset = target => {
    if (!target) return;
    target.classList.remove('is-tilting');
    target.style.setProperty('--rx', '0deg');
    target.style.setProperty('--ry', '0deg');
  };
  root.addEventListener('pointermove', e => {
    if (!spatial()) return;
    const t = e.target.closest?.('[data-tilt]');
    if (t !== el) { reset(el); el = t; }
    if (!el) return;
    px = e.clientX; py = e.clientY;
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const end = e => { if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) { reset(el); el = null; } };
  root.addEventListener('pointerout', end, { passive: true });
  root.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') { reset(el); el = null; } }, { passive: true });
  root.addEventListener('pointercancel', () => { reset(el); el = null; }, { passive: true });
}

/** Draw a card face to a 2D canvas (used by the 3D hero texture and the wallpaper). */
export function paintCardFace(ctx, card, w, h, { item = null, fontScale = 1 } = {}) {
  const a = artOf(card);
  const r = h * 0.075;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(0, 0, w, h, r) : ctx.rect(0, 0, w, h);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, a.from); g.addColorStop(1, a.to);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // soft light pool, top-left
  const rg = ctx.createRadialGradient(w * 0.18, h * 0.1, 0, w * 0.18, h * 0.1, w * 0.9);
  rg.addColorStop(0, 'rgba(255,255,255,0.22)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
  // fine engraved guilloche arcs for texture
  ctx.globalAlpha = 0.07; ctx.strokeStyle = a.ink; ctx.lineWidth = Math.max(1, w / 700);
  for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.arc(w * 1.05, h * 1.2, w * (0.35 + i * 0.045), Math.PI, Math.PI * 1.5); ctx.stroke(); }
  ctx.globalAlpha = 1;
  if (a.finish === 'metal') {
    for (let y = 0; y < h; y += 1) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.018})`; ctx.fillRect(0, y, w, 1); }
  }
  // chip
  const cw = w * 0.12, ch = cw * 0.76, cx = w * 0.085, cy = h * 0.36;
  const cg = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  cg.addColorStop(0, '#f3dfa8'); cg.addColorStop(0.5, '#c9a457'); cg.addColorStop(1, '#e9cf8c');
  ctx.fillStyle = cg; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx, cy, cw, ch, cw * 0.16) : ctx.rect(cx, cy, cw, ch); ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,10,.35)'; ctx.lineWidth = Math.max(1, w / 500);
  ctx.beginPath(); ctx.moveTo(cx + cw * 0.35, cy); ctx.lineTo(cx + cw * 0.35, cy + ch); ctx.moveTo(cx + cw * 0.65, cy); ctx.lineTo(cx + cw * 0.65, cy + ch);
  ctx.moveTo(cx, cy + ch / 2); ctx.lineTo(cx + cw, cy + ch / 2); ctx.stroke();
  // type
  ctx.fillStyle = a.ink;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `500 ${Math.round(h * 0.075 * fontScale)}px "IBM Plex Sans", system-ui, sans-serif`;
  ctx.globalAlpha = 0.78;
  ctx.fillText(card?.custom ? 'Custom card' : (card?.issuer || ''), w * 0.085, h * 0.17);
  ctx.globalAlpha = 1;
  ctx.font = `600 ${Math.round(h * 0.12 * fontScale)}px Fraunces, Georgia, serif`;
  const name = cardLabel(card, item);
  let fs = h * 0.12 * fontScale;
  while (ctx.measureText(name).width > w * 0.62 && fs > h * 0.06) { fs -= 2; ctx.font = `600 ${Math.round(fs)}px Fraunces, Georgia, serif`; }
  ctx.fillText(name, w * 0.085, h * 0.86);
  ctx.font = `700 italic ${Math.round(h * 0.085 * fontScale)}px "IBM Plex Sans", system-ui, sans-serif`;
  const net = NETWORK_LABEL[card?.network] || '';
  ctx.globalAlpha = 0.85;
  ctx.fillText(net, w * 0.915 - ctx.measureText(net).width, h * 0.86);
  ctx.restore();
}
