// Clutch — rotating 5% categories (LEDGER).
// Quarter keys are 'YYYY-Qn'. known:false => engine falls back to the base rate with a caveat;
// the user can set the categories themselves (wallet item rotatingOverride).
// cats = category ids; merchants = merchant ids that count even if their category differs
// (e.g. a streaming list); excludeMerchants = merchant ids that do NOT count.

export const ROTATING = {
  'chase-freedom-flex': {
    name: 'Chase Freedom Flex 5% categories',
    activation: true,
    activateUrl: 'https://www.chase.com/freedom',
    activateHow: 'Open the Chase app, tap the Freedom Flex card, and tap "Activate" on the 5% banner. Takes 10 seconds — do it once each quarter.',
    cap: 1500, rate: 5, capPeriod: 'quarter',
    stack: true, // the quarterly bonus is +4% on top of the card's own rate (e.g. Q4 2026 dining = 3% + 4% = 7%)
    quarters: {
      '2026-Q4': {
        cats: ['groceries', 'dining'], merchants: ['american-red-cross'],
        excludeMerchants: ['walmart', 'target', 'costco', 'sams-club', 'bjs'],
        label: 'Grocery stores, restaurants & American Red Cross donations',
        note: 'Walmart, Target and warehouse clubs do not count. Grocery delivery counts. Dining stacks with the card\'s 3% for 7% total on Freedom Flex. Activate by Dec 14, 2026.',
        known: true, activateBy: '2026-12-14',
        source: 'https://media.chase.com/news/chase-freedom-2026-q4-categories',
      },
      '2027-Q1': {
        cats: ['groceries'],
        merchants: ['netflix', 'hulu', 'disney-plus', 'espn-plus', 'max', 'peacock', 'paramount-plus', 'apple-tv', 'apple-music',
          'spotify', 'youtube-tv', 'youtube-premium', 'sling', 'fubo', 'siriusxm'], // Chase's list (no Prime Video); also Pandora, Showtime, Vudu
        excludeMerchants: ['walmart', 'target', 'costco', 'sams-club', 'bjs'],
        label: 'Grocery stores & top streaming services',
        note: 'Grocery stores exclude Walmart and Target. Streaming is limited to select services. Activate by March 14, 2027.',
        known: true, activateBy: '2027-03-14',
        source: 'https://media.chase.com/news/chase-freedom-2027-q1-categories',
      },
      '2027-Q2': {
        cats: ['gas', 'ev_charging', 'transit', 'entertainment'],
        label: 'Gas & EV charging, public transit, live entertainment',
        note: 'Previewed by Chase (reported by NerdWallet Dec 15, 2026) — confirm in the Chase app before relying on it.',
        known: true, tentative: true,
        source: 'https://www.nerdwallet.com/credit-cards/news/chase-bonus-categories-q2-2027',
      },
      '2027-Q3': { cats: [], label: 'Not announced yet', known: false },
      '2027-Q4': { cats: [], label: 'Not announced yet', known: false },
    },
  },

  'discover-it': {
    name: 'Discover it 5% categories',
    activation: true,
    activateUrl: 'https://www.discover.com/credit-cards/cashback-bonus/',
    activateHow: 'Open the Discover (or Capital One, if your account has moved) app and tap "Activate" on the 5% Cashback Bonus. Activation is not retroactive — do it before you shop.',
    cap: 1500, rate: 5, capPeriod: 'quarter',
    quarters: {
      '2026-Q4': {
        cats: ['dining', 'entertainment', 'utilities'],
        label: 'Restaurants, entertainment & utilities',
        known: true,
        source: 'https://awardwallet.com/news/cash-back/discover-cashback-calendar/',
      },
      '2027-Q1': {
        cats: ['groceries', 'home_improvement', 'department_stores'],
        label: 'Grocery stores, home improvement & department stores',
        note: 'Activation opened Dec 1, 2026. 5% on up to $1,500 combined, then 1%.',
        known: true,
        source: 'https://www.nerdwallet.com/credit-cards/news/discover-q1-2027-categories',
      },
      '2027-Q2': { cats: [], label: 'Not announced yet', known: false },
      '2027-Q3': { cats: [], label: 'Not announced yet', known: false },
      '2027-Q4': { cats: [], label: 'Not announced yet', known: false },
    },
  },
};

export function quarterKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}
