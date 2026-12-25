// Clutch state store: localStorage with in-memory fallback, subscribe/emit,
// versioned schema with a migration hook. Never throws on storage failure.

export const STORAGE_KEY = 'clutch:v1';
export const SCHEMA_VERSION = 1;

export const DEFAULT_STATE = Object.freeze({
  v: 1,
  wallet: [],
  custom: [],
  usage: {},
  settings: { valuation: 'cash', textSize: 'normal', theme: 'dark', motion: 'full', applePay: true, prime: false, name: '' },
  transactions: [],
  onboarded: false,
  recent: [],
  pins: {},
});

const clone = o => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
export const defaultState = () => clone(DEFAULT_STATE);

// ---------- storage adapter ----------
function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    memory: true,
  };
}

function detectStorage() {
  try {
    if (typeof window === 'undefined') return memoryStorage();
    const ls = window.localStorage;
    const t = '__clutch_test__';
    ls.setItem(t, '1');
    ls.removeItem(t);
    return ls;
  } catch {
    return memoryStorage();
  }
}

let storage = detectStorage();
let current = null;
const subs = new Set();

/** Swap the storage backend (tests). Pass null for a fresh memory store. */
export function setStorage(adapter) { storage = adapter || memoryStorage(); current = null; }
export function isPersistent() { return !storage.memory; }

// ---------- migrations ----------
// MIGRATIONS[n] upgrades a state from version n to n+1.
export const MIGRATIONS = {
  // 1: s => { ...; s.v = 2; return s; }
};

export function migrate(raw) {
  let s = raw && typeof raw === 'object' ? raw : {};
  let v = Number(s.v) || 1;
  let guard = 0;
  while (v < SCHEMA_VERSION && MIGRATIONS[v] && guard++ < 50) {
    s = MIGRATIONS[v](s) || s;
    v = Number(s.v) > v ? Number(s.v) : v + 1;
  }
  return normalize(s);
}

/** Fill missing fields with defaults; coerce types so the UI can trust the shape. */
export function normalize(s) {
  const d = defaultState();
  const out = { ...d, ...s };
  out.v = SCHEMA_VERSION;
  out.settings = { ...d.settings, ...(s && typeof s.settings === 'object' ? s.settings : {}) };
  out.wallet = Array.isArray(out.wallet) ? out.wallet.filter(w => w && typeof w.cardId === 'string') : [];
  out.custom = Array.isArray(out.custom) ? out.custom.filter(c => c && typeof c.id === 'string') : [];
  out.usage = out.usage && typeof out.usage === 'object' && !Array.isArray(out.usage) ? out.usage : {};
  out.transactions = Array.isArray(out.transactions) ? out.transactions : [];
  out.recent = Array.isArray(out.recent) ? out.recent : [];
  out.pins = out.pins && typeof out.pins === 'object' ? out.pins : {};
  out.onboarded = !!out.onboarded;
  return out;
}

// ---------- core API ----------
function emit() {
  for (const cb of [...subs]) {
    try { cb(current); } catch (e) { if (typeof console !== 'undefined') console.error('[clutch] subscriber error', e); }
  }
}

export function load() {
  let raw = null;
  try { raw = storage.getItem(STORAGE_KEY); } catch { raw = null; }
  let parsed = null;
  if (raw) { try { parsed = JSON.parse(raw); } catch { parsed = null; } }
  current = migrate(parsed || defaultState());
  return current;
}

/** Current state (loads on first call). Treat as read-only; change it with update(). */
export function get() { return current || load(); }

export function save(state) {
  current = normalize(state);
  try { storage.setItem(STORAGE_KEY, JSON.stringify(current)); }
  catch {
    // Quota exceeded or storage revoked: keep working from memory.
    if (!storage.memory) { const mem = memoryStorage(); try { mem.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* ignore */ } storage = mem; }
  }
  emit();
  return current;
}

/** update(draft => { draft.wallet.push(...) }) — fn may mutate the draft or return a new state. */
export function update(fn) {
  const draft = clone(get());
  const ret = typeof fn === 'function' ? fn(draft) : undefined;
  return save(ret && typeof ret === 'object' ? ret : draft);
}

export function subscribe(cb) {
  subs.add(cb);
  return () => subs.delete(cb);
}

export function exportJSON() {
  return JSON.stringify({ app: 'clutch', exportedAt: new Date().toISOString(), ...get() }, null, 2);
}

/** Restore a backup made with exportJSON(). Returns the new state; throws a friendly Error if the text isn't a Clutch backup. */
export function importJSON(text) {
  let obj;
  try { obj = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error("That file isn't a Clutch backup — it couldn't be read."); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || (!Array.isArray(obj.wallet) && !obj.settings)) {
    throw new Error("That file isn't a Clutch backup.");
  }
  const { app, exportedAt, ...rest } = obj;
  return save(migrate(rest));
}

export function reset() {
  try { storage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  current = defaultState();
  emit();
  return current;
}

/** Remember a search for the "Recent" list (most recent first, max 8, de-duplicated). */
export function addRecent(text) {
  const t = String(text || '').trim();
  if (!t) return get();
  return update(d => {
    d.recent = [t, ...d.recent.filter(r => String(r).toLowerCase() !== t.toLowerCase())].slice(0, 8);
  });
}

// Keep tabs in sync.
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', e => { if (e.key === STORAGE_KEY) { load(); emit(); } });
  }
} catch { /* ignore */ }
