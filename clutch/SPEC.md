# Clutch — build spec (source of truth for every agent)

**Clutch** is Ryan's credit-card rewards + benefits app: "The right card. Every time."
Installable PWA at `https://tryyentaai.github.io/other/clutch/`. Static files only (GitHub Pages): no build step, no server, no bank logins, no API keys. All user data stays in `localStorage` on the device.

Audience: Ryan (power user) **and** his family/friends who are not technical. Every screen must pass the "my mom can do this" test: plain words, big targets, one obvious action, no jargon (never show "MR", "cpp", "UR" in primary UI — say "Amex points", "cents per dollar").

## Product principles (from the competitor research)
1. **Answer first.** The #1 job is "which card do I use right here?" — one tap or one spoken sentence, answer in < 1 s with a big card image and one sentence of why.
2. **Zero-login trust.** Kudos/MaxRewards break when bank syncs break and trigger fraud locks. Clutch never asks for bank credentials or card numbers. Card *types* only. Optional CSV import for power analysis.
3. **Benefits are money.** Premium cards' value lives in monthly/quarterly credits people forget. A "coupon book" with use-it-or-lose-it urgency, one-tap "I used it", and an annual-fee scoreboard.
4. **Meet people where they pay.** Near-me (location → nearby stores → best card), Siri/Shortcuts deep link, lock-screen cheat-sheet wallpaper, calendar reminders, voice.
5. **Set up once for someone else.** Ryan configures a wallet for a parent/spouse and sends a link/QR — they open it and are done.
6. **Honest math.** Show the value in plain dollars ("about 6¢ back per $1"), show caps and caveats, let users override any rate.

## File ownership (agents edit ONLY their files)
```
clutch/
  SPEC.md RESEARCH.md TEAM.md README.md        orchestrator
  index.html styles.css app.js                 ATELIER (UI)
  ui/*.js  (screens, hero3d.js, icons.js, wallpaper.js, motion.js …)   ATELIER
  icon.svg icon-*.png manifest.webmanifest sw.js   ATELIER
  data/categories.js data/cards.js data/merchants.js data/rotating.js data/programs.js   LEDGER (data)
  engine/*.js                                  ENGINE
  tests/*.test.js package.json                 ENGINE (+ LEDGER may add tests/data.test.js)
  vendor/  (already present: gsap.min.js, ScrollTrigger.min.js, Draggable.min.js, qrcode.js, three/three.module.js + three.core.js)
```
All JS is native ES modules (`<script type="module">`). GSAP files are UMD globals (`window.gsap`), load with classic `<script defer>` before the app module. `qrcode.js` is a UMD global `qrcode(typeNumber, ecl)`. Three: `import * as THREE from '../vendor/three/three.module.js'` (it imports `./three.core.js` itself).

## Data contracts (LEDGER writes, everyone reads)

### data/categories.js
```js
export const CATEGORIES = [ { id, label, emoji: null, icon: 'dining', blurb, synonyms: [..] } ]
```
Required ids (exact): `dining, groceries, gas, ev_charging, travel, flights, hotels, car_rental, transit, rideshare, streaming, drugstores, online_retail, wholesale, home_improvement, entertainment, phone_internet, utilities, department_stores, fitness, other`.
`travel` = general travel catch-all. A rule for `travel` also applies to flights/hotels/car_rental/transit/rideshare unless a more specific rule exists (engine handles via `PARENT` map exported here: `export const PARENT = { flights:'travel', hotels:'travel', car_rental:'travel', transit:'travel', rideshare:'travel' }`). Synonyms power the text parser ("dinner", "restaurant", "takeout" → dining).

### data/programs.js
```js
export const PROGRAMS = { MR: { name:'Amex Membership Rewards', short:'Amex points', unit:'points', cashCpp:0.6, travelCpp:1.6 }, UR:{...}, TYP:{...}, C1:{...}, BILT:{...}, CASH:{ name:'Cash back', short:'cash back', unit:'%', cashCpp:1, travelCpp:1 }, ... co-brand programs (HILTON, MARRIOTT, HYATT, IHG, DELTA, UNITED, AA, SOUTHWEST, ALASKA, AMAZON?, TARGET? ) }
```
cpp = cents per point. `cashCpp` = what an ordinary person gets redeeming the easy way; `travelCpp` = conservative transfer/travel value (use widely cited mainstream valuations, conservative end). For cash-back cards `rate` is a percent and cpp = 1.

### data/cards.js
```js
export const CARDS = [{
  id: 'amex-gold',                 // kebab-case, stable
  name: 'American Express® Gold Card', short: 'Amex Gold',
  issuer: 'American Express', network: 'amex' | 'visa' | 'mastercard' | 'discover',
  program: 'MR',                   // key in PROGRAMS
  annualFee: 325,
  art: { from:'#d9b45a', to:'#8c6a24', ink:'#1b1406', finish:'metal'|'matte'|'gloss' },  // ORIGINAL gradient evoking the card's color, no logos/trademark art
  popular: true,                   // shows on the onboarding first screen
  tier: 'premium'|'mid'|'no-fee',
  earn: [                          // rate = points/miles per $1, or % for cash back
    { cat:'dining', rate:4, cap:{ amount:50000, period:'year' }, after:1, note:'Restaurants worldwide, takeout & US delivery' },
    { merchants:['amazon','whole-foods'], rate:5, requires:'prime' },   // merchant-specific rule (ids from merchants.js)
    { cat:'flights', rate:5, via:'portal', note:'Booked through Amex Travel' },  // via:'portal' => shown as a tip, not the default answer
    { cat:'other', rate:1 }        // REQUIRED base rule
  ],
  rotating: 'chase-freedom-flex',  // optional, key in ROTATING
  benefits: [{ id:'amex-gold-uber', name:'Uber Cash', amount:10, period:'month', merchants:['uber','uber-eats'], how:'Add the card to Uber; Uber Cash appears automatically', enroll:false }],
  // period ∈ 'month'|'quarter'|'half'|'year'|'cardyear'|'every4y'|'every5y'; amount in USD per period. Non-cash perks (lounge access, free night) => amount: 0 + valueNote.
  foreignFee: 0,
  verified: '2026-12',             // month the data was last checked
  source: 'https://…'              // issuer page used
}]
```
Coverage target ≥ 45 cards: every mainstream Amex, Chase, Citi, Capital One, Bank of America, Wells Fargo, Discover, US Bank, Bilt, Apple Card, Amazon/Prime Visa, Costco Citi, Target Circle, PayPal, Venmo, **Truist** (Enjoy Cash, Enjoy Travel, Enjoy Beyond), top airline + hotel co-brands. Plus a template for user custom cards (engine supports `custom:true` cards stored in state).

### data/merchants.js
```js
export const MERCHANTS = [{ id:'costco', name:'Costco', cat:'wholesale', aliases:['costco whse','costco wholesale'], osm:{ brand:['Costco'] }, notes:'Visa only in-store' , accepts:['visa','mastercard','amex','discover'] (optional; Costco in-store = ['visa']) }]
```
≥ 250 merchants covering the big US chains for every category (restaurants, coffee, fast food, grocers incl. regional ones like Harris Teeter, Publix, Food Lion, Lowes Foods, Ingles, Aldi, Trader Joe's; gas brands; drugstores; airlines; hotel brands; rideshare; streaming; big box; home improvement; Amazon; Apple; Target; Walmart (most cards code Walmart/Target as 'other' — set cat accordingly, Walmart Grocery pickup still 'other' for most); warehouse clubs). Aliases are lower-case substrings that appear in bank statement descriptions ("sq *", "tst*" prefixes handled by engine).
Also `export function merchantById(id)`.

### data/rotating.js
```js
export const ROTATING = { 'chase-freedom-flex': { name:'Chase Freedom Flex 5% categories', activation:true, cap:1500, rate:5, quarters: { '2027-Q1': { cats:[..], merchants:[..], label:'…', known:true }, '2026-Q4': {...} } }, 'discover-it': {...}, 'citi-custom-cash'?: handled by engine as "top category" (see below) }
```
If a quarter is not announced yet, `known:false` and the engine falls back to base rate with a caveat. The UI lets a user set them.
Special mechanics to express with fields on the card instead of rotating: `chooseCategory: { options:[...cats], rate, cap }` (US Bank Cash+, BofA Customized Cash — user picks in card settings), `topCategory: { options:[...], rate:5, cap:{amount:500, period:'month'} }` (Citi Custom Cash — engine assumes the chosen/likely category, user can set).

## Engine contracts (ENGINE writes; UI calls ONLY these)

### engine/store.js
```js
export const DEFAULT_STATE = { v:1, wallet:[], custom:[], usage:{}, settings:{ valuation:'cash', textSize:'normal', theme:'dark', motion:'full', applePay:true, prime:false, name:'' }, transactions:[], onboarded:false, recent:[], pins:{} }
// wallet item: { cardId, nickname?, openedAt?:'YYYY-MM', choice?:'groceries' (for chooseCategory/topCategory cards), bonus?:{ spend, by:'YYYY-MM-DD', reward, spent } , rotatingOverride?:{ '2027-Q1': ['groceries'] } }
export function load(); export function save(state); export function update(fn) /* mutates via fn(draft), saves, emits */;
export function subscribe(cb) -> unsubscribe; export function exportJSON(); export function importJSON(text);
export function reset();
```
Storage key `clutch:v1`. Must never throw if localStorage is unavailable (private mode) — fall back to memory.

### engine/catalog.js
```js
export function allCards(state)            // CARDS + state.custom
export function getCard(id, state)
export function searchCards(q, state)      // fuzzy name/issuer/short search, popular first
export function walletCards(state)         // [{ item, card }]
```

### engine/parse.js
```js
export function resolve(text) -> { kind:'merchant'|'category'|'unknown', merchantId?, category, label, amount?:number, portal?:boolean, confidence:0..1, alternatives:[{merchantId?,category,label}] }
```
Handles: "starbucks", "costco gas", "$120 at whole foods", "dinner", "flight to denver", "uber eats 40", "booking a hotel on chase travel" (portal:true), typos (Levenshtein ≤ 2 on names/aliases), "sq *blue bottle" statement noise.

### engine/rank.js
```js
export function rank({ category, merchantId, amount, date, portal }, state) -> [{
  cardId, card, item, rate, unit:'x'|'%', cpp, centsPerDollar,   // effective value per $1 in cents using settings.valuation
  value?:number (USD for amount), rule, headline:'4x Amex points', why:'Amex Gold earns 4x at restaurants — about 6.4¢ back per $1.',
  caveats:['Costco only takes Visa in store', 'Cap: 4x on first $50k/yr'], tips:['5x if booked through Amex Travel'],
  benefitHit?: { benefit, remaining }   // e.g. "You still have $10 Uber Cash this month"
}]   // sorted best → worst, only cards in wallet; ties broken by no-foreign-fee, then lower annual fee
export function bestFor(text, state) -> { resolution, results }   // parse + rank
export function cheatSheet(state) -> [{ category, label, best:{cardId, headline, centsPerDollar} }]  // for home grid + wallpaper, covers the 10 everyday categories
export function walletGaps(state) -> [{ category, currentBest, suggestion:{cardId, gainPer1000:number}, note }]  // "a grocery card would add ~$X per $1,000 spent" (no affiliate links, informational)
```
Rules: merchant rules beat category rules; `requires:'apple_pay'` counts only if settings.applePay; `requires:'prime'` only if settings.prime; card network must be accepted by merchant (`accepts`) else excluded with caveat; rotating/chooseCategory/topCategory applied for the date's quarter; `via:'portal'` rules apply only when `portal:true`, otherwise they become `tips`; parent-category fallback (flights → travel → other).

### engine/benefits.js
```js
export function periodKey(period, date, openedAt) ; export function periodBounds(period, date, openedAt) -> { start, end }
export function benefitStatus(benefit, item, state, date) -> { benefit, card, item, available, used, remaining, start, end, daysLeft, urgency:'urgent'|'soon'|'ok'|'done', key }
export function walletBenefits(state, date) -> status[] sorted: urgent first, then by $ remaining
export function markUsed(state, benefitId, cardId, amount, date) -> new usage   // amount null => full
export function feeScoreboard(state, year) -> [{ card, fee, captured, net, pct }] + totals
export function upcoming(state, date, days=45) -> events[] for calendar (resets, expiries, annual fees by openedAt anniversary, bonus deadlines)
```
urgent = remaining > 0 and daysLeft ≤ 5; soon ≤ 14.

### engine/importer.js
```js
export function parseCSV(text) -> { rows:[{ date, description, amount, category?, account? }], format:'quicken'|'chase'|'amex'|'capitalone'|'citi'|'generic', errors:[] }
// tolerant of quoted fields, $ and commas, negative-vs-positive spend conventions, MM/DD/YYYY and ISO dates
export function analyze(rows, { cardIdForAccount: {accountName: cardId} | defaultCardId }, state) -> {
  totalSpend, earned, optimal, missed, byCategory:[...], topMisses:[{ merchant, spend, usedCard, bestCard, missed }],
  creditsDetected:[{ cardId, benefitId, date, amount }]   // e.g. Uber charge on Amex Gold in a month → Uber Cash likely used
}
```

### engine/nearby.js
```js
export async function getPosition() -> {lat, lng} (navigator.geolocation, 8 s timeout, friendly errors)
export async function nearbyPlaces({lat,lng}, radius=600) -> [{ name, merchantId?, category, distance, lat, lng }]
// Overpass API (https://overpass-api.de/api/interpreter, fallback https://overpass.kumi.systems/api/interpreter), POST, 10 s timeout, cache 5 min in sessionStorage. Map OSM tags→category: amenity=restaurant|cafe|fast_food|bar|pub→dining; shop=supermarket|grocery|greengrocer→groceries; amenity=fuel→gas; amenity=charging_station→ev_charging; amenity=pharmacy|shop=chemist→drugstores; shop=wholesale or brand Costco/Sam's/BJ's→wholesale; shop=hardware|doityourself→home_improvement; tourism=hotel|motel→hotels; amenity=cinema|theatre→entertainment; shop=department_store→department_stores; leisure=fitness_centre→fitness; else other. Brand match → merchantId via MERCHANTS osm.brand/name.
```

### engine/share.js
```js
export function encodeWallet(state, { includeUsage=false }) -> string (compact JSON → base64url; card ids + nicknames + choices + settings.valuation)
export function decodeWallet(str) -> partial state | null
export function shareUrl(state, base=location.origin+location.pathname) -> base + '#w=' + encoded
export function qrSvg(text, size) -> SVG string (uses global qrcode from vendor/qrcode.js; in node tests skip)
```

### engine/ics.js
```js
export function buildICS(events, { calName:'Clutch reminders' }) -> string (RFC 5545, CRLF, all-day VEVENTs with VALARM 9:00 day-before, stable UIDs)
```

### engine/format.js
`money(n)`, `cents(n)` ("6.4¢"), `rateLabel(rate, program)` ("4x Amex points" / "3% cash back"), `plural`, `daysLeftLabel`.

Tests: `node --test tests/*.test.js` must pass (package.json `"type":"module"`). Engine tests use real data modules.

## UI spec (ATELIER)

### Brand
- Name **Clutch** (a clutch = the purse you carry your cards in; a clutch play = the right move at the right moment). Tagline: *The right card. Every time.*
- Logo: original monogram — a rounded card silhouette whose cut corner forms a "C" clasp. SVG, works at 16 px.
- Voice: warm, brief, confident. "Use your Amex Gold." not "We recommend…". Numbers in plain dollars.

### Palette "Midnight Vault" (dark default) — CSS custom properties
```
--vault-0  #0D0C0A  base (warm black, Ryan's terminal-luxury lineage)
--vault-1  #16140F  surface
--vault-2  #211E17  raised / sheets
--vault-3  #2E2A21  lines, dividers
--ivory    #F6F0E3  primary text
--fog      #B4AB9B  secondary text (≥ 7:1 on vault-0)
--champagne #E8C77E brand accent, primary buttons (ink text #1A1407)
--champagne-2 #B8924A pressed / deep
--mint     #5CE1A2  "best card", money earned, success
--coral    #FF7B5E  expiring / urgent / missed money
--sky      #8DB7FF  travel, info
--plum     #B9A0FF  rotating / limited-time
```
Light theme "Paper" (`[data-theme=light]`): base #F7F3EA, surface #FFFFFF, raised #EFE8DA, line #DED5C3, text #1B1914, secondary #5E5648, accent #8F6A26 (white text), mint #0F7A53, coral #B83E26, sky #2E5FB8, plum #6A4FC2. All text pairs WCAG AA (body ≥ 4.5:1).
Typography: **Fraunces** (display/wordmark, opsz 72, weight 600) · **IBM Plex Sans** (body/UI) · **IBM Plex Mono** (all numbers, rates, money — tabular). Google Fonts with `display=swap`; system fallbacks.
Large-text mode (`[data-text=large]`) scales root to 19 px and enlarges targets to 56 px.

### Ryan's design standards (must all be present)
- Mobile-first, iPhone safe areas, installable (manifest + apple-touch-icon PNG 180, maskable 512).
- **Scroll-aware sticky header** (condenses on scroll down, reveals on scroll up) + **floating dock** bottom nav with **custom SVG icons** (no icon fonts/emoji): Pay · Wallet · Perks · Insights · More.
- **Live 3D hero**: Three.js fan of the user's actual cards (procedural card meshes using `art` gradients, metallic sheen, rounded corners), slowly breathing, responds to pointer/touch drag and device tilt; falls back to CSS 3D when WebGL unavailable or motion reduced.
- **Scroll-driven transitions** (GSAP ScrollTrigger): sections reveal/parallax as you scroll; the hero card stack un-fans into the cheat sheet as you scroll.
- **Touchable surfaces**: cards tilt with a specular glare under the finger; press states with spring; Draggable swipe through the wallet stack (**spatial browsing** — the wallet is a physical stack you flick through).
- **12-column grid** (`.grid-12` with `--gutter`), content spans; desktop gets a 2-pane layout.
- **GSAP** for all motion; respect `prefers-reduced-motion` and the in-app Motion setting (full / gentle / off).
- Data-dense where it helps (Perks list, Insights tables) but primary screens are calm with one obvious action.

### Screens
1. **Onboarding** (first run, ≤ 60 s): (a) welcome with 3D hero + "Let's set up your wallet"; (b) "Tap the cards you have" — visual grid of popular card art, search box, issuer filter chips; selected cards fly into a wallet tray; (c) "How do you use rewards?" Simple: *Cash back / statement credit* vs *Travel*; Apple Pay? Prime member?; (d) done → Pay screen. Also a link "Setting this up for someone else?" → creates the wallet then shows Share sheet.
2. **Pay** (home): greeting; big "Where are you paying?" field with mic button (Web Speech API when available) and live suggestions; results sheet = big card art of the winner + headline + why sentence + caveats + runner-ups + benefit hit ("You still have $10 Uber Cash this month"). **Near me** button → list of nearby places each with its best card. **Cheat sheet grid**: everyday categories each showing the winning card mini-art + rate (tap → detail). "Expiring soon" strip from benefits. Recent searches.
3. **Wallet**: spatial stack of card art (Draggable swipe/flick), tap to open card sheet: earn rules in plain language, benefits with progress, annual fee scoreboard for that card, welcome-bonus tracker (spend $X by date, progress bar, editable), choose-category control (Cash+, Customized Cash, Custom Cash), rotating categories this quarter (+ "set them" if unknown), nickname, remove. "Add a card" (catalog search) and "Add a custom card" (name, fee, a few category rates).
4. **Perks** (coupon book): totals header ("$412 left to use this month · $1,180 captured this year"), filter by card, urgency-sorted list with tear-off coupon styling; tap → "I used it" (full) or partial amount; how-to-use text; links to add reminders to Calendar (.ics download).
5. **Insights**: annual-fee scoreboard (per card captured vs fee, net), CSV import (drop/upload a Quicken or bank export → map accounts to cards → report: earned vs optimal, missed $, top misses table, credits auto-detected → "mark these as used?"), wallet gaps ("A card with 3x groceries would add about $X per $1,000").
6. **More**: Rewards style (cash/travel), Apple Pay / Prime toggles, Text size, Theme (dark/light/auto), Motion; **Share / set up someone else** (link + QR + "Text it" via `navigator.share`); **Lock-screen cheat sheet** (canvas → PNG 1179×2556 in brand style, download/share; instructions to set as wallpaper); **Calendar reminders** (.ics of the next 12 months of resets/fees); **Siri & Shortcuts** (step-by-step: Shortcut "Open URL" → `…/clutch/?q=[Ask Each Time]`; also "Copy link for Starbucks" examples); **Backup** export/import JSON; Rates last checked date + "edit a rate" via custom card; Reset.

Deep links: `?q=<text>` opens Pay with the answer; `#w=<encoded>` opens an import-wallet confirmation ("Ryan set up a wallet for you — 4 cards. Use it?"); `?tab=perks` etc.

Accessibility: semantic landmarks, every control labeled, focus rings, `aria-live` for answers, 48 px targets, contrast AA, works with VoiceOver, no info by color alone.
