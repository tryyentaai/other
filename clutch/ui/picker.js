// "Tap the cards you have" — visual card grid with search and issuer chips.
// Shared by onboarding and Wallet › Add a card.
import { icon } from './icons.js';
import { esc, debounce, haptic } from './dom.js';
import { cardArt } from './cardart.js';
import { searchCards, allCards } from '../engine/catalog.js';
import { money } from './common.js';

const PAGE = 40;

export function mountPicker(el, { state, selected = new Set(), exclude = new Set(), onToggle, idPrefix = 'pk' }) {
  const cards = allCards(state).filter(c => !c.custom);
  const counts = {};
  cards.forEach(c => { if (c.issuer) counts[c.issuer] = (counts[c.issuer] || 0) + 1; });
  const issuers = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 10);
  let q = '', issuer = '', limit = PAGE;

  el.innerHTML = `
    <div class="picker-search">
      <label class="sr-only" for="${idPrefix}-q">Search for a card</label>
      <div class="ask-bar" style="min-height:56px;box-shadow:none">
        ${icon('search')}
        <input id="${idPrefix}-q" class="ask-input" type="search" inputmode="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Search: “sapphire”, “costco”, “delta”…" style="font-size:var(--t-md);height:44px">
      </div>
      <div class="chips scroll" role="group" aria-label="Filter by bank" style="margin-top:10px">
        <button type="button" class="chip press" aria-pressed="true" data-issuer="">All banks</button>
        ${issuers.map(i => `<button type="button" class="chip press" aria-pressed="false" data-issuer="${esc(i)}">${esc(i)}</button>`).join('')}
      </div>
    </div>
    <div class="picker-grid" role="group" aria-label="Cards"></div>
    <div class="picker-more" style="text-align:center"></div>`;
  const grid = el.querySelector('.picker-grid');
  const more = el.querySelector('.picker-more');
  const input = el.querySelector('input');

  function list() {
    let res = q ? searchCards(q, state).filter(c => !c.custom) : searchCards('', state).filter(c => !c.custom);
    if (issuer) res = res.filter(c => c.issuer === issuer);
    return res.filter(c => !exclude.has(c.id));
  }
  function render() {
    const res = list();
    if (!res.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">${icon('search')}<h3>No card by that name</h3><p>Try the bank’s name, or add it as a custom card later from Wallet.</p></div>`;
      more.innerHTML = '';
      return;
    }
    grid.innerHTML = res.slice(0, limit).map(c => {
      const on = selected.has(c.id);
      return `<button type="button" class="pick press" data-press-scale=".97" data-id="${esc(c.id)}" aria-pressed="${on}" >
        ${cardArt(c, { size: 'md', label: false })}
        <span class="pick-check">${icon('check')}</span>
        <span><span class="pick-name">${esc(c.short || c.name)}</span>${c.short && c.short !== c.name ? `<span class="sr-only">, ${esc(c.name)},</span>` : ''}<br>${c.discontinued ? '<span class="pick-fee">No longer offered · </span>' : ''}<span class="pick-fee">${c.annualFee ? `<span class="num">${money(c.annualFee)}</span> a year` : 'No annual fee'}</span></span>
      </button>`;
    }).join('');
    more.innerHTML = res.length > limit ? `<button type="button" class="btn btn-ghost press" data-more>Show ${Math.min(PAGE, res.length - limit)} more cards</button>` : '';
    more.querySelector('[data-more]')?.addEventListener('click', () => { limit += PAGE; render(); });
  }
  grid.addEventListener('click', e => {
    const b = e.target.closest('.pick');
    if (!b) return;
    const id = b.dataset.id;
    const on = !selected.has(id);
    if (on) selected.add(id); else selected.delete(id);
    b.setAttribute('aria-pressed', String(on));
    haptic(on ? 10 : 5);
    onToggle?.(cards.find(c => c.id === id), on, b);
  });
  el.querySelector('.chips').addEventListener('click', e => {
    const b = e.target.closest('[data-issuer]');
    if (!b) return;
    issuer = b.dataset.issuer;
    el.querySelectorAll('[data-issuer]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    limit = PAGE; render();
  });
  input.addEventListener('input', debounce(() => { q = input.value.trim(); limit = PAGE; render(); }, 90));
  render();
  return { refresh: render, focus: () => input.focus() };
}
