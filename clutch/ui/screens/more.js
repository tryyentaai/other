// More: rewards style, toggles, display, share, lock-screen wallpaper, calendar, Siri, backup, reset.
import { icon } from '../icons.js';
import { esc, toast, download, copyText, pickFile } from '../dom.js';
import { cardLabel } from '../cardart.js';
import { catMeta, monthLabel, rateToken } from '../common.js';
import { openSheet, confirmSheet } from '../sheet.js';
import { openShareSheet, baseUrl } from '../sharesheet.js';
import { renderWallpaper, canvasToBlob } from '../wallpaper.js';
import { exportCalendar } from './perks.js';
import * as store from '../../engine/store.js';
import { walletCards, getCard } from '../../engine/catalog.js';
import { cheatSheet } from '../../engine/rank.js';

const seg = (name, value, opts) => `<div class="seg" role="radiogroup" aria-label="${esc(name)}">${opts.map(o => `<button type="button" role="radio" aria-checked="${o.v === value}" data-set="${esc(name)}" data-v="${esc(o.v)}">${o.ico ? icon(o.ico) : ''}${esc(o.l)}</button>`).join('')}</div>`;

export function openWallpaperSheet() {
  const s = store.get();
  if (!s.wallet.length) { toast('Add your cards first, then make your lock screen.', { ico: 'wallet' }); return; }
  let blob = null, url = '';
  openSheet({
    title: 'Lock-screen cheat sheet',
    html: `<p class="muted" style="font-size:var(--t-sm);margin-bottom:16px">A wallpaper that shows your best card for each kind of store, right on your lock screen. No app to open.</p>
      <img class="wp-preview" alt="Preview of your lock-screen cheat sheet" data-img>
      <div class="btn-row stack">
        <button type="button" class="btn btn-primary btn-lg press" data-save disabled>${icon('download')}Save image</button>
      </div>
      <div class="sheet-section"><h3>${icon('lock-screen')}Set it as your wallpaper</h3>
        <ol class="steps">
          <li><span>Tap <b>Save image</b>, then <b>Save Image</b> in the menu that pops up. It goes to your Photos.</span></li>
          <li><span>Open <b>Photos</b>, find the image, and tap the <b>Share</b> button.</span></li>
          <li><span>Choose <b>Use as Wallpaper</b>, then tap <b>Add</b> and <b>Set as Wallpaper Pair</b>.</span></li>
          <li><span>Changed your cards? Come back and make a fresh one.</span></li>
        </ol></div>`,
    async onMount(body, api) {
      const rows = cheatSheet(s).map(r => {
        const card = getCard(r.best?.cardId, s);
        const item = s.wallet.find(w => w.cardId === r.best?.cardId);
        return { icon: catMeta(r.category).icon, label: catMeta(r.category).short, cardName: card ? cardLabel(card, item) : '—', rate: rateToken(r.best?.headline || ''), card };
      });
      const cv = await renderWallpaper(rows, { footnote: `Clutch cheat sheet · ${new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` });
      blob = await canvasToBlob(cv);
      url = URL.createObjectURL(blob);
      body.querySelector('[data-img]').src = url;
      const btn = body.querySelector('[data-save]');
      btn.disabled = false;
      btn.onclick = async () => {
        const file = new File([blob], 'clutch-lock-screen.png', { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ files: [file], title: 'Clutch cheat sheet' }); return; } catch (e) { if (e?.name === 'AbortError') return; }
        }
        download('clutch-lock-screen.png', blob);
        toast('Image saved to your downloads');
      };
    },
    onClose() { if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); },
  });
}

export function openSiriSheet() {
  const base = baseUrl();
  const askUrl = `${base}?q=`;
  const examples = [['Starbucks', 'starbucks'], ['Costco gas', 'costco gas'], ['Groceries', 'groceries']];
  openSheet({
    title: 'Ask Siri which card',
    html: `<p class="muted" style="font-size:var(--t-sm);margin-bottom:16px">Set this up once, then say <b>“Hey Siri, which card”</b> and tell it where you are. Takes about two minutes.</p>
      <ol class="steps">
        <li><span>Open the <b>Shortcuts</b> app and tap <b>+</b> to make a new shortcut.</span></li>
        <li><span>Tap <b>Add Action</b>, search for <b>Ask for Input</b>, and add it. Change the prompt to “Where are you?”.</span></li>
        <li><span>Add the action <b>URL</b> and paste this link, then tap at the end of it and insert <b>Provided Input</b>:<br><span class="url-box" style="margin-top:8px"><span>${esc(askUrl)}</span><button type="button" class="btn btn-secondary btn-sm press" data-copy="${esc(askUrl)}">${icon('copy')}Copy</button></span></span></li>
        <li><span>Add the action <b>Open URLs</b>.</span></li>
        <li><span>Tap the name at the top, call it <b>Which card</b>, and tap <b>Done</b>.</span></li>
      </ol>
      <div class="sheet-section"><h3>${icon('shortcut')}One-tap buttons</h3>
        <p class="muted" style="font-size:var(--t-sm);margin-bottom:10px">Links that open straight to the answer. Add one to your Home Screen with a Shortcut, or save it in Notes.</p>
        <div class="list">${examples.map(([l, q]) => `<div class="row"><span class="row-ico">${icon(catMeta(q === 'starbucks' ? 'dining' : q === 'groceries' ? 'groceries' : 'gas').icon)}</span><span class="row-main"><span class="row-title">${esc(l)}</span><span class="row-sub mono" style="word-break:break-all">${esc(askUrl + encodeURIComponent(q))}</span></span><button type="button" class="icon-btn press" aria-label="Copy link for ${esc(l)}" data-copy="${esc(askUrl + encodeURIComponent(q))}">${icon('copy')}</button></div>`).join('')}</div>
      </div>`,
    onMount(body) {
      body.addEventListener('click', async e => {
        const c = e.target.closest('[data-copy]');
        if (c) toast((await copyText(c.dataset.copy)) ? 'Link copied' : 'Press and hold the link to copy it', { ico: 'link' });
      });
    },
  });
}

export function createMore(root, ctx) {
  root.innerHTML = `
    <div class="page-head">
      <h1 class="page-title" id="t-more" data-title="More">More</h1>
      <p class="page-sub">Make Clutch fit the way you pay.</p>
    </div>
    <div class="grid-12" data-body></div>`;
  const body = root.querySelector('[data-body]');

  function render() {
    const s = store.get();
    const st = s.settings;
    const wc = walletCards(s);
    const checked = wc.map(e => e.card.verified).filter(Boolean).sort().pop();
    body.innerHTML = `
      <div class="lg-span-6">
        <section class="section" style="margin-top:0" aria-labelledby="m-rewards">
          <div class="section-head"><h2 class="section-title" id="m-rewards">Your rewards</h2></div>
          <div class="list">
            <div class="setting-block">
              <div class="row-title">How do you use your rewards?</div>
              <div class="row-sub">This decides which card wins. Points are worth about twice as much when you book travel with them as when you cash them in.</div>
              ${seg('valuation', st.valuation, [{ v: 'cash', l: 'Cash back', ico: 'wallet' }, { v: 'travel', l: 'Travel', ico: 'flights' }])}
            </div>
            <div class="setting"><span class="row-ico">${icon('pay')}</span><div class="row-main"><div class="row-title" id="lbl-ap">I pay with Apple Pay</div><div class="row-sub">Some cards pay more for Apple Pay.</div></div>
              <button type="button" class="switch switch-hit" role="switch" aria-checked="${!!st.applePay}" aria-labelledby="lbl-ap" data-toggle="applePay"></button></div>
            <div class="setting"><span class="row-ico">${icon('online_retail')}</span><div class="row-main"><div class="row-title" id="lbl-pr">I have Amazon Prime</div><div class="row-sub">Unlocks the higher rate on Prime cards.</div></div>
              <button type="button" class="switch switch-hit" role="switch" aria-checked="${!!st.prime}" aria-labelledby="lbl-pr" data-toggle="prime"></button></div>
            <div class="setting-block"><label class="field"><span>Your first name (for the greeting)</span><input class="input" data-name maxlength="20" value="${esc(st.name || '')}" placeholder="Optional"></label></div>
          </div>
        </section>

        <section class="section" aria-labelledby="m-display">
          <div class="section-head"><h2 class="section-title" id="m-display">Display</h2></div>
          <div class="list">
            <div class="setting-block"><div class="row-title">Look</div>${seg('theme', st.theme, [{ v: 'dark', l: 'Dark', ico: 'moon' }, { v: 'light', l: 'Light', ico: 'sun' }, { v: 'auto', l: 'Auto', ico: 'auto' }])}</div>
            <div class="setting-block"><div class="row-title">Text size</div>${seg('textSize', st.textSize, [{ v: 'normal', l: 'Regular', ico: 'text' }, { v: 'large', l: 'Larger', ico: 'text' }])}</div>
            <div class="setting-block"><div class="row-title">Motion</div><div class="row-sub">Turn it down if animations feel like too much.</div>${seg('motion', st.motion, [{ v: 'full', l: 'Full' }, { v: 'gentle', l: 'Gentle' }, { v: 'off', l: 'Off' }])}</div>
          </div>
        </section>
      </div>

      <div class="lg-span-6">
        <section class="section" aria-labelledby="m-everywhere">
          <div class="section-head"><h2 class="section-title" id="m-everywhere">Clutch everywhere</h2></div>
          <div class="list">
            <button type="button" class="row press" data-go="share"><span class="row-ico">${icon('people')}</span><span class="row-main"><span class="row-title">Set up someone else</span><span class="row-sub">Send a parent or partner a link with their cards ready to go.</span></span><span class="row-end">${icon('chevron-right')}</span></button>
            <button type="button" class="row press" data-go="wallpaper"><span class="row-ico">${icon('lock-screen')}</span><span class="row-main"><span class="row-title">Lock-screen cheat sheet</span><span class="row-sub">Your best cards as a wallpaper.</span></span><span class="row-end">${icon('chevron-right')}</span></button>
            <button type="button" class="row press" data-go="siri"><span class="row-ico">${icon('siri')}</span><span class="row-main"><span class="row-title">Siri and Shortcuts</span><span class="row-sub">Ask “which card” out loud.</span></span><span class="row-end">${icon('chevron-right')}</span></button>
            <button type="button" class="row press" data-go="ics"><span class="row-ico">${icon('calendar')}</span><span class="row-main"><span class="row-title">Calendar reminders</span><span class="row-sub">Credit resets, fees, and bonus deadlines for the next 12 months.</span></span><span class="row-end">${icon('download')}</span></button>
          </div>
        </section>

        <section class="section" aria-labelledby="m-data">
          <div class="section-head"><h2 class="section-title" id="m-data">Your data</h2></div>
          <div class="list">
            <div class="setting"><span class="row-ico">${icon('shield')}</span><div class="row-main"><div class="row-title">Stays on this phone</div><div class="row-sub">No account, no bank logins, no card numbers. Back it up to move it to a new phone.</div></div></div>
            <button type="button" class="row press" data-go="export"><span class="row-ico">${icon('backup')}</span><span class="row-main"><span class="row-title">Save a backup</span><span class="row-sub">Downloads a small file with your cards and settings.</span></span><span class="row-end">${icon('download')}</span></button>
            <button type="button" class="row press" data-go="import"><span class="row-ico">${icon('upload')}</span><span class="row-main"><span class="row-title">Restore a backup</span><span class="row-sub">Replace what’s here with a saved file.</span></span><span class="row-end">${icon('chevron-right')}</span></button>
            <div class="setting"><span class="row-ico">${icon('clock')}</span><div class="row-main"><div class="row-title">Rates last checked</div><div class="row-sub">${checked ? `${esc(monthLabel(checked))}. Card companies change offers. If a rate looks off, add a custom card with your own numbers.` : 'Add cards to see when their rates were checked.'}</div></div></div>
            <button type="button" class="row press" data-go="edit-rate"><span class="row-ico">${icon('edit')}</span><span class="row-main"><span class="row-title">Edit a rate</span><span class="row-sub">Copy any card and change its numbers.</span></span><span class="row-end">${icon('chevron-right')}</span></button>
            <button type="button" class="row press" data-go="reset"><span class="row-ico" style="color:var(--warn)">${icon('reset')}</span><span class="row-main"><span class="row-title">Start over</span><span class="row-sub">Erase everything on this phone.</span></span></button>
          </div>
        </section>
        <div class="about">
          <svg class="brand-mark" viewBox="0 0 40 28" aria-hidden="true"><use href="#bm"/></svg>
          <p><b style="font-family:var(--f-display);font-size:1.1rem;color:var(--text)">Clutch</b><br>The right card. Every time.</p>
          <p style="margin-top:6px">Rewards values are estimates. Always check your card’s terms.</p>
        </div>
      </div>`;
  }

  body.addEventListener('click', async e => {
    const segBtn = e.target.closest('[data-set]');
    if (segBtn) { ctx.setSetting(segBtn.dataset.set, segBtn.dataset.v); return; }
    const tog = e.target.closest('[data-toggle]');
    if (tog) { const k = tog.dataset.toggle; ctx.setSetting(k, !store.get().settings[k]); return; }
    const go = e.target.closest('[data-go]');
    if (!go) return;
    switch (go.dataset.go) {
      case 'share':
        if (!store.get().wallet.length) { ctx.startSomeoneElse(); break; }
        openSheet({
          title: 'Set up someone else',
          html: `<div class="btn-row stack">
            <button type="button" class="choice press" data-c="new"><span class="row-ico">${icon('plus')}</span><span><span class="choice-title">Pick their cards</span><span class="choice-sub" style="display:block">Choose the cards they carry, then send them the link.</span></span></button>
            <button type="button" class="choice press" data-c="mine"><span class="row-ico">${icon('wallet')}</span><span><span class="choice-title">Share my wallet</span><span class="choice-sub" style="display:block">Same cards as you, for a partner who shares them.</span></span></button></div>`,
          onMount(b, api) {
            b.querySelector('[data-c="new"]').onclick = () => { api.close(); ctx.startSomeoneElse(); };
            b.querySelector('[data-c="mine"]').onclick = () => { api.close(); setTimeout(() => openShareSheet(store.get(), { title: 'Share my wallet' }), 300); };
          },
        });
        break;
      case 'wallpaper': openWallpaperSheet(); break;
      case 'siri': openSiriSheet(); break;
      case 'ics': exportCalendar(365); break;
      case 'export': {
        const d = new Date().toISOString().slice(0, 10);
        download(`clutch-backup-${d}.json`, store.exportJSON(), 'application/json');
        toast('Backup saved. Keep it somewhere safe, like iCloud Drive.', { ico: 'backup' });
        break;
      }
      case 'import': {
        const f = await pickFile('.json,application/json');
        if (!f) break;
        const text = await f.text();
        if (!(await confirmSheet({ title: 'Restore this backup?', body: 'Your cards and settings on this phone will be replaced with the ones in the file.', confirm: 'Restore', ico: 'upload' }))) break;
        try { store.importJSON(text); ctx.applySettings(); toast('Backup restored'); }
        catch (err) { toast(err.message || 'That file isn’t a Clutch backup.', { ico: 'alert' }); }
        break;
      }
      case 'edit-rate': ctx.openCustomCard(); break;
      case 'reset':
        if (await confirmSheet({ title: 'Erase everything?', body: 'Your cards, perks history, and settings will be deleted from this phone. This can’t be undone. Save a backup first if you might want them back.', confirm: 'Erase everything', danger: true, ico: 'trash' })) {
          store.reset(); ctx.applySettings(); ctx.restartOnboarding();
        }
        break;
    }
  });
  body.addEventListener('change', e => { if (e.target.matches('[data-name]')) { ctx.setSetting('name', e.target.value.trim()); toast(e.target.value.trim() ? `Hi, ${e.target.value.trim()}` : 'Name cleared'); } });

  render();
  return {
    title: 'More',
    onState() {
      const a = document.activeElement;
      if (a && body.contains(a) && a.matches('input,select,textarea')) return;
      let sel = null;
      if (a && body.contains(a)) {
        if (a.dataset.set) sel = `[data-set="${a.dataset.set}"][data-v="${a.dataset.v}"]`;
        else if (a.dataset.toggle) sel = `[data-toggle="${a.dataset.toggle}"]`;
        else if (a.dataset.go) sel = `[data-go="${a.dataset.go}"]`;
      }
      render();
      if (sel) body.querySelector(sel)?.focus({ preventScroll: true });
    },
  };
}
