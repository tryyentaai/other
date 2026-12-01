# Dex Weather — team contract

A weather web app (GitHub Pages PWA at tryyentaai.github.io/other/dex-weather/) whose centerpiece is
**Dex Gale**, an original deadpan weatherman. You search a place (or use your location); Dex rolls over
to a paper street map taped to the studio glass, finds the place, highlights it in yellow highlighter,
drops a red star, and walks you through the forecast. Every number he says comes from data on screen.

## Look & feel (from the reference photo — vibe only, never a likeness of the real person)
- Bright LA office: glass wall, paper street map taped with **blue painter's tape**, **yellow highlighter**
  district fill, a small **red star** marker, mesh office chair with a white sea-life print seat cover.
- Dex: original cartoon man, late 30s. Messy dark-brown curls, scruffy short beard, heavy-lidded deadpan
  eyes, faint smirk. Red/blue plaid flannel, top buttons undone, sleeves rolled. Dark pants. Phone in hand.
  Energy: unbothered, dry, warm underneath. Confident, never loud. Not a sports-bro / barstool voice.
- Palette: paper #fbfaf6, ink #1d2433, tape blue #3e8ede, highlighter #f3ef6b, plaid red #c9383f,
  plaid navy #2a3570, star red #d9302c, sky gradients change with condition/time of day.
- Type: system UI sans for UI ("-apple-system, Inter, Segoe UI"), Dex's bubble in a hand-ish feel is NOT
  needed — keep it clean, 17px.

## Files (ES modules, no build step, no framework)
| File | Owner | Purpose |
|---|---|---|
| index.html, styles.css, app.js | Lead | Shell, stage, bubble, briefing flow, dashboard |
| providers.js | Lead | Open-Meteo, WeatherKit (via proxy), NWS alerts, AQI, geocoding → normalized Forecast |
| map.js | Lead | Leaflet paper map, highlighter boundary, star, fly-to; exposes target screen point |
| fmt.js, conditions.js | Lead (done first) | Unit formatting, time formatting, condition keys |
| dex.js | Character agent | Dex SVG + animation API (below) |
| script.js | Voice agent | Forecast → briefing beats + Ask-Dex answers (below) |
| tests/*.test.js | Voice agent (+QA) | `node --test tests/` |
| worker/weatherkit-proxy.js | Lead | Cloudflare Worker that signs Apple WeatherKit JWTs |

## Normalized Forecast (all providers produce exactly this)
All times are **epoch milliseconds (UTC)**. Format for display with `fmt.js` using `place.tz` (IANA).
All quantities are **metric**: °C, km/h, mm, km, hPa. Convert only at display via `fmt.js`.
```js
{
  source: 'open-meteo' | 'weatherkit',
  sourceLabel: 'Open-Meteo (NOAA GFS/HRRR blend)' | 'Apple Weather',
  fetchedAt: 1733070000000,
  place: { name:'Waxhaw', admin1:'North Carolina', country:'United States', countryCode:'US',
           lat:34.92, lon:-80.74, tz:'America/New_York' },
  now: { epoch, tempC, feelsC, humidity /*0-100*/, dewC, windKph, gustKph, windDeg, cond /*key*/,
         cloud /*0-100*/, precipMm /*current rate-ish, last hr*/, isDay /*bool*/, uv, visibilityKm|null,
         pressureHpa|null },
  nextHour: null | { minutes: [{ epoch, mmHr /*intensity*/, chance /*0-100|null*/ }] }, // 15-min or 1-min steps, ~2h
  hourly: [{ epoch, tempC, feelsC, pop /*0-100*/, precipMm, cond, windKph, gustKph, uv, isDay, humidity }], // starts at current hour, 48 entries
  daily:  [{ epoch /*local midnight*/, hiC, loC, feelsHiC, feelsLoC, pop, precipMm, snowCm, cond,
             windKph, gustKph, uvMax, sunrise /*epoch|null*/, sunset /*epoch|null*/ }], // 10 entries, [0] = today
  aqi: null | { usAqi, pm25 },
  alerts: [{ event, severity /*Extreme|Severe|Moderate|Minor|Unknown*/, urgency, headline, description,
             instruction, onset /*epoch|null*/, ends /*epoch|null*/, sender, url|null }]
}
```
Condition keys (conditions.js): clear, mostly-clear, partly-cloudy, mostly-cloudy, cloudy, fog, haze,
smoke, drizzle, rain-light, rain, rain-heavy, freezing-rain, sleet, snow-light, snow, snow-heavy,
thunder, thunder-severe, hail, windy. Each has `{ label, icon, wet:bool, frozen:bool, storm:bool }`.

## dex.js API (character agent)
```js
import { mountDex } from './dex.js';
const dex = mountDex(containerEl);      // injects inline SVG, starts idle loop (blink, breathe, chair sway)
dex.setPose('sit' | 'stand' | 'point' | 'shrug' | 'lean');   // animated transitions, ~400ms
dex.setMood('chill' | 'pleased' | 'serious' | 'smirk' | 'concerned' | 'sleepy');  // brows/eyes/mouth
dex.setOutfit({ sunglasses, umbrella, beanie, scarf, fan, raincoat });            // booleans, any combo
dex.setTalking(true|false);             // mouth flap loop while bubble types / TTS speaks
dex.pointAt(x, y);                      // page coords; rotates pointing arm toward target (in 'point' pose)
dex.react('nod' | 'eyebrow' | 'sigh' | 'lookup' | 'sip');    // one-shot gesture, returns Promise
dex.rollTo(xPercent);                   // slides Dex (chair and all) horizontally within container, Promise
dex.el                                  // root element
```
Must respect `prefers-reduced-motion` (no rolling/sway, instant pose changes). Pure SVG + CSS/JS
transforms, no external assets. Also export `dexIconSVG()` returning a square app-icon SVG string (head
on tape-blue background).

## script.js API (voice agent)
```js
import { briefing, answer, greeting, foundLine, QUESTIONS } from './script.js';
briefing(fc, { units:'us'|'metric' }) → Beat[]
Beat = { id, title, lines:[string] /*1–3 short sentences, each ≤ ~140 chars*/, mood, outfit, pose,
         fx:'none'|'rain'|'snow'|'sun'|'wind'|'storm'|'fog'|'night', card }
card = { kind:'now'|'nexthour'|'today'|'alert'|'tonight'|'week'|'outside'|'air', ...data the app renders }
answer(fc, questionId, { units }) → { lines, mood, outfit, pose, card? }
QUESTIONS = [{ id:'umbrella', label:'Umbrella?' }, { id:'jacket', label:'Jacket?' }, { id:'tomorrow', label:'Tomorrow?' },
             { id:'weekend', label:'This weekend?' }, { id:'outside', label:'Best time outside?' },
             { id:'golf', label:'Golf today?' }, { id:'kids', label:'Park with the kids?' }, { id:'run', label:'Run?' }]
greeting(fc|null, nowEpoch, tz) → string   // time-of-day aware
foundLine(place) → string                  // "Waxhaw. Got it." style, varied
```
Rules: deterministic (seeded variation by place+date is fine, no Math.random without seed), every
number spoken also appears in that beat's card, alerts beat comes FIRST when any Severe/Extreme alert
exists and Dex drops the jokes (mood 'serious'). Never invent data that isn't in fc. Handle nulls.
