# Turning on Apple Weather (WeatherKit) for Dex

Dex runs on Open-Meteo (NOAA GFS/HRRR blend in the US) plus National Weather Service alerts out of the box.
Apple Weather needs a paid Apple Developer membership and a private signing key. That key can't live in a
public GitHub Pages site, so a tiny free Cloudflare Worker signs requests for the app.

## 1. Apple side (developer.apple.com, ~10 min, needs the $99/yr membership)
1. Certificates, Identifiers & Profiles → **Keys** → `+` → name it "Dex WeatherKit" → check **WeatherKit** → Continue → Register.
   Download the `.p8` file (one-time download) and note the **Key ID**.
2. **Identifiers** → `+` → **Services IDs** → e.g. `com.tryyentaai.dexweather` → Register.
3. Your **Team ID** is top-right of the developer portal (10 characters).

## 2. Cloudflare side (free plan, ~5 min)
```bash
npm i -g wrangler
wrangler login
cd worker
wrangler deploy weatherkit-proxy.js --name dex-weatherkit --compatibility-date 2026-11-01
wrangler secret put WK_TEAM_ID      --name dex-weatherkit
wrangler secret put WK_KEY_ID       --name dex-weatherkit
wrangler secret put WK_SERVICE_ID   --name dex-weatherkit
wrangler secret put WK_PRIVATE_KEY  --name dex-weatherkit   # paste the whole .p8 file, BEGIN/END lines included
```
Check it: open `https://dex-weatherkit.<your-subdomain>.workers.dev/health` → `{"ok":true}`.

## 3. App side
In Dex → ⚙︎ Settings → **Apple Weather proxy** → paste `https://dex-weatherkit.<your-subdomain>.workers.dev` → Test.
The source line at the bottom switches to **Apple Weather** with the required attribution link. If Apple ever
fails, Dex falls back to Open-Meteo automatically and says so.

The Worker only answers requests from `https://tryyentaai.github.io`, caches each ~1 km spot for 10 minutes
(WeatherKit's free tier is 500k calls/month), and never exposes the key.
