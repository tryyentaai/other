// Card catalog: built-in CARDS + user custom cards stored in state.custom.
import { idx, norm, squash } from './data.js';
import { levenshtein, fuzzBudget } from './text.js';

const customOf = state => (state && Array.isArray(state.custom) ? state.custom : []);

export function allCards(state) {
  return [...idx().cards, ...customOf(state).map(c => ({ ...c, custom: true }))];
}

export function getCard(id, state) {
  if (!id) return null;
  const c = customOf(state).find(x => x.id === id);
  if (c) return { ...c, custom: true };
  return idx().cardById[id] || null;
}

export function walletCards(state) {
  const out = [];
  for (const item of (state && state.wallet) || []) {
    const card = getCard(item.cardId, state);
    if (card) out.push({ item, card });
  }
  return out;
}

const STOP = new Set(['card', 'the', 'from', 'credit', 'by', 'of', 'and', 'r', 'american', 'express']);
function initials(name) {
  return norm(name).split(' ').filter(w => w && !STOP.has(w)).map(w => w[0]).join('');
}
const NICK = { amex: 'american express', plat: 'platinum', cap1: 'capital one', c1: 'capital one', boa: 'bank of america', bofa: 'bank of america', wf: 'wells fargo', usb: 'us bank' };

/** Fuzzy search by name / short / issuer; popular first, discontinued cards last (card.discontinued stays on the
 *  object so the UI can label it "No longer offered"). Empty query → popular first, then A–Z. */
export function searchCards(q, state) {
  const cards = allCards(state);
  const query = norm(q);
  const byPopular = (a, b) => (a.card.discontinued ? 1 : 0) - (b.card.discontinued ? 1 : 0) || (b.card.popular ? 1 : 0) - (a.card.popular ? 1 : 0) || a.card.name.localeCompare(b.card.name);
  if (!query) return cards.map(card => ({ card, score: 0 })).sort(byPopular).map(x => x.card);
  const qWords = query.split(' ').map(w => NICK[w] || w).join(' ').split(' ');
  const qSq = qWords.join('');
  const scored = [];
  for (const card of cards) {
    const name = norm(card.name), short = norm(card.short || ''), issuer = norm(card.issuer || '');
    const hay = `${name} ${short} ${issuer} ${norm(card.network || '')}`;
    const words = hay.split(' ');
    let score = 0;
    if (short === query || name === query) score = 100;
    else if (initials(card.name) === qSq || initials(card.short || '') === qSq) score = 90;
    else if (short.startsWith(query) || name.startsWith(query)) score = 80;
    else {
      // every query word must hit (prefix, substring, or small typo)
      let all = true, s = 0;
      for (const w of qWords) {
        if (!w) continue;
        if (words.some(x => x === w)) s += 20;
        else if (words.some(x => x.startsWith(w))) s += 15;
        else if (hay.includes(w)) s += 10;
        else {
          const b = fuzzBudget(w.length);
          if (b && words.some(x => levenshtein(x, w, b) <= b)) s += 6;
          else { all = false; break; }
        }
      }
      if (all) score = 30 + s;
      else if (squash(card.name).includes(qSq) || squash(card.short || '').includes(qSq)) score = 40;
    }
    if (score > 0) scored.push({ card, score: score + (card.popular ? 5 : 0) - (card.discontinued ? 25 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || byPopular(a, b)).map(x => x.card);
}

/** Build a user custom card. rates: { dining: 3, groceries: 2, other: 1 }.
 *  cashBack:true → rates are % ; otherwise points with `cpp` cents per point. */
export function newCustomCard({ name, annualFee = 0, rates = {}, network = 'visa', cashBack = true, cpp = 1, program, issuer = 'My card', art } = {}) {
  const slug = norm(name || 'card').replace(/ /g, '-').slice(0, 24) || 'card';
  const id = `custom-${slug}-${Math.random().toString(36).slice(2, 7)}`;
  const earn = Object.entries(rates)
    .filter(([cat, r]) => cat !== 'other' && Number(r) > 0)
    .map(([cat, r]) => ({ cat, rate: Number(r) }));
  earn.push({ cat: 'other', rate: Number(rates.other) > 0 ? Number(rates.other) : 1 });
  return {
    id, custom: true, name: name || 'My card', short: (name || 'My card').slice(0, 22), issuer, network,
    program: program || (cashBack ? 'CASH' : 'CUSTOM'), cpp: cashBack ? 1 : Number(cpp) || 1,
    annualFee: Number(annualFee) || 0, tier: annualFee > 0 ? 'mid' : 'no-fee',
    art: art || { from: '#3a3f4b', to: '#14161b', ink: '#F6F0E3', finish: 'matte' },
    earn, benefits: [], foreignFee: 0,
  };
}
