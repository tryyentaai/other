// The answer: big winning card, one-line verdict, why, caveats, tips, runner-ups.
// Used inside the Pay sheet (phone) and the answer pane (desktop).
import { icon } from './icons.js';
import { esc, announce } from './dom.js';
import { cardArt, cardLabel } from './cardart.js';
import { catMeta, money, cents, remainingLine, allCategories } from './common.js';
import { stagger, fromTo, spatial } from './motion.js';

const listJoin = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
function pill(headline = '') {
  const m = String(headline).match(/^\s*([\d.]+\s*[x%])\s*(.*)$/i);
  return m ? `<b class="num">${esc(m[1])}</b> ${esc(m[2])}` : esc(headline);
}
/** The verdict already says "Use your X." — drop the echo at the start of the why sentence. */
function tidyWhy(why, name) {
  let t = String(why).replace(/^Use your [^—–]+?\s*[—–-]\s*/i, '').replace(/\s*That['’]s about \$[\d,.]+ back on this purchase\.?$/i, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const EVERYDAY = ['dining', 'groceries', 'gas', 'travel', 'online_retail', 'drugstores', 'streaming', 'wholesale', 'entertainment', 'other'];

/**
 * renderAnswer(el, { query, resolution, results }, { onAsk(text), onPick(resolution), onAddCards(), onOpenCard(id) })
 */
export function renderAnswer(el, { query = '', resolution = {}, results = [] }, handlers = {}) {
  const meta = catMeta(resolution.category);
  const where = resolution.label || meta.label;

  if (!results.length) {
    el.innerHTML = `<div class="empty">${icon('wallet')}<h3>Add your cards first</h3>
      <p>Tell Clutch which cards are in your wallet and it will pick the best one every time.</p>
      <button type="button" class="btn btn-primary press" data-act="add">${icon('plus')}Add my cards</button></div>`;
    el.querySelector('[data-act="add"]').onclick = () => handlers.onAddCards?.();
    announce('Add your cards first so Clutch can pick one.');
    return;
  }

  if (resolution.kind === 'unknown' && (resolution.confidence ?? 0) < 0.35) {
    const cats = EVERYDAY.map(catMeta);
    el.innerHTML = `<div class="answer">
      <div class="answer-top"><p class="answer-kicker">${icon('search', { size: 16 })} “${esc(query)}”</p>
      <h2 class="answer-head" tabindex="-1">What kind of place is it?</h2>
      <p class="muted">Pick the closest match and Clutch will choose your card.</p></div>
      <div class="chips" style="justify-content:center;margin-top:16px">
        ${cats.map(c => `<button type="button" class="chip press" data-hue="${c.id}" data-cat="${c.id}">${icon(c.icon)}${esc(c.label)}</button>`).join('')}
      </div></div>`;
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => handlers.onPick?.({ kind: 'category', category: b.dataset.cat, label: catMeta(b.dataset.cat).label, amount: resolution.amount }));
    announce(`Not sure what ${query} is. Pick a type of place.`);
    el.querySelector('.answer-head')?.focus({ preventScroll: true });
    return;
  }

  const usable = results.filter(r => !r.excluded);
  const blocked = results.filter(r => r.excluded);
  if (!usable.length) {
    el.innerHTML = `<div class="answer"><div class="answer-top">
      <p class="answer-kicker">${icon(meta.icon, { size: 16 })}<span>At <b>${esc(where)}</b></span></p>
      <h2 class="answer-head" tabindex="-1">None of your cards work here.</h2></div>
      <div class="notes">${[...new Set(blocked.flatMap(r => r.caveats || []))].map(c => `<p class="note caveat">${icon('alert')}<span>${esc(c)}</span></p>`).join('')}</div>
      <p class="muted" style="text-align:center;margin-top:16px">Pay with a debit card or cash, or add a card that works here.</p></div>`;
    announce(`None of your cards work at ${where}. ${blocked[0]?.caveats?.[0] || ''}`);
    el.querySelector('.answer-head')?.focus({ preventScroll: true });
    return;
  }
  const best = usable[0];
  const name = cardLabel(best.card, best.item);
  const amount = resolution.amount;
  const valueLine = amount && best.value != null
    ? `About <b class="num">${money(best.value)}</b> back on ${money(amount)}`
    : `About <b class="num">${cents(best.centsPerDollar)}</b> back per $1`;
  const notes = [];
  if (best.benefitHit) notes.push({ k: 'hit', ico: 'perks', html: esc(best.benefitHit.text ? best.benefitHit.text + '.' : remainingLine(best.benefitHit)) });
  if (best.needsSetup) notes.push({ k: 'limited', ico: 'sparkle', html: `${best.needsSetup.type === 'rotating' ? 'This quarter’s bonus categories aren’t set yet.' : best.needsSetup.type === 'activate' ? 'Did you activate this quarter’s bonus? Tell Clutch and it will count it.' : 'Tell Clutch which bonus category you picked for this card.'} <button type="button" class="link-btn" style="min-height:0;padding:0;color:var(--limited)" data-setup="${esc(best.needsSetup.cardId || best.cardId)}">Set it</button>` });
  (best.caveats || []).forEach(c => notes.push({ k: 'caveat', ico: 'alert', html: esc(c) }));
  (best.tips || []).forEach(t => notes.push({ k: 'tip', ico: 'tip', html: esc(t) }));
  if (blocked.length) {
    const reason = String(blocked[0].caveats?.[0] || '').split(/,\s*so\b/)[0].replace(/\.$/, '');
    const names = listJoin(blocked.map(r => cardLabel(r.card, r.item)));
    notes.push({ k: 'caveat', ico: 'alert', html: reason ? `${esc(reason)}, so skip your ${esc(names)}.` : `Your ${esc(names)} won’t work here.` });
  }
  const runners = usable.slice(1, 4);
  const alts = (resolution.alternatives || []).slice(0, 3);

  el.innerHTML = `<article class="answer" aria-labelledby="ans-h">
    <div class="answer-top">
      <p class="answer-kicker">${icon(meta.icon, { size: 16 })}<span>${resolution.kind === 'merchant' ? `At <b>${esc(where)}</b>` : `<b>${esc(meta.short)}</b>`}</span>${resolution.portal ? '<span class="badge info">Booked in the card’s travel site</span>' : ''}</p>
      <div class="answer-card">${cardArt(best.card, { item: best.item, size: 'xl', tilt: true, label: `${name} card` })}</div>
      <h2 class="answer-head" id="ans-h" tabindex="-1">Use your ${esc(name)}.</h2>
      <div class="answer-rate">
        <span class="rate-pill">${pill(best.headline)}</span>
        <span class="rate-value">${valueLine}</span>
      </div>
      ${best.why ? `<p class="answer-why">${esc(tidyWhy(best.why, name))}</p>` : ''}
    </div>
    ${notes.length ? `<div class="notes">${notes.map(n => `<p class="note ${n.k}">${icon(n.ico)}<span>${n.html}</span></p>`).join('')}</div>` : ''}
    ${runners.length ? `<div class="runners"><h3>Next best in your wallet</h3>
      ${runners.map(r => `<div class="runner">${cardArt(r.card, { item: r.item, size: 'sm', label: false })}
        <div class="row-main"><div class="row-title">${esc(cardLabel(r.card, r.item))}</div><div class="row-sub">${esc(r.headline || '')}</div></div>
        <span class="runner-val">${amount && r.value != null ? `<b class="num">${money(r.value)}</b>` : `<b class="num">${cents(r.centsPerDollar)}</b> per $1`}</span></div>`).join('')}
    </div>` : ''}
    ${handlers.valuation ? `<div class="val-toggle"><p>Counting points as <b>${handlers.valuation === 'travel' ? 'travel' : 'cash back'}</b>. Travel makes points worth more, so the winner can change.</p>
      <div class="seg" role="radiogroup" aria-label="How you use rewards">
        <button type="button" role="radio" aria-checked="${handlers.valuation !== 'travel'}" data-val="cash">${icon('wallet')}Cash back</button>
        <button type="button" role="radio" aria-checked="${handlers.valuation === 'travel'}" data-val="travel">${icon('flights')}Travel</button>
      </div></div>` : ''}
    ${alts.length ? `<div class="resolved">Not what you meant?<div class="chips">
      ${alts.map((a, i) => `<button type="button" class="chip press" data-hue="${a.category}" data-alt="${i}">${icon(catMeta(a.category).icon)}${esc(a.label || catMeta(a.category).label)}</button>`).join('')}</div></div>` : ''}
  </article>`;

  el.querySelectorAll('[data-alt]').forEach(b => b.onclick = () => {
    const a = alts[+b.dataset.alt];
    handlers.onPick?.({ kind: a.merchantId ? 'merchant' : 'category', merchantId: a.merchantId, category: a.category, label: a.label || catMeta(a.category).label, amount });
  });
  el.querySelectorAll('[data-val]').forEach(b => b.addEventListener('click', () => { if (b.dataset.val !== handlers.valuation) handlers.onValuation?.(b.dataset.val); }));
  el.querySelector('[data-setup]')?.addEventListener('click', e => handlers.onOpenCard?.(e.currentTarget.dataset.setup));
  el.querySelector('.answer-card .cardart')?.addEventListener('click', () => handlers.onOpenCard?.(best.cardId || best.card.id));

  // motion: the winning card rises out of the vault, then the words land
  const card = el.querySelector('.answer-card');
  fromTo(card, { y: spatial() ? 60 : 0, rotateX: spatial() ? 35 : 0, opacity: 0, scale: 0.92 }, { y: 0, rotateX: 0, opacity: 1, scale: 1, duration: 0.7, ease: 'expo.out', clearProps: 'transform,opacity' });
  stagger([...el.querySelectorAll('.answer-head, .answer-rate, .answer-why, .note, .runner, .resolved')], { delay: 0.12 });

  const spoken = `Use your ${name}. ${best.headline || ''}. ${amount && best.value != null ? `About ${money(best.value)} back.` : `About ${cents(best.centsPerDollar)} back per dollar.`}${best.caveats?.length ? ' Note: ' + best.caveats[0] : ''}`;
  announce(spoken);
  return { best, spoken };
}

export { EVERYDAY };
export const categoriesForPicker = () => allCategories().filter(c => c.id !== 'other');
