// Lock-screen cheat-sheet wallpaper: 1179×2556 PNG (iPhone 15/16 Pro native) in Midnight Vault style.
const HUE = { dining:'#FF8A4C', groceries:'#3DF0A6', gas:'#FFC93C', ev_charging:'#7CF0E0', travel:'#62B2FF', flights:'#62B2FF', hotels:'#A592FF', car_rental:'#6FD0FF', transit:'#63D3FF', rideshare:'#FF6FB5', streaming:'#FF5C9E', drugstores:'#4FE0C8', online_retail:'#FFB347', wholesale:'#7FA6FF', home_improvement:'#FF9F5A', entertainment:'#E07BFF', phone_internet:'#6EC1FF', utilities:'#FFD166', department_stores:'#F78CC4', fitness:'#9BF06E', other:'#F4C85A' };
// The top ~40% stays empty so the iOS clock and widgets sit on clean background.
import { drawIcon } from './icons.js';
import { artOf } from './cardart.js';

export const WP_W = 1179, WP_H = 2556;

async function fontsReady() {
  try {
    await Promise.all([
      document.fonts.load('600 72px Fraunces'),
      document.fonts.load('500 40px "IBM Plex Sans"'),
      document.fonts.load('600 36px "IBM Plex Mono"'),
    ]);
  } catch { /* system fallbacks are fine */ }
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
}

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 2 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

/**
 * rows: [{ icon, label, cardName, rate, card }]
 * opts: { title, footnote }
 */
export async function renderWallpaper(rows, { title = 'Which card?', footnote = '' } = {}) {
  await fontsReady();
  const cv = document.createElement('canvas');
  cv.width = WP_W; cv.height = WP_H;
  const ctx = cv.getContext('2d');

  // ground
  ctx.fillStyle = '#0D0C0A'; ctx.fillRect(0, 0, WP_W, WP_H);
  const g1 = ctx.createRadialGradient(WP_W * 0.82, WP_H * 0.08, 0, WP_W * 0.82, WP_H * 0.08, WP_W * 1.1);
  g1.addColorStop(0, 'rgba(232,199,126,0.20)'); g1.addColorStop(1, 'rgba(232,199,126,0)');
  ctx.fillStyle = g1; ctx.fillRect(0, 0, WP_W, WP_H);
  const g2 = ctx.createRadialGradient(WP_W * 0.1, WP_H * 0.95, 0, WP_W * 0.1, WP_H * 0.95, WP_W * 0.9);
  g2.addColorStop(0, 'rgba(92,225,162,0.08)'); g2.addColorStop(1, 'rgba(92,225,162,0)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, WP_W, WP_H);
  // brushed grain
  for (let y = 0; y < WP_H; y += 3) { ctx.fillStyle = `rgba(246,240,227,${Math.random() * 0.012})`; ctx.fillRect(0, y, WP_W, 1); }
  // monogram watermark behind the clock
  ctx.save(); ctx.globalAlpha = 0.05; ctx.translate(WP_W / 2, 760);
  rrect(ctx, -330, -210, 660, 420, 60); ctx.fillStyle = '#F4C85A'; ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.arc(330, 0, 150, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const n = Math.min(rows.length, 10);
  const rowH = 96;
  const headH = 170;
  const panelH = headH + n * rowH + 50;
  const px = 64, pw = WP_W - px * 2;
  const py = Math.min(1120, 2260 - panelH);

  // panel
  rrect(ctx, px, py, pw, panelH, 56);
  ctx.fillStyle = 'rgba(22,20,15,0.86)'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(232,199,126,0.22)'; ctx.stroke();

  // head
  const ix = px + 56;
  ctx.fillStyle = '#F6F0E3';
  ctx.font = '600 72px Fraunces, Georgia, serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, ix, py + 108);
  ctx.fillStyle = '#B4AB9B';
  ctx.font = '400 34px "IBM Plex Sans", system-ui, sans-serif';
  ctx.fillText(footnote || 'Your Clutch cheat sheet', ix, py + 152);
  // mini monogram, top right
  ctx.save(); ctx.translate(px + pw - 56 - 70, py + 66);
  rrect(ctx, 0, 0, 70, 46, 9); ctx.fillStyle = '#F4C85A'; ctx.fill();
  ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(70, 23, 16, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over'; ctx.beginPath(); ctx.arc(70, 23, 7, 0, Math.PI * 2); ctx.fillStyle = '#F4C85A'; ctx.fill();
  ctx.restore();

  // rows
  let y = py + headH + 20;
  rows.slice(0, n).forEach((r, i) => {
    if (i > 0) { ctx.fillStyle = 'rgba(246,240,227,0.08)'; ctx.fillRect(ix, y - 2, pw - 112, 2); }
    const cy = y + rowH / 2;
    drawIcon(ctx, r.icon, ix, cy - 24, 48, HUE[r.category] || HUE[r.icon] || '#F4C85A', 1.75);
    ctx.fillStyle = '#F6F0E3';
    // shrink long labels ("Online shopping", "Warehouse clubs") before resorting to an ellipsis
    let fs = 38;
    do { ctx.font = `500 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; } while (ctx.measureText(r.label).width > 290 && --fs > 28);
    ctx.fillText(fit(ctx, r.label, 290), ix + 70, cy + 13);
    // mini card swatch
    const a = artOf(r.card);
    const sx = ix + 372, sw = 72, sh = 46;
    rrect(ctx, sx, cy - sh / 2, sw, sh, 8);
    const sg = ctx.createLinearGradient(sx, cy - sh / 2, sx + sw, cy + sh / 2);
    sg.addColorStop(0, a.from); sg.addColorStop(1, a.to);
    ctx.fillStyle = sg; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke();
    ctx.fillStyle = '#F6F0E3';
    ctx.font = '500 36px "IBM Plex Sans", system-ui, sans-serif';
    const rateW = 90;
    ctx.fillText(fit(ctx, r.cardName, pw - 112 - 372 - sw - 40 - rateW), sx + sw + 20, cy + 13);
    ctx.fillStyle = '#5CE1A2';
    ctx.font = '600 36px "IBM Plex Mono", ui-monospace, monospace';
    const rt = fit(ctx, r.rate, rateW);
    ctx.fillText(rt, px + pw - 56 - ctx.measureText(rt).width, cy + 13);
    y += rowH;
  });

  return cv;
}

export const canvasToBlob = cv => new Promise(res => cv.toBlob(b => res(b), 'image/png'));
