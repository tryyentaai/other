// Engine × real LEDGER data (data/*.js). No fixtures here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { realDataLoaded, loadErrors, idx, getData } from '../engine/data.js';
import { rank, bestFor, cheatSheet, walletGaps, choiceGroups } from '../engine/rank.js';
import { resolve } from '../engine/parse.js';
import { searchCards, getCard } from '../engine/catalog.js';
import { walletBenefits, upcoming, feeScoreboard, periodBounds } from '../engine/benefits.js';
import { parseCSV, analyze } from '../engine/importer.js';
import { encodeWallet, decodeWallet } from '../engine/share.js';
import { buildICS } from '../engine/ics.js';

const skip = !realDataLoaded && `real data not loaded: ${JSON.stringify(loadErrors)}`;
const S = (cards, settings = {}) => ({ wallet: cards.map(c => (typeof c === 'string' ? { cardId: c } : c)), custom: [], usage: {}, settings: { valuation: 'cash', applePay: true, prime: false, ...settings } });
const REQUIRED = ['dining', 'groceries', 'gas', 'ev_charging', 'travel', 'flights', 'hotels', 'car_rental', 'transit', 'rideshare', 'streaming', 'drugstores', 'online_retail', 'wholesale', 'home_improvement', 'entertainment', 'phone_internet', 'utilities', 'department_stores', 'fitness', 'other'];

test('real data loads and satisfies the engine contract', { skip }, () => {
  const I = idx();
  for (const c of REQUIRED) assert.ok(I.catById[c], `category ${c}`);
  assert.deepEqual(I.parent, { flights: 'travel', hotels: 'travel', car_rental: 'travel', transit: 'travel', rideshare: 'travel' });
  assert.ok(I.cards.length >= 45, `${I.cards.length} cards`);
  assert.ok(I.merchants.length >= 250, `${I.merchants.length} merchants`);
  const problems = [];
  for (const c of I.cards) {
    if (!I.programs[c.program]) problems.push(`${c.id}: unknown program ${c.program}`);
    if (!c.earn.some(r => r.cat === 'other' && !r.requires && !r.via)) problems.push(`${c.id}: no unconditional base rule`);
    for (const r of c.earn) for (const m of r.merchants || []) if (!I.merchById[m]) problems.push(`${c.id}: merchant ${m}`);
    for (const r of c.earn) for (const x of [].concat(r.cat || [], r.cats || [])) if (!I.catById[x]) problems.push(`${c.id}: cat ${x}`);
    for (const b of c.benefits || []) for (const m of b.merchants || []) if (!I.merchById[m]) problems.push(`${c.id}/${b.id}: merchant ${m}`);
    if (c.rotating && !I.rotating[c.rotating]) problems.push(`${c.id}: rotating ${c.rotating}`);
  }
  for (const [k, R] of Object.entries(I.rotating)) for (const [q, Q] of Object.entries(R.quarters)) {
    assert.match(q, /^\d{4}-Q[1-4]$/, `${k} ${q}`);
    for (const m of [...(Q.merchants || []), ...(Q.excludeMerchants || [])]) if (!I.merchById[m]) problems.push(`rotating ${k} ${q}: merchant ${m}`);
  }
  const benefitIds = I.cards.flatMap(c => (c.benefits || []).map(b => b.id));
  assert.equal(new Set(benefitIds).size, benefitIds.length, 'benefit ids unique');
  assert.deepEqual(problems, []);
});

test('every card × every category × common merchants ranks without throwing and with sane text', { skip }, () => {
  const I = idx();
  const merchants = ['starbucks', 'costco', 'costco-gas', 'amazon', 'whole-foods', 'uber', 'uber-eats', 'apple', 'target', 'walmart', 'delta', 'marriott', 'shell', 'cvs', 'netflix'];
  for (const card of I.cards) {
    const s = S([card.id], { valuation: 'travel', prime: true });
    for (const category of REQUIRED) {
      for (const date of ['2026-12-10', '2027-02-10', '2027-08-10']) {
        const [r] = rank({ category, date, amount: 100 }, s);
        assert.ok(r.rate > 0 && isFinite(r.centsPerDollar), `${card.id} ${category}`);
        assert.ok(r.value >= 0);
        for (const t of [r.why, r.headline, ...r.caveats, ...r.tips]) assert.ok(!/undefined|NaN|\[object|\bnull\b/.test(t), `${card.id}/${category}: "${t}"`);
      }
    }
    for (const merchantId of merchants) {
      const [r] = rank({ merchantId, date: '2026-12-10' }, s);
      assert.ok(r, `${card.id} @ ${merchantId}`);
      if (merchantId.startsWith('costco') && card.network !== 'visa') assert.ok(r.excluded, `${card.id} should be excluded at Costco`);
    }
    for (const g of choiceGroups(card, { cardId: card.id })) assert.ok(g.options.every(o => I.catById[o]), `${card.id} choice options`);
  }
});

test('headline scenarios with real cards', { skip }, () => {
  // dining at Starbucks: Amex Gold over Sapphire Preferred with travel valuation
  let r = bestFor('starbucks', S(['chase-sapphire-preferred', 'amex-gold'], { valuation: 'travel' }), { date: '2026-12-10' }).results;
  assert.equal(r[0].cardId, 'amex-gold');
  assert.equal(r[0].headline, '4x Amex points');
  assert.match(r[0].why, /^Use your Amex Gold — Starbucks counts as dining, so it earns 4x points/);
  // Costco: Amex excluded, Costco Visa wins; Costco gas 5%
  r = bestFor('costco', S(['amex-gold', 'citi-costco', 'capital-one-savor'])).results;
  assert.equal(r[0].cardId, 'citi-costco');
  assert.ok(r.find(x => x.cardId === 'amex-gold').excluded);
  assert.ok(r.find(x => x.cardId === 'capital-one-savor').excluded, 'Mastercard excluded too');
  assert.equal(bestFor('costco gas', S(['citi-costco'])).results[0].rate, 5);
  // Amazon + Prime → Prime Visa
  r = bestFor('amazon', S(['chase-prime-visa', 'apple-card', 'chase-freedom-unlimited'], { prime: true })).results;
  assert.equal(r[0].cardId, 'chase-prime-visa');
  assert.equal(r[0].rate, 5);
  // Apple Pay toggle
  assert.equal(rank({ category: 'other' }, S(['apple-card'], { applePay: true }))[0].rate, 2);
  assert.equal(rank({ category: 'other' }, S(['apple-card'], { applePay: false }))[0].rate, 1);
  // Freedom Flex Q4 2026: dining stacks to 7x; groceries 5x; Q3 2027 unknown → base + caveat
  const ff = S(['chase-freedom-flex']);
  assert.equal(rank({ category: 'dining', date: '2026-11-15' }, ff)[0].rate, 7);
  assert.equal(rank({ category: 'groceries', date: '2026-11-15' }, ff)[0].rate, 5);
  assert.equal(rank({ merchantId: 'walmart', category: 'groceries', date: '2026-11-15' }, ff)[0].rate, 1, 'Walmart excluded');
  assert.equal(rank({ merchantId: 'netflix', date: '2027-02-01' }, ff)[0].rate, 5, 'Q1 2027 streaming merchants');
  const unk = rank({ category: 'gas', date: '2027-08-01' }, ff)[0];
  assert.ok(unk.caveats.includes("This quarter's 5% categories aren't announced yet — tap to set them"));
  // Custom Cash, BofA default, Cash+ picks
  assert.ok(rank({ category: 'gas' }, S(['citi-custom-cash']))[0].assumed);
  assert.equal(rank({ category: 'gas' }, S(['boa-customized-cash']))[0].rate, 3, 'BofA default gas');
  assert.equal(rank({ category: 'streaming' }, S([{ cardId: 'boa-customized-cash', choice: 'online_retail' }]))[0].rate, 3, 'alsoCovers');
  const cp = S([{ cardId: 'usbank-cash-plus', choices: [['utilities', 'phone_internet'], ['gas']] }]);
  assert.equal(rank({ category: 'utilities' }, cp)[0].rate, 5);
  assert.equal(rank({ category: 'ev_charging' }, cp)[0].rate, 2);
  // Bilt Obsidian grocery cap applies only to groceries
  const bo = S([{ cardId: 'bilt-obsidian', choice: 'groceries' }]);
  assert.ok(rank({ category: 'groceries' }, bo)[0].caveats.some(c => /\$25,000/.test(c)));
  const bd = S([{ cardId: 'bilt-obsidian', choice: 'dining' }]);
  assert.ok(!rank({ category: 'dining' }, bd)[0].caveats.some(c => /\$25,000/.test(c)));
  // capGroup surfaced
  assert.ok(rank({ category: 'gas' }, S(['citi-costco']))[0].caveats.some(c => /one limit shared with/.test(c)));
  // portal: Sapphire Reserve/Preferred on Chase Travel
  r = bestFor('hotel on chase travel', S(['chase-sapphire-preferred', 'amex-platinum'], { valuation: 'travel' })).results;
  assert.equal(r[0].cardId, 'chase-sapphire-preferred');
  assert.ok(r.find(x => x.cardId === 'amex-platinum').tips.some(t => /Amex Travel/.test(t)));
  // Truist cards rank and read cleanly
  r = bestFor('dinner', S(['truist-enjoy-cash', 'truist-enjoy-travel', 'truist-enjoy-beyond'])).results;
  assert.equal(r.length, 3);
  // benefit hits (exact merchant + category-based)
  r = rank({ merchantId: 'uber-eats', date: '2026-12-10' }, S(['amex-platinum']));
  assert.equal(r[0].benefitHit.exact, true);
  r = rank({ category: 'dining', date: '2026-12-10' }, S(['amex-platinum']));
  assert.equal(r[0].benefitHit.exact, false);
});

test('real merchants resolve to themselves by name, alias and statement form', { skip }, () => {
  const I = idx();
  const miss = I.merchants.filter(m => resolve(m.name).merchantId !== m.id).map(m => m.name);
  assert.deepEqual(miss, []);
  let aliasHits = 0, aliasTotal = 0;
  for (const m of I.merchants) for (const a of m.aliases || []) {
    if (a.length < 4) continue;
    aliasTotal++;
    if (resolve(a.toUpperCase() + ' #1234 CHARLOTTE NC').merchantId === m.id) aliasHits++;
  }
  assert.ok(aliasHits / aliasTotal > 0.98, `${aliasHits}/${aliasTotal} statement aliases resolved`);
  for (const [t, id] of [['SQ *BLUE BOTTLE 0423', 'blue-bottle'], ['PAYPAL *NETFLIX', 'netflix'], ['TST* CHIPOTLE 1234', 'chipotle'], ['HARRIS TEETER #0012', 'harris-teeter'], ['LOWES FOODS #123', 'lowes-foods'], ['chik fil a', 'chick-fil-a'], ['GOOGLE *YouTube', 'youtube-premium'], ['walmart+', 'walmart-plus']]) {
    assert.equal(resolve(t).merchantId, id, t);
  }
});

test('cheatSheet, walletGaps, searchCards (discontinued last)', { skip }, () => {
  const s = S(['amex-gold', 'chase-sapphire-preferred', 'citi-custom-cash', 'apple-card'], { valuation: 'travel' });
  const cs = cheatSheet(s, { date: '2026-12-10' });
  assert.ok(cs.length >= 8);
  assert.ok(cs.every(c => c.best));
  assert.ok(cs.filter(c => c.best.cardId === 'citi-custom-cash' && c.best.assumed).length <= 1);
  const gaps = walletGaps(S(['apple-card']));
  assert.ok(gaps.length > 0 && gaps.every(g => g.suggestion.gainPer1000 >= 10 && !getCard(g.suggestion.cardId).discontinued));
  const amex = searchCards('amex');
  const firstDisc = amex.findIndex(c => c.discontinued);
  if (firstDisc >= 0) assert.ok(amex.slice(firstDisc).every(c => c.discontinued), 'discontinued cards sorted last');
  assert.equal(searchCards('sapphire preferred')[0].id, 'chase-sapphire-preferred');
  assert.equal(searchCards('truist enjoy cash')[0].id.startsWith('truist-enjoy-cash'), true);
});

test('benefits, calendar, share, CSV analysis on real cards', { skip }, () => {
  const s = S([{ cardId: 'amex-platinum', openedAt: '2022-03' }, { cardId: 'amex-gold', openedAt: '2024-07' }, 'chase-sapphire-reserve', 'truist-enjoy-beyond']);
  const list = walletBenefits(s, '2026-12-25');
  assert.ok(list.length > 10);
  assert.ok(['urgent', 'soon'].includes(list[0].urgency));
  const gePlat = getCard('amex-platinum').benefits.find(b => b.period === 'every4y');
  if (gePlat) assert.equal(periodBounds('every4y', '2026-12-25', '2022-03').key, 'P4-2026-03');
  const ev = upcoming(s, '2026-12-25', 365);
  assert.ok(ev.some(e => e.kind === 'fee'));
  const ics = buildICS(ev, { now: new Date(Date.UTC(2026, 11, 25)) });
  for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
  assert.ok(feeScoreboard(s, 2026).totals.fee > 0);
  const enc = encodeWallet(S(['amex-platinum', 'amex-gold', 'chase-sapphire-reserve', 'chase-freedom-flex', 'citi-custom-cash', 'apple-card', 'citi-costco', 'truist-enjoy-beyond'].map((cardId, i) => ({ cardId, nickname: `Card ${i}` }))));
  assert.ok(enc.length <= 600, `share length ${enc.length}`);
  assert.equal(decodeWallet(enc).wallet.length, 8);
  const { rows } = parseCSV(readFileSync(new URL('./fixtures/quicken.csv', import.meta.url), 'utf8'));
  const rep = analyze(rows, { cardIdForAccount: { 'Amex Gold': 'amex-gold', 'Chase Sapphire': 'chase-sapphire-reserve' } }, s);
  assert.ok(rep.optimal >= rep.earned);
  assert.ok(rep.creditsDetected.some(c => c.cardId === 'amex-gold' && /uber/.test(c.benefitId)));
});

test('performance: 500 resolve+rank calls on a 12-card wallet stay fast', { skip }, () => {
  const s = S(['amex-gold', 'chase-sapphire-preferred', 'chase-freedom-flex', 'citi-custom-cash', 'apple-card', 'citi-costco', 'chase-prime-visa', 'capital-one-savor', 'usbank-cash-plus', 'bilt-obsidian', 'boa-customized-cash', 'truist-enjoy-beyond']);
  const qs = ['starbucks', 'COSTCO WHSE #0123', 'dinner', 'flight to denver', 'starbcks', 'uber eats 40', 'hotel on chase travel', 'SQ *BLUE BOTTLE'];
  const t0 = performance.now();
  for (let i = 0; i < 500; i++) bestFor(qs[i % qs.length], s);
  const per = (performance.now() - t0) / 500;
  assert.ok(per < 25, `${per.toFixed(2)} ms per answer`);
});
