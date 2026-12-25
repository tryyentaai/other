// Small fixture data set modeled exactly on the SPEC data contracts.
// Used by engine unit tests so they don't depend on the full LEDGER data.

export const CATEGORIES = [
  ['dining', 'Restaurants', ['dinner', 'restaurant', 'takeout', 'coffee']],
  ['groceries', 'Groceries', ['grocery', 'supermarket']],
  ['gas', 'Gas stations', ['gas', 'fuel']],
  ['ev_charging', 'EV charging', ['charging']],
  ['travel', 'Travel', ['travel', 'trip']],
  ['flights', 'Flights', ['flight', 'airfare']],
  ['hotels', 'Hotels', ['hotel', 'motel']],
  ['car_rental', 'Car rentals', ['rental car']],
  ['transit', 'Transit', ['train', 'parking']],
  ['rideshare', 'Rideshare', ['taxi', 'rideshare']],
  ['streaming', 'Streaming', ['streaming']],
  ['drugstores', 'Drugstores', ['pharmacy']],
  ['online_retail', 'Online shopping', ['online shopping']],
  ['wholesale', 'Warehouse clubs', ['warehouse club']],
  ['home_improvement', 'Home improvement', ['hardware store']],
  ['entertainment', 'Entertainment', ['movies', 'concert']],
  ['phone_internet', 'Phone & internet', ['phone bill']],
  ['utilities', 'Utilities', ['electric bill']],
  ['department_stores', 'Department stores', ['department store']],
  ['fitness', 'Gyms & fitness', ['gym']],
  ['other', 'Everything else', []],
].map(([id, label, synonyms]) => ({ id, label, emoji: null, icon: id, blurb: '', synonyms }));

export const PARENT = { flights: 'travel', hotels: 'travel', car_rental: 'travel', transit: 'travel', rideshare: 'travel' };
export const EVERYDAY = ['dining', 'groceries', 'gas', 'online_retail', 'travel', 'drugstores', 'streaming', 'wholesale', 'entertainment', 'other'];

export const PROGRAMS = {
  MR: { name: 'Amex Membership Rewards', short: 'Amex points', unit: 'points', cashCpp: 0.6, travelCpp: 1.6 },
  UR: { name: 'Chase Ultimate Rewards', short: 'Chase points', unit: 'points', cashCpp: 1.0, travelCpp: 1.5 },
  CASH: { name: 'Cash back', short: 'cash back', unit: '%', cashCpp: 1, travelCpp: 1 },
  AMAZON: { name: 'Amazon Rewards', short: 'Amazon cash back', unit: '%', cashCpp: 1, travelCpp: 1 },
};

const art = { from: '#444', to: '#111', ink: '#fff', finish: 'matte' };

export const CARDS = [
  {
    id: 'amex-gold', name: 'American Express® Gold Card', short: 'Amex Gold', issuer: 'American Express', network: 'amex', program: 'MR',
    annualFee: 325, art, popular: true, tier: 'premium',
    earn: [
      { cat: 'dining', rate: 4, cap: { amount: 50000, period: 'year' }, after: 1, note: 'Restaurants worldwide' },
      { cat: 'groceries', rate: 4, cap: { amount: 25000, period: 'year' }, after: 1, note: 'US supermarkets' },
      { cat: 'flights', rate: 3, note: 'Booked directly with airlines or on Amex Travel' },
      { cat: 'hotels', rate: 2, via: 'portal', note: 'Prepaid hotels on Amex Travel' },
      { cat: 'other', rate: 1 },
    ],
    benefits: [
      { id: 'amex-gold-uber', name: 'Uber Cash', amount: 10, period: 'month', merchants: ['uber', 'uber-eats'], how: 'Add the card to Uber' },
      { id: 'amex-gold-dining', name: 'Dining credit', amount: 10, period: 'month', merchants: ['grubhub', 'cheesecake-factory'], how: 'Pay with the card', enroll: true },
      { id: 'amex-gold-resy', name: 'Resy credit', amount: 50, period: 'half', merchants: [], how: 'Dine at Resy restaurants', enroll: true },
    ],
    foreignFee: 0, verified: '2026-12', source: 'https://www.americanexpress.com',
  },
  {
    id: 'chase-sapphire-preferred', name: 'Chase Sapphire Preferred® Card', short: 'Sapphire Preferred', issuer: 'Chase', network: 'visa', program: 'UR',
    annualFee: 95, art, popular: true, tier: 'mid',
    earn: [
      { cat: 'travel', rate: 5, via: 'portal', note: 'Travel booked through Chase Travel' },
      { cat: 'dining', rate: 3 },
      { cat: 'streaming', rate: 3 },
      { cat: 'travel', rate: 2 },
      { cat: 'other', rate: 1 },
    ],
    benefits: [{ id: 'csp-hotel', name: 'Hotel credit', amount: 50, period: 'cardyear', merchants: [], how: 'Book a hotel through Chase Travel' }],
    foreignFee: 0, verified: '2026-12', source: 'https://creditcards.chase.com',
  },
  {
    id: 'chase-freedom-flex', name: 'Chase Freedom Flex®', short: 'Freedom Flex', issuer: 'Chase', network: 'mastercard', program: 'UR',
    annualFee: 0, art, popular: true, tier: 'no-fee', rotating: 'chase-freedom-flex',
    earn: [
      { cat: 'travel', rate: 5, via: 'portal' },
      { cat: 'dining', rate: 3 },
      { cat: 'drugstores', rate: 3 },
      { cat: 'other', rate: 1 },
    ],
    benefits: [], foreignFee: 3, verified: '2026-12', source: 'https://creditcards.chase.com',
  },
  {
    id: 'citi-custom-cash', name: 'Citi Custom Cash® Card', short: 'Custom Cash', issuer: 'Citi', network: 'mastercard', program: 'CASH',
    annualFee: 0, art, popular: true, tier: 'no-fee',
    topCategory: { options: ['dining', 'groceries', 'gas', 'transit', 'streaming', 'drugstores', 'home_improvement', 'fitness', 'entertainment', 'travel'], rate: 5, cap: { amount: 500, period: 'month' } },
    earn: [{ cat: 'other', rate: 1 }],
    benefits: [], foreignFee: 3, verified: '2026-12', source: 'https://www.citi.com',
  },
  {
    id: 'apple-card', name: 'Apple Card', short: 'Apple Card', issuer: 'Goldman Sachs', network: 'mastercard', program: 'CASH',
    annualFee: 0, art, popular: true, tier: 'no-fee',
    earn: [
      { merchants: ['apple'], rate: 3 },
      { merchants: ['uber', 'uber-eats', 'walgreens', 'exxon'], rate: 3, requires: 'apple_pay' },
      { cat: 'other', rate: 2, requires: 'apple_pay' },
      { cat: 'other', rate: 1 },
    ],
    benefits: [], foreignFee: 0, verified: '2026-12', source: 'https://www.apple.com/apple-card/',
  },
  {
    id: 'citi-costco', name: 'Costco Anywhere Visa® Card by Citi', short: 'Costco Visa', issuer: 'Citi', network: 'visa', program: 'CASH',
    annualFee: 0, art, popular: true, tier: 'no-fee',
    earn: [
      { merchants: ['costco-gas'], rate: 5, cap: { amount: 7000, period: 'year' }, after: 1 },
      { cat: 'gas', rate: 4, cap: { amount: 7000, period: 'year' }, after: 1 },
      { cat: 'ev_charging', rate: 4 },
      { cat: 'dining', rate: 3 },
      { cat: 'travel', rate: 3 },
      { merchants: ['costco'], rate: 2 },
      { cat: 'other', rate: 1 },
    ],
    benefits: [], foreignFee: 0, verified: '2026-12', source: 'https://www.citi.com',
  },
  {
    id: 'chase-prime-visa', name: 'Prime Visa', short: 'Prime Visa', issuer: 'Chase', network: 'visa', program: 'AMAZON',
    annualFee: 0, art, popular: true, tier: 'no-fee',
    earn: [
      { merchants: ['amazon', 'whole-foods'], rate: 5, requires: 'prime' },
      { merchants: ['amazon', 'whole-foods'], rate: 3 },
      { cat: 'dining', rate: 2 }, { cat: 'gas', rate: 2 }, { cat: 'transit', rate: 2 },
      { cat: 'other', rate: 1 },
    ],
    benefits: [], foreignFee: 0, verified: '2026-12', source: 'https://www.amazon.com',
  },
  {
    id: 'capital-one-savor', name: 'Capital One Savor Cash Rewards', short: 'Savor', issuer: 'Capital One', network: 'mastercard', program: 'CASH',
    annualFee: 0, art, popular: true, tier: 'no-fee',
    earn: [
      { cat: 'dining', rate: 3 }, { cat: 'entertainment', rate: 3 }, { cat: 'streaming', rate: 3 },
      { cat: 'groceries', rate: 3, exclude: ['walmart', 'target'] },
      { cat: 'hotels', rate: 5, via: 'portal' }, { cat: 'car_rental', rate: 5, via: 'portal' },
      { cat: 'other', rate: 1 },
    ],
    benefits: [], foreignFee: 0, verified: '2026-12', source: 'https://www.capitalone.com',
  },
  {
    id: 'usbank-cash-plus', name: 'U.S. Bank Cash+® Visa Signature® Card', short: 'Cash+', issuer: 'U.S. Bank', network: 'visa', program: 'CASH',
    annualFee: 0, art, popular: false, tier: 'no-fee',
    chooseCategory: { options: ['utilities', 'phone_internet', 'fitness', 'department_stores', 'streaming', 'home_improvement', 'entertainment'], picks: 2, rate: 5, cap: { amount: 2000, period: 'quarter' } },
    chooseCategory2: { options: ['gas', 'dining', 'groceries'], rate: 2, alsoCovers: { gas: ['ev_charging'] } },
    earn: [{ cat: 'other', rate: 1 }],
    benefits: [], foreignFee: 3, verified: '2026-12', source: 'https://www.usbank.com',
  },
];

const M = (id, name, cat, aliases = [], extra = {}) => ({ id, name, cat, aliases, osm: { brand: [name] }, ...extra });
export const MERCHANTS = [
  M('starbucks', 'Starbucks', 'dining', ['starbucks store', 'sbux']),
  M('costco', 'Costco', 'wholesale', ['costco whse', 'costco wholesale'], { accepts: ['visa'], notes: 'Costco stores only take Visa' }),
  M('costco-gas', 'Costco Gas', 'gas', ['costco gas', 'costco fuel'], { accepts: ['visa'] }),
  M('amazon', 'Amazon', 'online_retail', ['amazon.com', 'amzn mktp', 'amzn'], {}),
  M('whole-foods', 'Whole Foods Market', 'groceries', ['whole foods', 'wholefds']),
  M('uber', 'Uber', 'rideshare', ['uber trip', 'uber *trip']),
  M('uber-eats', 'Uber Eats', 'dining', ['uber eats', 'ubereats']),
  M('apple', 'Apple', 'online_retail', ['apple.com/bill', 'apple store', 'itunes']),
  M('target', 'Target', 'other', ['target.com']),
  M('walmart', 'Walmart', 'other', ['wal-mart', 'wm supercenter']),
  M('shell', 'Shell', 'gas', ['shell oil']),
  M('exxon', 'Exxon', 'gas', ['exxonmobil', 'exxon mobil']),
  M('cvs', 'CVS Pharmacy', 'drugstores', ['cvs/pharmacy', 'cvs']),
  M('walgreens', 'Walgreens', 'drugstores', []),
  M('netflix', 'Netflix', 'streaming', ['netflix.com']),
  M('delta', 'Delta Air Lines', 'flights', ['delta air']),
  M('marriott', 'Marriott', 'hotels', []),
  M('harris-teeter', 'Harris Teeter', 'groceries', []),
  M('chipotle', 'Chipotle', 'dining', ['chipotle mexican grill']),
  M('mcdonalds', "McDonald's", 'dining', ['mcdonalds']),
  M('blue-bottle', 'Blue Bottle Coffee', 'dining', ['blue bottle']),
  M('trader-joes', "Trader Joe's", 'groceries', ['trader joe']),
  M('home-depot', 'The Home Depot', 'home_improvement', ['home depot']),
  M('grubhub', 'Grubhub', 'dining', ['grubhub']),
  M('seven-eleven', '7-Eleven', 'gas', ['7 eleven', '7-eleven']),
  M('subway', 'Subway', 'dining', []),
];

export const ROTATING = {
  'chase-freedom-flex': {
    name: 'Chase Freedom Flex 5% categories', activation: true, cap: 1500, rate: 5,
    quarters: {
      '2026-Q3': { cats: ['gas', 'ev_charging'], merchants: [], label: 'Gas & EV charging', known: true },
      '2026-Q4': { cats: ['groceries', 'fitness'], merchants: ['target'], excludeMerchants: ['walmart'], label: 'Groceries, gyms & Target', known: true },
      '2027-Q1': { cats: [], label: 'Not announced yet', known: false },
    },
  },
};

export const FIXTURES = { CATEGORIES, PARENT, EVERYDAY, PROGRAMS, CARDS, MERCHANTS, ROTATING };
