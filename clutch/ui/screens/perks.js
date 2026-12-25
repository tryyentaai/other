// Perks: the coupon book. Totals, filter by card, urgency groups, tear-off "I used it".
import { icon } from '../icons.js';
import { esc, toast, download } from '../dom.js';
import { cardArt, cardLabel } from '../cardart.js';
import { money, daysLeftLabel } from '../common.js';
import { openPerkSheet } from '../perksheet.js';
import { gsap, level, d, countUp } from '../motion.js';
import * as store from '../../engine/store.js';
import { walletCards } from '../../engine/catalog.js';
import { walletBenefits, benefitTotals, upcoming } from '../../engine/benefits.js';
import { buildICS } from '../../engine/ics.js';

const LEFT = { month: 'left this month', quarter: 'left this quarter', half: 'left this half', year: 'left this year', cardyear: 'left this card year', every4y: 'left', every5y: 'left' };
// status.key is only the period key ('2026-12'), shared by every monthly credit — make it unique per card+benefit+period.
const keyOf = x => `${x.card.id}:${x.benefit.id}:${x.key || ''}`;

export function exportCalendar(days = 365) {
  const ev = upcoming(store.get(), new Date(), days);
  if (!ev?.length) { toast('Nothing to remind you about yet. Add cards with credits or a welcome bonus first.', { ico: 'calendar' }); return; }
  download('clutch-reminders.ics', buildICS(ev, { calName: 'Clutch reminders' }), 'text/calendar');
  toast(`${ev.length} reminders ready. Open the file to add them to your calendar.`, { ico: 'calendar', ms: 5200 });
}

export function createPerks(root, ctx) {
  let filter = '';
  root.innerHTML = `
    <div class="page-head">
      <h1 class="page-title" id="t-perks" data-title="Perks">Perks</h1>
      <p class="page-sub">Credits your cards give you. Use them before they reset.</p>
    </div>
    <div data-totals></div>
    <div class="chips scroll" data-filter style="margin-top:16px" role="group" aria-label="Show perks for"></div>
    <div data-list></div>
    <div class="section" data-cal></div>`;
  const $ = s => root.querySelector(s);

  function coupon(x) {
    const b = x.benefit;
    const cash = (b.amount || 0) > 0;
    const done = cash && (x.remaining || 0) <= 0;
    const avail = x.available ?? b.amount;
    const used = Math.max(0, avail - (x.remaining || 0));
    const pct = cash ? Math.round((used / Math.max(1, avail)) * 100) : 0;
    const urgent = x.urgency === 'urgent';
    // No aria-label: the button's own visible text is its name (WCAG 2.5.3 label-in-name), plus the total for context.
    return `<button type="button" class="coupon press ${urgent && !done ? 'is-urgent' : ''} ${done ? 'is-done' : ''} ${cash ? '' : 'is-perk'}" data-press-scale=".98" data-key="${esc(keyOf(x))}">
      <span class="coupon-stub">${cash ? `<span class="amt">${money(done ? avail : x.remaining, { whole: (x.remaining || 0) % 1 === 0 })}</span><span class="per">${done ? 'used' : esc(LEFT[b.period] || 'left')}</span>${done ? '' : `<span class="sr-only"> of ${money(avail)}</span>`}` : `<span class="amt">${icon('star', { size: 26 })}</span><span class="per">perk</span>`}</span>
      <span class="coupon-body">
        <span class="coupon-title">${esc(b.name)}</span>
        <span class="coupon-card">${cardArt(x.card, { item: x.item, size: 'xs', label: false })}${esc(cardLabel(x.card, x.item))}</span>
        ${cash ? `<span class="coupon-foot">
          <span class="progress ${urgent ? 'warn' : ''}" aria-hidden="true"><i style="--v:${pct}%"></i></span>
          <span class="badge ${done ? 'good' : urgent ? 'warn' : x.urgency === 'soon' ? 'accent' : ''}">${done ? icon('check') + 'Used' : icon('clock') + esc(daysLeftLabel(x.daysLeft))}</span>
        </span>` : `<span class="row-sub" style="display:block;margin-top:6px">${esc(b.valueNote || 'Always on')}</span>`}
      </span>
      ${done ? '<span class="stamp" aria-hidden="true">USED</span>' : ''}
    </button>`;
  }

  function render() {
    const s = store.get();
    const wallet = walletCards(s);
    const all = wallet.length ? walletBenefits(s, new Date()) : [];
    const cardsWithPerks = wallet.filter(e => all.some(x => x.card.id === e.card.id));
    if (filter && !cardsWithPerks.some(e => e.card.id === filter)) filter = '';
    const list = filter ? all.filter(x => x.card.id === filter) : all;

    if (!wallet.length) {
      $('[data-totals]').innerHTML = ''; $('[data-filter]').innerHTML = ''; $('[data-cal]').innerHTML = '';
      $('[data-list]').innerHTML = `<div class="empty" style="margin-top:8px">${icon('perks')}<h3>No cards yet</h3><p>Add your cards and Clutch lists every credit they come with, like monthly dining or Uber credits, with a countdown.</p>
        <button type="button" class="btn btn-primary press" data-add>${icon('plus')}Add my cards</button></div>`;
      $('[data-add]').onclick = () => ctx.goto('wallet', { add: true });
      return;
    }
    if (!all.length) {
      $('[data-totals]').innerHTML = ''; $('[data-filter]').innerHTML = '';
      $('[data-list]').innerHTML = `<div class="empty" style="margin-top:8px">${icon('perks')}<h3>No credits on these cards</h3><p>Your cards don’t come with monthly or yearly credits. Clutch still picks the best one every time you pay.</p></div>`;
      renderCal(); return;
    }

    const tot = benefitTotals(s, new Date());
    const monthly = tot.leftThisMonth > 0;
    const left = monthly ? tot.leftThisMonth : tot.leftTotal;
    $('[data-totals]').innerHTML = `<div class="perk-totals">
      <div class="perk-total lead"><div class="k">${monthly ? 'Left to use this month' : 'Still yours to use'}</div><div class="v" data-count-left>${money(left, { whole: true })}</div>${monthly && tot.leftTotal > left ? `<div class="k" style="margin-top:6px">${money(tot.leftTotal, { whole: true })} across all credits</div>` : ''}</div>
      <div class="perk-total"><div class="k">Used this year</div><div class="v" style="font-size:var(--t-2xl);margin-top:10px">${money(tot.capturedThisYear || 0, { whole: true })}</div></div>
    </div>`;
    countUp($('[data-count-left]'), left, v => money(Math.round(v), { whole: true }));

    $('[data-filter]').innerHTML = cardsWithPerks.length > 1 ? `<button type="button" class="chip press" aria-pressed="${!filter}" data-f="">All cards</button>` +
      cardsWithPerks.map(({ card, item }) => `<button type="button" class="chip press" aria-pressed="${filter === card.id}" data-f="${esc(card.id)}">${cardArt(card, { item, size: 'xs', label: false })}${esc(cardLabel(card, item))}</button>`).join('') : '';

    const groups = [
      { t: 'Use soon', ico: 'clock', items: list.filter(x => (x.benefit.amount || 0) > 0 && (x.remaining || 0) > 0 && (x.urgency === 'urgent' || x.urgency === 'soon')) },
      { t: 'Ready to use', ico: 'perks', items: list.filter(x => (x.benefit.amount || 0) > 0 && (x.remaining || 0) > 0 && x.urgency !== 'urgent' && x.urgency !== 'soon') },
      { t: 'Always-on perks', ico: 'star', items: list.filter(x => !(x.benefit.amount > 0)) },
      { t: 'Used up for now', ico: 'check', items: list.filter(x => (x.benefit.amount || 0) > 0 && (x.remaining || 0) <= 0) },
    ].filter(g => g.items.length);
    $('[data-list]').innerHTML = groups.map(g => `<h2 class="perk-group-title">${icon(g.ico)}${esc(g.t)} <span class="num">${g.items.length}</span></h2>
      <div class="coupons">${g.items.map(coupon).join('')}</div>`).join('');
    renderCal();
  }

  function renderCal() {
    $('[data-cal]').innerHTML = `<div class="panel" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <span class="row-ico">${icon('calendar')}</span>
      <div class="row-main" style="min-width:180px"><div class="row-title">Get reminders in your calendar</div><div class="row-sub">A heads-up the day before each credit resets, plus fee dates and bonus deadlines.</div></div>
      <button type="button" class="btn btn-secondary press" data-ics>${icon('download')}Add to Calendar</button></div>`;
    $('[data-ics]').onclick = () => exportCalendar(365);
  }

  // tear-off animation, then re-render
  function tear(key) {
    const el = root.querySelector(`.coupon[data-key="${CSS.escape(key)}"]`);
    const g = gsap();
    if (!el || !g || level() === 'off') { render(); return; }
    const stub = el.querySelector('.coupon-stub');
    const tl = g.timeline({ onComplete: render });
    tl.to(stub, { rotate: -14, x: -18, y: 30, opacity: 0, transformOrigin: '100% 0%', duration: d(0.5), ease: 'power2.in' })
      .to(el, { scale: 0.96, opacity: 0.4, duration: d(0.25) }, '-=0.15');
  }

  root.addEventListener('click', e => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; render(); return; }
    const c = e.target.closest('.coupon');
    if (c) {
      const st = walletBenefits(store.get(), new Date()).find(x => keyOf(x) === c.dataset.key);
      if (st) openPerkSheet(st, { onUsed: () => { pendingTear = keyOf(st); } });
    }
  });
  let pendingTear = null;

  render();
  return {
    title: 'Perks',
    onState() {
      if (pendingTear && !root.hidden) { const k = pendingTear; pendingTear = null; setTimeout(() => tear(k), 320); }
      else render();
    },
  };
}
