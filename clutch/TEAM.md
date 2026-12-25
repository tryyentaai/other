# The Clutch build team

| Agent | Role | Owns |
|---|---|---|
| **Agent 0** (orchestrator) | Product spec, contracts between agents, integration, release | SPEC.md, RESEARCH.md, README.md, git |
| **Ledger** | Data & research: current card earn rates, credits, fees, point valuations, merchant coding, rotating categories | `data/` |
| **Engine** | Rewards logic: query parsing, ranking, benefit period math, CSV import, near-me, share links, calendar export — all unit-tested | `engine/`, `tests/` |
| **Atelier** | Brand & UI: identity, Midnight Vault palette, icon set, 3D hero, motion, every screen, PWA shell | `index.html`, `styles.css`, `app.js`, `ui/`, icons, `sw.js` |
| **Inspector** | Independent QA that never saw the build: mobile walkthrough, accessibility, math spot-checks against issuer terms | report only |

Work runs in parallel against the contracts in SPEC.md; each agent edits only its own files.

## Keeping data fresh
Card terms change. To refresh: ask Agent 0 to "run Ledger on Clutch" — it re-verifies `data/cards.js` against issuer pages, bumps `verified`, and the tests in `tests/data.test.js` guard the shape.
