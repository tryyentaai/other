// Cloudflare Worker: signs Apple WeatherKit REST requests so the private key never touches GitHub Pages.
// Secrets (wrangler secret put …): WK_TEAM_ID, WK_KEY_ID, WK_SERVICE_ID, WK_PRIVATE_KEY (contents of the .p8)
// Var: ALLOWED_ORIGIN (default https://tryyentaai.github.io)
// GET /weather?lat=..&lon=..&country=US  →  WeatherKit JSON (currentWeather, forecastDaily, forecastHourly, forecastNextHour, weatherAlerts)

let cachedToken = null; // { jwt, exp }

export default {
  async fetch(req, env, ctx) {
    const origin = env.ALLOWED_ORIGIN || 'https://tryyentaai.github.io';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Vary': 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true }, 200, cors);
    if (url.pathname !== '/weather') return json({ error: 'not found' }, 404, cors);

    // Browsers always send Origin on these cross-site fetches; anything else isn't the app.
    if (req.headers.get('Origin') !== origin) return json({ error: 'origin not allowed' }, 403, cors);
    try { return await handle(url, env, ctx, cors); }
    catch (e) { return json({ error: 'proxy error', detail: String(e && e.message || e).slice(0, 200) }, 500, cors); }
  },
};

async function handle(url, env, ctx, cors) {
  {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'bad lat/lon' }, 400, cors);
    const country = (url.searchParams.get('country') || '').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();

    // Round to ~1 km so nearby lookups share a cache entry.
    const rl = lat.toFixed(2), ro = lon.toFixed(2);
    const cacheKey = new Request(`https://cache.dex/weather/${rl}/${ro}/${country}`);
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) return withHeaders(hit, cors);

    const sets = ['currentWeather', 'forecastDaily', 'forecastHourly', 'forecastNextHour'];
    if (country) sets.push('weatherAlerts');
    const wk = new URL(`https://weatherkit.apple.com/api/v1/weather/en/${rl}/${ro}`);
    wk.searchParams.set('dataSets', sets.join(','));
    wk.searchParams.set('timezone', url.searchParams.get('tz') || 'UTC');
    if (country) wk.searchParams.set('countryCode', country);

    const jwt = await token(env);
    const r = await fetch(wk, { headers: { Authorization: `Bearer ${jwt}` } });
    if (!r.ok) return json({ error: `weatherkit ${r.status}`, detail: (await r.text()).slice(0, 300) }, 502, cors);
    const body = await r.json();
    body.attribution = { label: 'Apple Weather', url: 'https://weatherkit.apple.com/legal-attribution.html' };
    const res = json(body, 200, { ...cors, 'Cache-Control': 'public, max-age=600' });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  }
}

async function token(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.jwt;
  const header = { alg: 'ES256', kid: env.WK_KEY_ID, id: `${env.WK_TEAM_ID}.${env.WK_SERVICE_ID}` };
  const exp = now + 3600;
  const payload = { iss: env.WK_TEAM_ID, iat: now, exp, sub: env.WK_SERVICE_ID };
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const input = `${enc(header)}.${enc(payload)}`;
  const pem = env.WK_PRIVATE_KEY.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  // WebCrypto returns raw r||s (64 bytes) — exactly what JWS ES256 wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input)));
  cachedToken = { jwt: `${input}.${b64url(sig)}`, exp };
  return cachedToken.jwt;
}

function b64url(bytes) {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
function withHeaders(res, headers) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}
