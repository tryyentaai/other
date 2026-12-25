// Card detail sheet: plain-language earn rules, perks with progress, fee scoreboard,
// welcome-bonus tracker, category choice, rotating categories, nickname, remove.
import { openSheet, confirmSheet } from './sheet.js';
import { icon } from './icons.js';
import { esc, toast } from './dom.js';
import { cardArt, cardLabel } from './cardart.js';
import { catMeta, money, monthLabel, quarterKey, scoreboard, periodLabel, daysLeftLabel, rateToken, allCategories } from './common.js';
import * as store from '../engine/store.js';
import { getCard } from '../engine/catalog.js';
import { rateLabel } from '../engine/format.js';
import { benefitStatus, feeScoreboard } from '../engine/benefits.js';
import { ROTATING } from '../data/rotating.js';
import { choiceGroups } from '../engine/rank.js';
import { MERCHANTS } from '../data/merchants.js';
import { openPerkSheet } from './perksheet.js';

const shortMonth = ym => { const [y, m] = String(ym).split('-').map(Number); return y && m ? new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : String(ym); };
const merchantName = id => MERCHANTS.find(m => m.id === id)?.name || id;
const listJoin = arr => arr.length <= 1 ? (arr[0] || '') : arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];

function ruleWhat(rule) {
  if (rule.merchants?.length) return listJoin(rule.merchants.map(merchantName));
  if (rule.cat === 'other') return 'Everything else';
  return catMeta(rule.cat).label;
}
function ruleNotes(rule, card) {
  const out = [];
  if (rule.note) out.push(rule.note);
  if (rule.cap?.amount) {
    const per = { month: 'a month', quarter: 'a quarter', year: 'a year', cardyear: 'a card year' }[rule.cap.period] || '';
    out.push(`On up to ${money(rule.cap.amount)} ${per}${rule.after ? `, then ${rule.after}${card.program === 'CASH' ? '%' : 'x'}` : ''}`);
  }
  if (rule.requires === 'prime') out.push('Needs a Prime membership');
  if (rule.requires === 'apple_pay') out.push('When you pay with Apple Pay');
  if (rule.via === 'portal') out.push(rule.portal ? `Only when you buy through ${rule.portal}` : 'Only when you book through the card’s travel site');
  return out;
}

function earnRows(card) {
  const rules = [...(card.earn || [])].sort((a, b) => (a.cat === 'other') - (b.cat === 'other') || (b.rate - a.rate));
  return rules.map(r => {
    const label = rateLabel(r.rate, card.program);
    const tok = rateToken(label);
    const unit = label.slice(label.indexOf(tok) + tok.length).trim();
    return `<div class="earn"><div class="earn-rate">${esc(tok)}<small>${esc(unit)}</small></div>
      <div><div class="earn-what">${esc(ruleWhat(r))}</div>${ruleNotes(r, card).map(n => `<div class="earn-note">${esc(n)}</div>`).join('')}</div></div>`;
  }).join('');
}

export function openCardSheet(cardId, ctx = {}) {
  const now = new Date();
  const q = quarterKey(now);
  let sheetApi;

  const cur = () => {
    const s = store.get();
    const item = s.wallet.find(w => w.cardId === cardId);
    return { s, item, card: getCard(cardId, s) };
  };
  const { card: card0, item: item0 } = cur();
  if (!card0) { toast('That card isn’t in the catalog anymore.', { ico: 'info' }); return; }
  const inWallet = !!item0;

  const patch = fn => store.update(d => { const it = d.wallet.find(w => w.cardId === cardId); if (it) fn(it, d); });

  const sections = {
    top() {
      const { card, item } = cur();
      return `<div class="sheet-hero">${cardArt(card, { item, size: 'xl', tilt: true })}</div>
        <p style="text-align:center;color:var(--text-2);font-size:var(--t-sm)">${esc(card.name)}${card.issuer && !card.custom && !card.name.includes(card.issuer) ? ` from ${esc(card.issuer)}` : ''}</p>
        ${card.discontinued ? '<p style="text-align:center;margin-top:8px"><span class="badge warn">' + icon('info') + 'No longer offered to new applicants</span></p>' : ''}
        <div class="kv">
          <div><div class="k">Yearly fee</div><div class="v">${card.annualFee ? money(card.annualFee) : '$0'}</div></div>
          <div><div class="k">Abroad fee</div><div class="v">${card.foreignFee ? card.foreignFee + '%' : 'None'}</div></div>
          <div><div class="k">Checked</div><div class="v">${card.verified ? esc(shortMonth(card.verified)) : 'You set'}</div></div>
        </div>`;
    },
    earn() {
      const { card, item } = cur();
      const unitOf = r => card.program === 'CASH' ? `${r}%` : `${r}x`;
      const extra = choiceGroups(card, item).map(g => {
        const picked = (g.current || []).map(c => catMeta(c).short);
        const cap = g.cap?.amount ? `On up to ${money(g.cap.amount)} ${({ month: 'a month', quarter: 'a quarter', year: 'a year' })[g.cap.period] || ''}` : '';
        return `<div class="earn"><div class="earn-rate">${esc(unitOf(g.rate))}<small>${card.program === 'CASH' ? 'cash back' : 'points'}</small></div>
          <div><div class="earn-what">${g.type === 'top' ? 'Your top category each month' : 'Category you choose'}${picked.length ? `: ${esc(listJoin(picked))}` : ''}</div>
          <div class="earn-note">${picked.length ? '' : 'Pick it below. '}${esc(cap)}</div></div></div>`;
      }).join('');
      return `<h3>${icon('sparkle')}What it earns</h3><div class="earn-list">${extra}${earnRows(card)}</div>`;
    },
    choose() {
      const { card, item } = cur();
      if (!inWallet) return '';
      const groups = choiceGroups(card, item);
      if (!groups.length) return '';
      return groups.map(g => {
        const isTop = g.type === 'top';
        const multi = g.picks > 1;
        const current = g.current || [];
        const unit = card.program === 'CASH' ? `${g.rate}%` : `${g.rate}x`;
        return `<div class="choose-group" style="margin-bottom:14px"><h3>${icon('edit')}${isTop ? 'Your top category' : groups.length > 1 ? `Bonus category ${g.index + 1}` : 'Your bonus category'}</h3>
        <p class="muted" style="font-size:var(--t-sm);margin-bottom:10px">${isTop
          ? `Earns ${unit} on whichever of these you spend the most on each month. Pick the one you use most so Clutch can plan around it.`
          : `You choose ${multi ? `${g.picks} categories` : 'one category'} for ${unit} with the bank. Pick the same ${multi ? 'ones' : 'one'} here.`}${current.length ? '' : ' <b>Not set yet.</b>'}</p>
        <div class="chips" role="${multi ? 'group' : 'radiogroup'}" aria-label="${isTop ? 'Top category' : 'Bonus category'}">
          ${g.options.map(o => { const on = current.includes(o); return `<button type="button" class="chip press" role="${multi ? 'button' : 'radio'}" ${multi ? `aria-pressed="${on}"` : `aria-checked="${on}" aria-pressed="${on}"`} data-choice="${esc(o)}" data-group="${g.index}" data-picks="${g.picks}">${icon(catMeta(o).icon)}${esc(catMeta(o).short)}</button>`; }).join('')}
        </div></div>`;
      }).join('');
    },
    rotating() {
      const { card, item } = cur();
      if (!card.rotating || !inWallet) return '';
      const rot = ROTATING[card.rotating];
      if (!rot) return '';
      const qd = rot.quarters?.[q];
      const override = item?.rotatingOverride?.[q];
      const cats = override || (qd?.known ? qd.cats : null);
      const label = override ? listJoin(override.map(c => catMeta(c).label)) : (qd?.known ? (qd.label || listJoin((qd.cats || []).map(c => catMeta(c).label))) : '');
      return `<h3>${icon('sparkle')}This quarter’s ${rot.rate || 5}% categories</h3>
        ${cats ? `<p class="note limited">${icon('sparkle')}<span><b>${esc(label)}</b>${rot.activation ? ' — remember to activate it in your bank’s app each quarter.' : ''}</span></p>`
          : `<p class="note limited">${icon('info')}<span>The bank hasn’t announced this quarter’s categories yet, so Clutch is using the regular rate. When you know them, set them here.</span></p>`}
        ${rot.activation && cats ? (() => { const a = item?.activated?.[q]; const by = qd?.activateBy ? new Date(qd.activateBy + 'T12:00:00') : null; return `<div style="margin-top:12px"><p class="muted" style="margin:0 0 8px">Did you activate it in the ${esc(card.issuer || 'bank')} app${by ? ` (deadline ${by.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})` : ''}?</p>
          <div class="chips" role="group" aria-label="Activated this quarter's bonus?">
            <button type="button" class="chip press" aria-pressed="${a === true}" data-activated="yes">${icon('check')}Yes, it’s on</button>
            <button type="button" class="chip press" aria-pressed="${a === false}" data-activated="no">Not yet</button>
          </div></div>`; })() : ''}
        <div class="rot-edit" hidden style="margin-top:12px">
          <div class="chips" role="group" aria-label="Pick this quarter's categories">
            ${allCategories().filter(c => c.id !== 'other').map(c => `<button type="button" class="chip press" aria-pressed="${(cats || []).includes(c.id)}" data-rot="${c.id}">${icon(catMeta(c.id).icon)}${esc(c.label)}</button>`).join('')}
          </div>
          <button type="button" class="btn btn-primary btn-block press" style="margin-top:12px" data-act="rot-save">Save categories</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm press" style="margin-top:10px" data-act="rot-open">${cats ? 'Change them' : 'Set them'}</button>`;
    },
    perks() {
      const { s, card, item } = cur();
      if (!card.benefits?.length) return '';
      const rows = card.benefits.map(b => {
        const st = inWallet ? benefitStatus(b, item, s, now) : null;
        const cash = (b.amount || 0) > 0;
        const used = st ? Math.max(0, (st.available ?? b.amount) - (st.remaining ?? 0)) : 0;
        const pct = cash && st ? Math.round((used / Math.max(1, st.available ?? b.amount)) * 100) : 0;
        return `<button type="button" class="row press" data-perk="${esc(b.id)}" ${!inWallet ? 'disabled' : ''}>
          <span class="row-ico">${icon(cash ? 'perks' : 'star')}</span>
          <span class="row-main"><span class="row-title">${esc(b.name)}</span>
            <span class="row-sub">${cash ? `${money(b.amount)} ${esc(periodLabel(b.period))}${st ? ` · ${money(st.remaining)} left` : ''}` : esc(b.valueNote || 'Included')}</span>
            ${cash && st ? `<span class="progress" style="margin-top:8px;display:block" role="img" aria-label="${pct}% used"><i style="--v:${pct}%"></i></span>` : ''}
          </span>
          <span class="row-end">${icon('chevron-right')}</span></button>`;
      }).join('');
      return `<h3>${icon('perks')}Perks and credits</h3><div class="list">${rows}</div>`;
    },
    fee() {
      const { s, card } = cur();
      if (!card.annualFee || !inWallet) return '';
      const { rows } = scoreboard(feeScoreboard(s, now.getFullYear()));
      const r = rows.find(x => (x.card?.id || x.cardId) === card.id);
      if (!r) return '';
      const pct = Math.min(100, Math.round((r.captured / Math.max(1, r.fee)) * 100));
      const ahead = r.net >= 0;
      return `<h3>${icon('insights')}Is it worth the fee?</h3>
        <div class="bonus-box"><div class="bonus-nums"><span>Credits used this year</span><span class="num">${money(r.captured)} <span class="muted">of ${money(r.fee)}</span></span></div>
        <div class="progress ${ahead ? '' : 'accent'}" role="img" aria-label="${pct}% of the fee earned back"><i style="--v:${pct}%"></i></div>
        <p style="margin-top:10px;font-size:var(--t-sm)" class="${ahead ? '' : 'muted'}">${ahead ? `You’re <b style="color:var(--good)">${money(r.net)} ahead</b> on this card’s fee from credits alone.` : `Use ${money(-r.net)} more in credits to cover the fee. Points you earn are on top of this.`}</p></div>`;
    },
    bonus() {
      const { item } = cur();
      if (!inWallet) return '';
      const b = item?.bonus;
      if (!b) return `<h3>${icon('gift')}Welcome bonus</h3><p class="muted" style="font-size:var(--t-sm);margin-bottom:10px">Just opened this card? Track the spending you need to get the sign-up bonus.</p>
        <button type="button" class="btn btn-secondary press" data-act="bonus-edit">${icon('plus')}Track a welcome bonus</button>${bonusForm(null)}`;
      const spent = +b.spent || 0, need = +b.spend || 0;
      const pct = need ? Math.min(100, Math.round((spent / need) * 100)) : 0;
      const days = b.by ? Math.ceil((new Date(b.by + 'T23:59:59') - now) / 86400000) : null;
      return `<h3>${icon('gift')}Welcome bonus</h3>
        <div class="bonus-box">
          <div class="bonus-nums"><span class="num">${money(spent)} <span class="muted">of ${money(need)}</span></span><span class="badge ${days != null && days <= 14 ? 'warn' : 'accent'}">${icon('clock')}${days != null ? esc(daysLeftLabel(days)) : 'No deadline'}</span></div>
          <div class="progress accent" role="img" aria-label="${pct}% of the spending goal"><i style="--v:${pct}%"></i></div>
          <p style="margin-top:10px;font-size:var(--t-sm)">${spent >= need ? `Goal reached. ${b.reward ? `Your ${esc(b.reward)} should post after the statement closes.` : ''}` : `Spend ${money(need - spent)} more${b.by ? ` by ${new Date(b.by + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}` : ''}${b.reward ? ` to get ${esc(b.reward)}` : ''}.`}</p>
          <div class="btn-row" style="margin-top:12px"><button type="button" class="btn btn-secondary btn-sm press" data-act="bonus-edit">Update</button></div>
        </div>${bonusForm(b)}`;
    },
    personal() {
      const { item } = cur();
      if (!inWallet) return '';
      return `<h3>${icon('edit')}Make it yours</h3>
        <div class="form-grid">
          <label class="field full"><span>Nickname (shows in answers)</span><input class="input" data-field="nickname" maxlength="24" value="${esc(item?.nickname || '')}" placeholder="e.g. Gold card, Mom’s Visa"></label>
          <label class="field full"><span>Month you opened it (for yearly credits and fee reminders)</span><input class="input" type="month" data-field="openedAt" value="${esc(item?.openedAt || '')}"></label>
        </div>`;
    },
    danger() {
      if (!inWallet) return `<button type="button" class="btn btn-primary btn-block btn-lg press" data-act="add">${icon('plus')}Add to my wallet</button>`;
      return `<button type="button" class="btn btn-ghost btn-block press" data-act="remove" style="color:var(--warn)">${icon('trash')}Remove from wallet</button>`;
    },
  };

  function bonusForm(b) {
    return `<form class="bonus-form" hidden style="margin-top:12px">
      <div class="form-grid">
        <label class="field"><span>Spend needed</span><div class="input-money"><input class="input" name="spend" type="number" inputmode="decimal" min="0" value="${b?.spend ?? ''}" placeholder="4000" required></div></label>
        <label class="field"><span>Spent so far</span><div class="input-money"><input class="input" name="spent" type="number" inputmode="decimal" min="0" value="${b?.spent ?? ''}" placeholder="0"></div></label>
        <label class="field"><span>Deadline</span><input class="input" name="by" type="date" value="${esc(b?.by || '')}"></label>
        <label class="field"><span>Bonus</span><input class="input" name="reward" value="${esc(b?.reward || '')}" placeholder="60,000 points"></label>
      </div>
      <div class="btn-row" style="margin-top:12px">
        <button type="submit" class="btn btn-primary press">Save</button>
        ${b ? '<button type="button" class="btn btn-ghost press" data-act="bonus-clear">Stop tracking</button>' : ''}
      </div></form>`;
  }

  const order = ['top', 'earn', 'choose', 'rotating', 'perks', 'fee', 'bonus', 'personal', 'danger'];
  function render(body, force = false) {
    for (const k of order) {
      const el = body.querySelector(`[data-sec="${k}"]`);
      if (!el) continue;
      if (!force && el.contains(document.activeElement) && document.activeElement !== document.body) continue;
      if (!force && el.querySelector('.bonus-form:not([hidden]), .rot-edit:not([hidden])')) continue;
      const html = sections[k]();
      el.innerHTML = html;
      el.hidden = !html;
    }
  }

  sheetApi = openSheet({
    title: cardLabel(card0, item0),
    html: order.map(k => `<div data-sec="${k}" class="${k === 'top' ? '' : 'sheet-section'}"></div>`).join(''),
    onMount(body, api) {
      render(body, true);
      const unsub = store.subscribe(() => {
        const { card, item } = cur();
        if (inWallet && !item) { api.close('removed'); return; }
        api.setTitle(cardLabel(card, item));
        render(body);
      });
      api._unsub = unsub;

      body.addEventListener('click', async e => {
        const t = e.target.closest('[data-act],[data-choice],[data-perk],[data-rot],[data-activated]');
        if (!t) return;
        if (t.dataset.choice) {
          const gi = +t.dataset.group, picks = +t.dataset.picks || 1, val = t.dataset.choice;
          patch(it => {
            const g = choiceGroups(getCard(cardId, store.get()), it).find(x => x.index === gi);
            let cur = [...(g?.current || [])];
            if (picks > 1) { cur = cur.includes(val) ? cur.filter(x => x !== val) : [...cur, val].slice(-picks); }
            else cur = [val];
            it.choices = Array.isArray(it.choices) ? [...it.choices] : [];
            it.choices[gi] = picks > 1 ? cur : cur[0];
            if (gi === 0) delete it.choice;
          });
          render(body, true);
          toast(`Saved. Clutch will count ${catMeta(val).short.toLowerCase()} at the bonus rate.`);
          return;
        }
        if (t.dataset.activated) {
          const on = t.dataset.activated === 'yes';
          patch(it => { it.activated = { ...(it.activated || {}), [q]: on }; });
          render(body, true);
          toast(on ? 'Nice. Clutch will count the 5% bonus this quarter.' : 'Got it. Clutch will use the regular rate until you activate.');
          return;
        }
        if (t.dataset.rot) { t.setAttribute('aria-pressed', String(t.getAttribute('aria-pressed') !== 'true')); return; }
        if (t.dataset.perk) {
          const { s, card, item } = cur();
          const b = card.benefits.find(x => x.id === t.dataset.perk);
          if (b) openPerkSheet(benefitStatus(b, item, s, new Date()), { onUsed: () => render(body, true) });
          return;
        }
        switch (t.dataset.act) {
          case 'rot-open': { const box = body.querySelector('.rot-edit'); box.hidden = !box.hidden; break; }
          case 'rot-save': {
            const picked = [...body.querySelectorAll('[data-rot][aria-pressed="true"]')].map(b => b.dataset.rot);
            patch(it => { it.rotatingOverride = { ...(it.rotatingOverride || {}), [q]: picked }; });
            body.querySelector('.rot-edit').hidden = true; render(body, true);
            toast(picked.length ? 'Got it. Clutch will use those this quarter.' : 'Cleared. Using the regular rate.');
            break;
          }
          case 'bonus-edit': { const f = body.querySelector('.bonus-form'); f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input').focus(); break; }
          case 'bonus-clear': patch(it => { delete it.bonus; }); render(body, true); break;
          case 'add': ctx.addCards?.([cardId]); api.close('added'); break;
          case 'remove': {
            const { card, item } = cur();
            if (await confirmSheet({ title: `Remove ${cardLabel(card, item)}?`, body: 'Clutch will stop suggesting it. Your perk history for this card is kept in case you add it back.', confirm: 'Remove card', danger: true, ico: 'trash' })) {
              store.update(d => { d.wallet = d.wallet.filter(w => w.cardId !== cardId); });
              toast(`${cardLabel(card, item)} removed`);
            }
            break;
          }
        }
      });
      body.addEventListener('submit', e => {
        const f = e.target.closest('.bonus-form');
        if (!f) return;
        e.preventDefault();
        const fd = new FormData(f);
        patch(it => { it.bonus = { spend: +fd.get('spend') || 0, spent: +fd.get('spent') || 0, by: fd.get('by') || '', reward: String(fd.get('reward') || '').trim() }; });
        f.hidden = true; render(body, true); toast('Welcome bonus saved');
      });
      body.addEventListener('change', e => {
        const f = e.target.dataset.field;
        if (!f) return;
        const v = e.target.value.trim();
        patch(it => { if (v) it[f] = v; else delete it[f]; });
        if (f === 'nickname') toast(v ? `Saved. Answers will say “${v}”.` : 'Nickname cleared');
      });
    },
    onClose() { sheetApi?._unsub?.(); },
  });
  return sheetApi;
}
