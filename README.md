# The Glasshouse

A Victorian steampunk conservatory management game: glass, steam and quiet ruin, played in the browser. One plant to begin with. No tutorial. The instruments tell the truth, and only part of it.

**Play online:** <https://aku151.github.io/glasshouse/>

Plain HTML, CSS and vanilla JavaScript modules. No build step, no accounts, no backend, no network calls; progress saves to this browser's `localStorage`. All tunable numbers and content live in `config.json`.

## Run locally

The game loads `config.json` and ES modules, which browsers will not do from a `file://` double-click. Serve the folder with any static server:

```powershell
cd C:\Users\Peter\blood-games\glasshouse
python -m http.server 8010
# open http://localhost:8010/
```

`npm run serve` does the same. No packages to install.

## Controls

| Where | Action |
| --- | --- |
| Glasshouse | Click a bay in the room (or a bay chip) to inspect it. |
| Instruments | **Brass lens** (leaf, stem, soil surface), **Hygrometer** (soil moisture), **Tell-tale dial** (bed warmth). Readings cost nothing; none explains itself. |
| Interventions | **Water**, **Mist**, **Stoke** — two per day, shared across the glasshouse. **End the day** resolves the night, the weather and everything you did not see. |
| Specimen card | Plant seed or cuttings in an empty bay; take cuttings; collect seed (Rank 7+); use tonics, serums, traps and lures; catch pests with a timing bar (Space or **Strike**). |
| Arcade | Market stall, Apothecary, Seedsman, Blacksmith, Graftworks, the Patron's Agent and — from Rank 4 — the Fence. |
| The Show | Opens every 14 days. Enter one specimen in full bloom. |
| Bench | Pest Codex, parts, crafting (Rank 5+), grafting (Rank 4+), implants. |
| The Ladder | Insight, the ten ranks, what each rank opens and where your Insight came from. |
| Begin anew | On the glasshouse panel (asks once). Also clears the save. |

## What is implemented

- **M1 — the systems slice.** Two Glass Bays, one ailing Glass Orchid, hidden conditions (moisture, warmth, humidity) and four afflictions (parched root, root rot, heat scorch, cold canker) with ambiguous visible symptoms. Instruments, right and wrong treatments, permanent death, day clock, weather with a barometer forecast, save and reload.
- **M2 — growth and shows.** Trait model, five growth stages, fortnightly show with theme, scoring, three rival houses (four rivals), circuits by rank, purses, Reknown, Seedsman, Blacksmith and the market stall with glut pricing.
- **M3 — Arcade and breadth.** All keepers, eight bed types, shared steam pressure budget and boiler valves from Rank 5, grafting into named cultivars, seven legal species with individual mechanics, propagation, Wardian shipping and auction from the higher ranks.
- **M4 — pests and weather.** Full weather set (Heatwave, Frost, Storm, Fog, Smog, Gale), gale pollen drift between neighbouring bays, pest arrival driven by weather and plant weakness, timing-bar capture (live capture keeps parts intact; killing yields scraps), six materials, eight recipes, five-entry Pest Codex, four tools.
- **M5 — the underworld.** Illegal flora from the Fence, Heat with inspector warning, shakedown and raid thresholds, Reknown bribes, Favour at odds with Reknown, Cellar and Decoy beds, Broken Orchid corruption, Emberfern scorch-shedding.
- **M6 — presentation.** A painted, animated conservatory on Canvas 2D: arched iron-and-glass wall, weather outside and inside, gas lamps, drifting dust, a working riveted boiler with live gauge and firebox, plant renderers per species, symptoms drawn from real state. The Victorian steampunk art direction is complete; the scene is 2D rather than Three.js 3D (see `DESIGN.md` §2).
- **The Ladder.** Insight from three channels (Cultivation, Market, Workshop), ten ranks from Fenhand to Greenwright, decaying repeat awards, Learned-species trickle, rescue and first-bloom awards, commissions, propagation, the annexe and a routine-care apprentice.

## Tests

```powershell
npm test
# or: node --test tests/rules.test.mjs
```

31 rule tests under Node (no dependencies): ambiguity of symptoms, lens reveal rules, recovery by correct treatment and worsening by wrong treatment for each cause, permanent death, action limits, boiler and coal, weather onset and forecast, heatwave pressure, XP decay and rank thresholds, market and glut, illegal sales, shop gating and stock, beds by rank, grafting, implants, pest capture and crafting, propagation, shows and scandals, black market thresholds and hiding, Fence gating, pressure budget, patron commissions, gale drift and Ward sealing, save round-trip, and an end-to-end rescue of the starting orchid.

## Project layout

```
index.html            single page
style.css             Victorian instrument-panel styling
config.json           every tunable number and all content
src/main.js           boot, save wiring, tenancy restart
src/config.js         loads and validates config.json
src/rng.js            seeded, save-friendly random numbers
src/state.js          localStorage read/write/migrate
src/leveling.js       Insight, ranks, award decay
src/rules.js          pure simulation: a day, an action, a market, a show…
src/render.js         Canvas 2D conservatory, boiler, plants, weather
src/ui.js             views, instruments, modals, capture timing bar
tests/rules.test.mjs  Node test-runner suite
DESIGN.md             decisions, balance tables, where to change each number
MULTIPLAYER_OPTIONS.md  async multiplayer options explored (not implemented)
```

## Saving

One `localStorage` slot (`glasshouse.save.v1`), written after every action and every day. Reloading continues the same tenancy. There is no cloud save; clearing browser data or another device starts a new glasshouse.

## Configuration

`config.json` holds all balance numbers (weather strengths, comfort bands, action amounts, growth, prices, drop rates, rank thresholds, Insight awards, show purses, Heat thresholds…). `DESIGN.md` maps each tuning goal to the exact path. Content is data too: species, afflictions, weather, pests, materials, recipes, shop stock, themes, rivals and bed types are entries in the config, not branches in code.
