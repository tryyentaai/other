// Point the engine at the small fixture data set and give tests a memory-only store.
import { setData } from '../../engine/data.js';
import { FIXTURES } from './data.js';
setData(FIXTURES);

export const ALL_IDS = ['amex-gold', 'chase-sapphire-preferred', 'chase-freedom-flex', 'citi-custom-cash', 'apple-card', 'citi-costco', 'chase-prime-visa', 'capital-one-savor', 'usbank-cash-plus'];

/** Build a state with the given cards (ids or wallet items) and settings overrides. */
export function makeState(cards = ALL_IDS, settings = {}, extra = {}) {
  return {
    v: 1,
    wallet: cards.map(c => (typeof c === 'string' ? { cardId: c } : c)),
    custom: [],
    usage: {},
    settings: { valuation: 'cash', applePay: true, prime: false, ...settings },
    ...extra,
  };
}
