// Curated demo fan shown before onboarding: well-known cards with distinct colors.
import { CARDS } from '../data/cards.js';

const PREFERRED = ['amex-platinum', 'amex-gold', 'chase-sapphire-preferred', 'capital-one-venture-x', 'citi-double-cash', 'apple-card', 'chase-freedom-unlimited'];
const ids = new Set(CARDS.map(c => c.id));
const picked = PREFERRED.filter(id => ids.has(id)).slice(0, 5);
for (const c of CARDS) { if (picked.length >= 5) break; if (c.popular && !picked.includes(c.id)) picked.push(c.id); }

export const DEMO_IDS = picked;
