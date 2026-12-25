// Insights: fee scoreboard, CSV spending check (map accounts → cards → report), wallet gaps.
import { icon } from '../icons.js';
import { esc, toast, pickFile } from '../dom.js';
import { cardArt, cardLabel } from '../cardart.js';
import { catMeta, money, cents, scoreboard, shortDate } from '../common.js';
import { openSheet } from '../sheet.js';
import * as store from '../../engine/store.js';
import { walletCards, getCard } from '../../engine/catalog.js';
import { feeScoreboard, setUsed } from '../../engine/benefits.js';
import { walletGaps } from '../../engine/rank.js';
import { parseCSV, analyze } from '../../engine/importer.js';

const FORMAT_NAME = { quicken: 'Quicken', chase: 'Chase', amex: 'American Express', capitalone: 'Capital One', citi: 'Citi', generic: 'spreadsheet' };

function guessCard(account, wallet) {
  const a = String(account || '').toLowerCase();
  let best = null, score = 0;
  for (const { card, item } of wallet) {
    const words = [card.short, card.name, item?.nickname, card.issuer].filter(Boolean).join(' ').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['card', 'the', 'credit', 'rewards', 'from'].includes(w));
    const s = words.filter(w => a.includes(w)).length;
    if (s > score) { score = s; best = card.id; }
  }
  return best;
}

export function createInsights(root, ctx) {
  let report = null;
  root.innerHTML = `
    <div class="page-head">
      <h1 class="page-title" id="t-insights" data-title="Insights">Insights</h1>
      <p class="page-sub">Is each card earning its keep, and what are you leaving on the table?</p>
    </div>
    <div class="grid-12">
      <section class="lg-span-6" data-score aria-labelledby="i-score"></section>
      <section class="lg-span-6" data-gaps aria-labelledby="i-gaps"></section>
      <section class="section" data-import aria-labelledby="i-import"></section>
    </div>`;
  const $ = s => root.querySelector(s);

  function renderScore() {
    const s = store.get();
    const el = $('[data-score]');
    const { rows, totals } = scoreboard(walletCards(s).length ? feeScoreboard(s, new Date().getFullYear()) : []);
    const paid = rows.filter(r => (r.fee || 0) > 0);
    el.innerHTML = `<div class="section-head"><h2 class="section-title" id="i-score">Fee scoreboard</h2><span class="section-note">${new Date().getFullYear()}</span></div>
      ${!paid.length ? `<div class="empty">${icon('insights')}<h3>No annual fees to cover</h3><p>${walletCards(s).length ? 'None of your cards charge a yearly fee, so every reward is pure profit.' : 'Add your cards and Clutch shows whether each yearly fee is paying for itself.'}</p></div>` : `
      <div class="list">${paid.map(r => {
        const card = r.card || getCard(r.cardId, s);
        const item = s.wallet.find(w => w.cardId === card?.id);
        const pct = Math.min(100, Math.round(((r.captured || 0) / Math.max(1, r.fee)) * 100));
        const net = r.net ?? ((r.captured || 0) - r.fee);
        return `<div class="score-row">
          ${cardArt(card, { item, size: 'xs', label: false })}
          <div class="row-main"><div class="row-title">${esc(cardLabel(card, item))}</div>
            <div class="row-sub">${money(r.captured || 0)} in credits of a ${money(r.fee)} fee</div>
            <div class="score-bar ${net < 0 ? 'under' : ''}" role="img" aria-label="${pct}% of fee covered"><i style="width:${pct}%"></i></div></div>
          <div class="score-net ${net >= 0 ? 'good' : 'warn'}">${net >= 0 ? '+' : '−'}${money(Math.abs(net), { whole: true })}<small>${net >= 0 ? 'ahead' : 'to go'}</small></div>
        </div>`;
      }).join('')}
      <div class="score-row" style="background:var(--raised)"><span style="width:48px"></span><div class="row-main"><div class="row-title">All cards</div><div class="row-sub">${money(totals.captured || 0)} back of ${money(totals.fee || 0)} in fees</div></div>
        <div class="score-net ${(totals.net || 0) >= 0 ? 'good' : 'warn'}">${(totals.net || 0) >= 0 ? '+' : '−'}${money(Math.abs(totals.net || 0), { whole: true })}<small>${(totals.net || 0) >= 0 ? 'ahead' : 'to go'}</small></div></div>
      </div>
      <p class="muted" style="font-size:var(--t-sm);margin-top:10px">Counts the credits you’ve marked as used in Perks. Points and cash back you earn are extra.</p>`}`;
  }

  function renderGaps() {
    const s = store.get();
    const el = $('[data-gaps]');
    const gaps = s.wallet.length ? (walletGaps(s) || []) : [];
    el.innerHTML = `<div class="section-head" style="margin-top:32px"><h2 class="section-title" id="i-gaps">Where a card could help</h2></div>
      ${!gaps.length ? `<div class="empty">${icon('check')}<h3>${s.wallet.length ? 'Your wallet is well covered' : 'Nothing to compare yet'}</h3><p>${s.wallet.length ? 'No everyday category is missing a strong card.' : 'Add your cards to see where a different card could earn you more.'}</p></div>` : `
      <div class="list">${gaps.slice(0, 5).map(g => {
        const m = catMeta(g.category);
        const sug = g.suggestion ? getCard(g.suggestion.cardId, s) : null;
        return `<div class="gap-card"><span class="row-ico" data-hue="${m.id}">${icon(m.icon)}</span>
          <div class="row-main"><div class="row-title">${esc(m.label)}</div>
            <div class="row-sub">${esc(g.note || (sug ? `${sug.short || sug.name} would earn more here.` : ''))}</div>
            ${sug ? `<div class="row-sub" style="margin-top:6px">${cardArt(sug, { size: 'xs', label: false, cls: 'inline-art' })}</div>` : ''}</div>
          ${g.suggestion?.gainPer1000 ? `<div style="text-align:right"><div class="gap-gain">+${money(g.suggestion.gainPer1000, { whole: true })}</div><div class="row-sub">per $1,000</div></div>` : ''}
        </div>`;
      }).join('')}</div>
      <p class="muted" style="font-size:var(--t-sm);margin-top:10px">Just information. Clutch has no deals with any bank and earns nothing if you apply.</p>`}`;
  }

  function computeReport() {
    const s = store.get();
    if (!s.transactions?.length || !s.wallet.length) return null;
    const map = s.pins?.importMap || {};
    try { return analyze(s.transactions, { cardIdForAccount: map.accounts || {}, defaultCardId: map.defaultCardId || s.wallet[0]?.cardId }, s); }
    catch (e) { console.warn('[clutch] analyze failed', e); return null; }
  }

  function renderImport() {
    const s = store.get();
    const el = $('[data-import]');
    report = computeReport();
    el.innerHTML = `<div class="section-head"><h2 class="section-title" id="i-import">Check your real spending</h2>${report ? '<button type="button" class="link-btn" data-clear>Clear</button>' : ''}</div>
      <div class="drop press" data-drop data-press-scale=".99" role="button" tabindex="0">
        ${icon('upload')}
        <strong>${report ? 'Check another file' : 'Drop a spending file here'}</strong>
        <p>Download transactions as a CSV from Quicken or your card’s website, then tap here to choose it. The file is read on this phone only.</p>
      </div>
      <div data-report></div>`;
    if (report) renderReport(el.querySelector('[data-report]'), report, s);
  }

  function renderReport(el, r, s) {
    const missed = r.missed ?? Math.max(0, (r.optimal || 0) - (r.earned || 0));
    const cats = (r.byCategory || []).slice().sort((a, b) => (b.spend || 0) - (a.spend || 0)).slice(0, 8);
    const maxSpend = Math.max(1, ...cats.map(c => c.spend || 0));
    const misses = (r.topMisses || []).slice(0, 10);
    const credits = (r.creditsDetected || []).filter(c => (c.amount || 0) > (c.alreadyMarked || 0));
    el.innerHTML = `
      <div class="report-hero" style="margin-top:16px">
        <div class="stat"><div class="k">You earned</div><div class="v good">${money(r.earned || 0, { whole: true })}</div></div>
        <div class="stat"><div class="k">Best possible</div><div class="v">${money(r.optimal || 0, { whole: true })}</div></div>
        <div class="stat"><div class="k">Left behind</div><div class="v warn">${money(missed, { whole: true })}</div></div>
      </div>
      <p class="muted" style="font-size:var(--t-sm);margin-top:8px">On ${money(r.totalSpend || 0, { whole: true })} of spending${r.period?.days ? ` over ${r.period.days} days` : ''}, compared with using your wallet’s best card each time.${r.annualizedMissed ? ` That’s about <b style="color:var(--warn)">${money(r.annualizedMissed, { whole: true })} a year</b> left behind.` : ''}${r.unmapped?.count ? ` ${r.unmapped.count} charges weren’t matched to a card.` : ''}</p>
      ${cats.length ? `<div class="sheet-section"><h3>${icon('insights')}Where the money went</h3><div class="bars">${cats.map(c => `
        <div class="bar-row"><span>${esc(c.label || catMeta(c.category).label)}</span><span class="track" aria-hidden="true"><i style="width:${Math.round(((c.spend || 0) / maxSpend) * 100)}%"></i></span><span class="num">${money(c.spend || 0, { whole: true })}</span></div>`).join('')}</div></div>` : ''}
      ${misses.length ? `<div class="sheet-section"><h3>${icon('alert')}Biggest misses</h3><div class="table-wrap"><table class="data">
        <thead><tr><th scope="col">Where</th><th scope="col" class="num">Spent</th><th scope="col">Better card</th><th scope="col" class="num">Missed</th></tr></thead>
        <tbody>${misses.map(m => {
          const bc = getCard(m.bestCard, s) || (typeof m.bestCard === 'object' ? m.bestCard : null);
          const uc = getCard(m.usedCard, s) || (typeof m.usedCard === 'object' ? m.usedCard : null);
          return `<tr><td>${esc(m.merchant || '')}${uc ? `<div class="row-sub">Used ${esc(uc.short || uc.name)}</div>` : ''}</td><td class="num">${money(m.spend || 0, { whole: true })}</td><td>${esc(bc ? (bc.short || bc.name) : '—')}</td><td class="num miss">${money(m.missed || 0)}</td></tr>`;
        }).join('')}</tbody></table></div></div>` : ''}
      ${credits.length ? `<div class="sheet-section"><h3>${icon('perks')}Credits we spotted</h3>
        <div class="list">${credits.slice(0, 8).map(c => {
          const card = getCard(c.cardId, s);
          const b = card?.benefits?.find(x => x.id === c.benefitId) || { name: c.benefitName };
          return `<div class="row"><span class="row-ico">${icon('perks')}</span><span class="row-main"><span class="row-title">${esc(b?.name || 'Credit')}</span><span class="row-sub">${esc(card ? cardLabel(card) : '')} · ${esc(shortDate(c.date))}</span></span><span class="row-end num">${money(c.amount || 0)}</span></div>`;
        }).join('')}</div>
        <button type="button" class="btn btn-primary btn-block press" style="margin-top:12px" data-mark-credits>${icon('check')}Mark these as used in Perks</button></div>` : ''}`;
    el.querySelector('[data-mark-credits]')?.addEventListener('click', () => {
      store.update(d => {
        for (const c of credits) {
          d.usage = setUsed(d, c.benefitId, c.cardId, Math.max(c.amount || 0, c.alreadyMarked || 0), c.date);
        }
      });
      toast(`${credits.length} credit${credits.length === 1 ? '' : 's'} marked as used`);
    });
  }

  async function handleFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('That file is too big. Export a shorter date range, like the last 3 months.', { ico: 'alert' }); return; }
    const text = await file.text();
    let parsed;
    try { parsed = parseCSV(text); } catch (e) { parsed = { rows: [], errors: [String(e.message || e)] }; }
    if (!parsed.rows?.length) { toast('Couldn’t find any purchases in that file. Make sure it’s a CSV export of transactions.', { ico: 'alert', ms: 5200 }); return; }
    openMapping(parsed, file.name);
  }

  function openMapping(parsed, fileName) {
    const s = store.get();
    const wallet = walletCards(s);
    if (!wallet.length) { toast('Add your cards first, then check your spending.', { ico: 'wallet' }); ctx.goto('wallet', { add: true }); return; }
    const accounts = [...new Set(parsed.rows.map(r => r.account).filter(Boolean))];
    const opts = sel => wallet.map(({ card, item }) => `<option value="${esc(card.id)}" ${sel === card.id ? 'selected' : ''}>${esc(cardLabel(card, item))}</option>`).join('');
    openSheet({
      title: 'Which card is which?',
      html: `<p class="muted" style="font-size:var(--t-sm)">Found <b class="num">${parsed.rows.length}</b> purchases in ${esc(fileName)}${parsed.format ? ` (${esc(FORMAT_NAME[parsed.format] || parsed.format)} format)` : ''}.</p>
        <form data-map style="margin-top:14px">
          ${accounts.length ? accounts.slice(0, 20).map((a, i) => `<div class="map-row"><label class="field"><span>${esc(a)}</span>
            <select class="input" name="a${i}"><option value="">Skip, not a credit card</option>${opts(guessCard(a, wallet))}</select></label></div>`).join('')
            : `<label class="field"><span>Which card were these charges on?</span><select class="input" name="default">${opts(wallet[0].card.id)}</select></label>`}
          <button type="submit" class="btn btn-primary btn-block btn-lg press" style="margin-top:18px">${icon('insights')}Show my report</button>
        </form>`,
      onMount(body, api) {
        body.querySelector('[data-map]').addEventListener('submit', e => {
          e.preventDefault();
          const f = e.target;
          const map = { accounts: {}, defaultCardId: f.default?.value || wallet[0].card.id };
          accounts.slice(0, 20).forEach((a, i) => { if (f[`a${i}`].value) map.accounts[a] = f[`a${i}`].value; });
          const rows = accounts.length ? parsed.rows.filter(r => !r.account || map.accounts[r.account]) : parsed.rows;
          store.update(d => { d.transactions = rows.slice(0, 4000); d.pins = { ...(d.pins || {}), importMap: map }; });
          api.close('done');
          toast('Report ready');
          requestAnimationFrame(() => $('[data-report]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        });
      },
    });
  }

  root.addEventListener('click', async e => {
    if (e.target.closest('[data-drop]')) handleFile(await pickFile('.csv,text/csv,text/plain'));
    if (e.target.closest('[data-clear]')) store.update(d => { d.transactions = []; if (d.pins) delete d.pins.importMap; });
  });
  root.addEventListener('keydown', async e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-drop]')) { e.preventDefault(); handleFile(await pickFile('.csv,text/csv,text/plain')); } });
  root.addEventListener('dragover', e => { const d = e.target.closest('[data-drop]'); if (d) { e.preventDefault(); d.classList.add('is-over'); } });
  root.addEventListener('dragleave', e => { e.target.closest('[data-drop]')?.classList.remove('is-over'); });
  root.addEventListener('drop', e => { const d = e.target.closest('[data-drop]'); if (!d) return; e.preventDefault(); d.classList.remove('is-over'); handleFile(e.dataTransfer.files?.[0]); });

  function render() { renderScore(); renderGaps(); renderImport(); }
  render();
  return { title: 'Insights', onState: render };
}
