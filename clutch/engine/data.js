// Clutch engine — data access layer.
// Loads the LEDGER data modules (data/*.js) once, tolerates any of them being
// missing or broken (the app still boots with whatever loaded), and lets tests
// inject fixture data with setData(). Every engine module reads data through
// getData()/idx() so an injected data set is picked up everywhere.

const EMPTY = () => ({ CATEGORIES: [], PARENT: {}, EVERYDAY: null, CARDS: [], MERCHANTS: [], ROTATING: {}, PROGRAMS: {}, META: {} });

let DATA = EMPTY();
let version = 0;
let cache = null;
export const loadErrors = [];

async function loadReal() {
  const files = [
    ['categories', () => import('../data/categories.js')],
    ['cards', () => import('../data/cards.js')],
    ['merchants', () => import('../data/merchants.js')],
    ['rotating', () => import('../data/rotating.js')],
    ['programs', () => import('../data/programs.js')],
  ];
  const settled = await Promise.allSettled(files.map(([, f]) => f()));
  const d = EMPTY();
  settled.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      loadErrors.push({ file: files[i][0], error: String(r.reason && r.reason.message || r.reason) });
      return;
    }
    const m = r.value;
    if (m.CATEGORIES) d.CATEGORIES = m.CATEGORIES;
    if (m.PARENT) d.PARENT = m.PARENT;
    if (m.CARDS) d.CARDS = m.CARDS;
    if (m.MERCHANTS) d.MERCHANTS = m.MERCHANTS;
    if (m.ROTATING) d.ROTATING = m.ROTATING;
    if (m.PROGRAMS) d.PROGRAMS = m.PROGRAMS;
    if (m.EVERYDAY) d.EVERYDAY = m.EVERYDAY;
    for (const k of ['VALUATIONS_AS_OF', 'VALUATIONS_SOURCE', 'DATA_VERIFIED', 'VERIFIED']) if (m[k] != null) d.META[k] = m[k];
  });
  if (loadErrors.length && typeof console !== 'undefined' && !(globalThis.process && process.env && process.env.CLUTCH_QUIET)) {
    // Not fatal: the engine works with partial data (tests inject fixtures).
    console.warn('[clutch] some data modules failed to load:', loadErrors.map(e => e.file + ': ' + e.error).join('; '));
  }
  return d;
}

DATA = await loadReal();
export const realDataLoaded = loadErrors.length === 0;

/** Current data set. */
export function getData() { return DATA; }

/** Replace (or partially override) the data set — used by tests and custom data. */
export function setData(d, { merge = false } = {}) {
  DATA = merge ? { ...DATA, ...d } : { ...EMPTY(), ...d };
  version++;
  cache = null;
}

export function dataVersion() { return version; }

// ---------- normalisation helpers shared by all modules ----------

/** Lower-case, strip accents/apostrophes, & → and, non-alphanumerics → single spaces. */
export function norm(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[®™©]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
export const squash = s => norm(s).replace(/ /g, '');

/** Indexes over the current data set (rebuilt when setData() is called). */
export function idx() {
  if (cache) return cache;
  const D = DATA;
  const catById = Object.create(null);
  for (const c of D.CATEGORIES || []) if (c && c.id) catById[c.id] = c;
  const cardById = Object.create(null);
  for (const c of D.CARDS || []) if (c && c.id) cardById[c.id] = c;
  const merchById = Object.create(null);
  for (const m of D.MERCHANTS || []) if (m && m.id) merchById[m.id] = m;
  cache = {
    catById, cardById, merchById,
    parent: D.PARENT || {},
    programs: D.PROGRAMS || {},
    rotating: D.ROTATING || {},
    cards: D.CARDS || [],
    merchants: D.MERCHANTS || [],
    categories: D.CATEGORIES || [],
    everyday: Array.isArray(D.EVERYDAY) ? D.EVERYDAY : null,
    v: version,
    extra: Object.create(null), // per-module lazily built indexes
  };
  return cache;
}

/** Memoize a derived index on the current data version. */
export function memo(key, build) {
  const I = idx();
  if (!(key in I.extra)) I.extra[key] = build(I);
  return I.extra[key];
}

/** [cat, parent, ..., 'other'] without duplicates. */
export function catChain(cat) {
  const { parent } = idx();
  const chain = [];
  let c = cat || 'other';
  let guard = 0;
  while (c && !chain.includes(c) && guard++ < 6) { chain.push(c); c = parent[c]; }
  if (!chain.includes('other')) chain.push('other');
  return chain;
}

export function catLabel(id) {
  const c = idx().catById[id];
  if (c && c.label) return c.label;
  if (!id) return 'Everything else';
  return id.replace(/_/g, ' ').replace(/^./, ch => ch.toUpperCase());
}

export function merchantById(id) { return id ? idx().merchById[id] || null : null; }
