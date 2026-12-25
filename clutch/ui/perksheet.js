// One perk/credit: how to use it, "I used it" (full or partial), undo.
import { openSheet } from './sheet.js';
import { icon } from './icons.js';
import { esc, toast, haptic } from './dom.js';
import { cardArt, cardLabel } from './cardart.js';
import { money, periodLabel, daysLeftLabel, shortDate } from './common.js';
import * as store from '../engine/store.js';
import { markUsed } from '../engine/benefits.js';

export function applyUse(benefitId, cardId, amount) {
  const before = JSON.parse(JSON.stringify(store.get().usage || {}));
  store.update(d => {
    const r = markUsed(d, benefitId, cardId, amount, new Date());
    if (r && typeof r === 'object') d.usage = (r.usage && r.wallet) ? r.usage : r;
  });
  return () => store.update(d => { d.usage = before; });
}

/** status from benefitStatus(); onUsed(status, amount) lets the caller animate. */
export function openPerkSheet(status, { onUsed } = {}) {
  const b = status.benefit, card = status.card, item = status.item;
  const isCash = (b.amount || 0) > 0;
  const remaining = status.remaining ?? 0;
  const resetTxt = status.end ? `Resets ${shortDate(new Date(+new Date(status.end) + 86400000))}` : '';
  const left = daysLeftLabel(status.daysLeft);
  return openSheet({
    title: b.name,
    html: `
      <div class="perk-hero">
        ${isCash ? `<div class="amt num">${money(remaining)}</div>
          <p class="sub">${remaining > 0 ? `left of ${money(status.available ?? b.amount)} ${esc(periodLabel(b.period))}` : `All used ${esc(periodLabel(b.period))}. Nice.`}</p>`
          : `<div class="amt" style="font-size:var(--t-2xl);font-family:var(--f-display)">${esc(b.valueNote || 'Included with your card')}</div>`}
        <div class="chips" style="justify-content:center;margin-top:12px">
          <span class="chip">${cardArt(card, { item, size: 'xs', label: false })}${esc(cardLabel(card, item))}</span>
          ${isCash && left ? `<span class="badge ${status.urgency === 'urgent' ? 'warn' : status.urgency === 'soon' ? 'accent' : ''}">${icon('clock')}${esc(left)}</span>` : ''}
        </div>
      </div>
      ${b.how ? `<div class="sheet-section"><h3>${icon('tip')}How to use it</h3><p class="perk-how">${esc(b.how)}</p></div>` : ''}
      ${b.enroll ? `<p class="note caveat" style="margin-top:12px">${icon('alert')}<span><b>One-time setup:</b> you have to enroll or activate this benefit with the card company before it works.</span></p>` : ''}
      ${resetTxt && isCash ? `<p class="muted" style="margin-top:12px;font-size:var(--t-sm)">${esc(resetTxt)}. Clutch counts it down for you.</p>` : ''}
      ${isCash && remaining > 0 ? `
      <div class="sheet-section">
        <div class="btn-row stack">
          <button type="button" class="btn btn-primary btn-lg press" data-act="all">${icon('check')}I used all of it</button>
          <button type="button" class="btn btn-secondary press" data-act="part" aria-expanded="false" aria-controls="part-box">I used part of it</button>
        </div>
        <div id="part-box" hidden style="margin-top:14px">
          <div class="amount-chips">
            ${[5, 10, 15, 25, 50].filter(v => v < remaining).slice(0, 4).map(v => `<button type="button" class="chip press" data-amt="${v}">${money(v)}</button>`).join('')}
          </div>
          <label class="field"><span>Amount used</span>
            <div class="input-money"><input class="input" type="number" inputmode="decimal" min="0" step="0.01" max="${remaining}" placeholder="0.00" data-amt-input></div></label>
          <button type="button" class="btn btn-primary btn-block press" style="margin-top:12px" data-act="save-part">Save</button>
        </div>
      </div>` : ''}`,
    onMount(body, api) {
      const commit = amount => {
        onUsed?.(status, amount);
        const undo = applyUse(b.id, card.id, amount);
        haptic(16);
        api.close('used');
        toast(amount == null ? `${b.name} marked as used` : `${money(amount)} of ${b.name} marked as used`, { action: { label: 'Undo', run: undo } });
      };
      body.querySelector('[data-act="all"]')?.addEventListener('click', () => commit(null));
      const part = body.querySelector('[data-act="part"]');
      const box = body.querySelector('#part-box');
      part?.addEventListener('click', () => { box.hidden = !box.hidden; part.setAttribute('aria-expanded', String(!box.hidden)); if (!box.hidden) body.querySelector('[data-amt-input]').focus(); });
      body.querySelectorAll('[data-amt]').forEach(c => c.onclick = () => commit(+c.dataset.amt));
      body.querySelector('[data-act="save-part"]')?.addEventListener('click', () => {
        const v = parseFloat(body.querySelector('[data-amt-input]').value);
        if (!(v > 0)) { toast('Type how much you used, like 12.50', { ico: 'info' }); return; }
        commit(Math.min(v, remaining) >= remaining ? null : v);
      });
    },
  });
}
