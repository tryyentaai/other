# Clutch — The right card. Every time.

**Open:** https://tryyentaai.github.io/other/clutch/ → in Safari tap **Share › Add to Home Screen**.

Clutch tells you which credit card to use anywhere you pay, tracks every statement credit before it expires, and shows whether each annual fee is earning its keep. No bank logins, no card numbers, no ads. Everything stays on your phone.

## What it does
- **Pay** — type or say where you are ("Starbucks", "$120 at Whole Foods", "flight to Denver"). You get the winning card, how much you earn back, any limits or catches, and the runner-up. **Near me** lists stores around you, each with its best card. A cheat-sheet grid shows the best card for every everyday category.
- **Wallet** — flick through your cards. Each card shows what it earns in plain words, its credits, a welcome-bonus tracker, and its chosen or rotating 5% categories.
- **Perks** — a coupon book of every credit (Uber Cash, dining, hotel, streaming…), sorted by what expires first. One tap marks it used.
- **Insights** — fee scoreboard (credits captured vs. annual fee). Drop in a Quicken or bank CSV to see what you left on the table and which credits you already used. Also shows where a new card would add real money.
- **More** — cash-back vs. travel valuation, Apple Pay/Prime toggles, light/dark theme, large text, motion, backup and restore.

## Made for non-technical people
- **Set up someone else:** More › Set up someone else → pick their cards → send the link or show the QR code. They open it, tap "Use it", and they're done.
- **Lock-screen cheat sheet:** More › Lock-screen cheat sheet → Save image → set it as the wallpaper. Best card per category, no app needed.
- **Siri:** in the Shortcuts app, make a shortcut "Which card" → *Ask for Text* → *Open URL* `https://tryyentaai.github.io/other/clutch/?q=` + the text. Then say "Hey Siri, which card".
- **Calendar reminders:** More › Calendar reminders adds every credit reset, expiry and annual fee date to the iPhone calendar.

## Under the hood
Static PWA, no build step. `data/` holds 71 cards, 378 merchants and rotating categories, verified December 2026. `engine/` holds the ranking, parsing, benefit periods, CSV import, near-me (OpenStreetMap), sharing and calendar export, covered by 97 tests (`npm test`). `ui/` holds the screens, the Three.js hero, GSAP motion and the custom icons. Works offline after the first visit.

Card terms change. Rates show a "last checked" date, and you can override any card with a custom version. See TEAM.md for how to refresh the data, and RESEARCH.md for the competitive analysis (Kudos, CardPointers, MaxRewards, benefit trackers).

Rewards values are estimates. Always check your card's own terms.
