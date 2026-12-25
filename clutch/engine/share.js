// Share a wallet as a compact link / QR code ("set up Mom's wallet and send it").
// Format: "<version>." + base64url(JSON) with short keys.
import { idx } from './data.js';

const VERSION = '1';
const CAT_RE = /^[a-z_]{2,30}$/;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  let t = s.replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const clip = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

function compactCustom(c) {
  return {
    i: c.id, n: clip(c.name, 40), f: Number(c.annualFee) || 0, k: c.network || 'visa', p: c.program || 'CASH', c: c.cpp,
    e: (c.earn || []).filter(r => r.cat && Number(r.rate) > 0).map(r => [r.cat, Number(r.rate)]),
  };
}
function expandCustom(x) {
  if (!x || typeof x.i !== 'string' || !/^custom-[a-z0-9-]{1,60}$/.test(x.i)) return null;
  const earn = (Array.isArray(x.e) ? x.e : []).filter(r => Array.isArray(r) && CAT_RE.test(r[0]) && Number(r[1]) > 0 && Number(r[1]) < 100)
    .map(([cat, rate]) => ({ cat, rate: Number(rate) }));
  if (!earn.some(r => r.cat === 'other')) earn.push({ cat: 'other', rate: 1 });
  return {
    id: x.i, custom: true, name: clip(x.n, 40) || 'My card', short: clip(x.n, 22) || 'My card', issuer: 'My card',
    network: ['visa', 'mastercard', 'amex', 'discover'].includes(x.k) ? x.k : 'visa', program: typeof x.p === 'string' ? clip(x.p, 20) : 'CASH',
    cpp: Number(x.c) > 0 ? Number(x.c) : 1, annualFee: Math.max(0, Number(x.f) || 0), earn, benefits: [], foreignFee: 0,
    art: { from: '#3a3f4b', to: '#14161b', ink: '#F6F0E3', finish: 'matte' },
  };
}

/** Compact, URL-safe encoding of the wallet (+ rewards style, Apple Pay/Prime toggles, optional usage). */
export function encodeWallet(state, { includeUsage = false, from } = {}) {
  const s = state || {};
  const w = (s.wallet || []).map(item => {
    const arr = [item.cardId, item.nickname || 0, item.choice || 0, item.openedAt || 0];
    if (item.rotatingOverride && Object.keys(item.rotatingOverride).length) arr[4] = item.rotatingOverride;
    while (arr.length > 1 && !arr[arr.length - 1]) arr.pop();
    return arr.length === 1 ? arr[0] : arr;
  });
  const st = s.settings || {};
  const payload = { w };
  if (st.valuation === 'travel') payload.t = 1;
  if (st.applePay === false) payload.a = 0;
  if (st.prime) payload.p = 1;
  const sender = from != null ? from : st.name;
  if (sender) payload.f = clip(sender, 30);
  const usedCustom = new Set((s.wallet || []).map(i => i.cardId).filter(id => String(id).startsWith('custom-')));
  const customs = (s.custom || []).filter(c => usedCustom.has(c.id)).map(compactCustom);
  if (customs.length) payload.c = customs;
  if (includeUsage && s.usage && Object.keys(s.usage).length) payload.u = s.usage;
  return VERSION + '.' + b64urlEncode(JSON.stringify(payload));
}

/** Decode a share string (raw, "#w=…", or a full URL). Returns a partial state or null if invalid.
 *  { wallet, custom, settings:{valuation, applePay, prime}, usage?, meta:{ from, dropped:[ids], count } } */
export function decodeWallet(str) {
  try {
    let s = String(str || '').trim();
    const m = /[#&?]w=([^&#\s]+)/.exec(s);
    if (m) s = m[1];
    s = decodeURIComponent(s);
    const dot = s.indexOf('.');
    if (dot < 1) return null;
    const ver = s.slice(0, dot);
    if (ver !== VERSION) return null;
    const obj = JSON.parse(b64urlDecode(s.slice(dot + 1)));
    if (!obj || !Array.isArray(obj.w)) return null;
    const custom = (Array.isArray(obj.c) ? obj.c : []).map(expandCustom).filter(Boolean);
    const known = id => !!idx().cardById[id] || custom.some(c => c.id === id);
    const catOk = c => typeof c === 'string' && CAT_RE.test(c);
    const wallet = [], dropped = [];
    for (const e of obj.w.slice(0, 40)) {
      const a = Array.isArray(e) ? e : [e];
      const cardId = typeof a[0] === 'string' ? a[0] : null;
      if (!cardId || !known(cardId)) { if (cardId) dropped.push(cardId); continue; }
      const item = { cardId };
      if (a[1]) item.nickname = clip(a[1], 40);
      if (a[2]) {
        const ch = Array.isArray(a[2]) ? a[2].filter(catOk) : catOk(a[2]) ? a[2] : null;
        if (ch && (!Array.isArray(ch) || ch.length)) item.choice = ch;
      }
      if (a[3] && YM_RE.test(a[3])) item.openedAt = a[3];
      if (a[4] && typeof a[4] === 'object' && !Array.isArray(a[4])) {
        const ro = {};
        for (const [k, v] of Object.entries(a[4])) if (/^\d{4}-Q[1-4]$/.test(k) && Array.isArray(v)) ro[k] = v.filter(x => typeof x === 'string' && /^[a-z0-9_-]{2,40}$/.test(x));
        if (Object.keys(ro).length) item.rotatingOverride = ro;
      }
      wallet.push(item);
    }
    const out = {
      wallet,
      custom: custom.filter(c => wallet.some(w => w.cardId === c.id)),
      settings: { valuation: obj.t ? 'travel' : 'cash', applePay: obj.a !== 0, prime: obj.p === 1 },
      meta: { from: obj.f ? clip(obj.f, 30) : '', dropped, count: wallet.length, v: VERSION },
    };
    if (obj.u && typeof obj.u === 'object' && !Array.isArray(obj.u)) out.usage = obj.u;
    return out;
  } catch {
    return null;
  }
}

/** Merge a decoded share into a store draft: store.update(d => mergeShared(d, partial)). Replaces the wallet. */
export function mergeShared(draft, partial) {
  if (!partial) return draft;
  draft.wallet = partial.wallet.map(w => ({ ...w }));
  const ids = new Set(partial.custom.map(c => c.id));
  draft.custom = [...(draft.custom || []).filter(c => !ids.has(c.id)), ...partial.custom];
  draft.settings = { ...draft.settings, ...partial.settings };
  if (partial.usage) draft.usage = partial.usage;
  draft.onboarded = true;
  return draft;
}

export function shareUrl(state, base, opts) {
  let b = base;
  if (!b) {
    try { b = location.origin + location.pathname; } catch { b = 'https://tryyentaai.github.io/other/clutch/'; }
  }
  return b.replace(/#.*$/, '') + '#w=' + encodeWallet(state, opts || {});
}

/** QR code as an SVG string (needs vendor/qrcode.js loaded as a global). Returns null if unavailable. */
export function qrSvg(text, size = 256, { dark = '#0D0C0A', light = '#F6F0E3', margin = 4, ecl = 'M' } = {}) {
  const qrcode = globalThis.qrcode;
  if (typeof qrcode !== 'function') return null;
  let qr;
  try {
    qr = qrcode(0, ecl);
    qr.addData(String(text));
    qr.make();
  } catch {
    try { qr = qrcode(0, 'L'); qr.addData(String(text)); qr.make(); } catch { return null; }
  }
  const n = qr.getModuleCount();
  const dim = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c++; continue; }
      let run = 1;
      while (c + run < n && qr.isDark(r, c + run)) run++;
      d += `M${c + margin} ${r + margin}h${run}v1h-${run}z`;
      c += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${dim}" height="${dim}" fill="${light}"/><path fill="${dark}" d="${d}"/></svg>`;
}
