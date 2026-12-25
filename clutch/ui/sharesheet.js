// "Set up someone else": link + QR + Text it. The wallet travels in the link (#w=…), nothing is uploaded.
import { openSheet } from './sheet.js';
import { icon } from './icons.js';
import { esc, copyText, toast } from './dom.js';
import { shareUrl, qrSvg } from '../engine/share.js';
import { walletCards } from '../engine/catalog.js';
import { cardArt, cardLabel } from './cardart.js';

export function baseUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function openShareSheet(shareState, { title = 'Share this wallet', intro, onClose, after, from } = {}) {
  const url = shareUrl(shareState, baseUrl(), from != null ? { from } : {});
  const entries = walletCards(shareState);
  let qr = '';
  try { qr = qrSvg(url, 220, { dark: '#0D0C0A', light: '#FFFFFF', ecl: 'L' }); } catch (e) { console.warn('[clutch] QR failed', e); }
  const n = entries.length;
  const text = `I set up Clutch for you. It tells you which card to use at any store. Open this link on your phone, then tap Share › Add to Home Screen:`;
  return openSheet({
    title,
    onClose,
    html: `
      <p class="muted" style="margin-bottom:14px">${esc(intro || `Send this to someone and their phone opens Clutch with these ${n} card${n === 1 ? '' : 's'} already set up. No account, no bank login.`)}</p>
      <div class="chips" style="margin-bottom:14px" aria-label="Cards in this wallet">
        ${entries.slice(0, 6).map(({ card, item }) => `<span class="chip">${cardArt(card, { item, size: 'xs', label: false })}${esc(cardLabel(card, item))}</span>`).join('')}
      </div>
      ${qr ? `<div class="qr-box" role="img" aria-label="QR code for the wallet link">${qr}</div><p class="muted" style="text-align:center;font-size:var(--t-sm);margin-bottom:16px">Or point their phone’s camera at this code.</p>` : ''}
      <div class="btn-row stack">
        <button type="button" class="btn btn-primary btn-lg press" data-act="share">${icon('message')}Text it to them</button>
        <button type="button" class="btn btn-secondary press" data-act="copy">${icon('copy')}Copy link</button>
      </div>
      <div class="url-box" style="margin-top:12px"><span>${esc(url)}</span></div>
      ${after ? `<button type="button" class="btn btn-ghost btn-block press" style="margin-top:16px" data-act="after">${esc(after.label)}</button>` : ''}
    `,
    onMount(body, api) {
      body.querySelector('[data-act="share"]').onclick = async () => {
        if (navigator.share) {
          try { await navigator.share({ title: 'Clutch', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
        }
        location.href = `sms:&body=${encodeURIComponent(text + ' ' + url)}`;
      };
      body.querySelector('[data-act="copy"]').onclick = async () => {
        toast((await copyText(url)) ? 'Link copied. Paste it in a text or email.' : 'Couldn’t copy. Press and hold the link to copy it.', { ico: 'link' });
      };
      body.querySelector('[data-act="after"]')?.addEventListener('click', () => { api.close('after'); after.run(); });
    },
  });
}
