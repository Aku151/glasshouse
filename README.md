# The Glasshouse

A Victorian steampunk conservatory management game: glass, steam and quiet ruin, played in the browser. One plant to begin with. No tutorial. The instruments tell the truth, and only part of it.

**Play online:** <https://aku151.github.io/glasshouse/>

Plain HTML, CSS and vanilla JavaScript modules, with **Three.js r188 (MIT) vendored under `vendor/three/`** for real-time WebGL graphics. No build step, no accounts, no backend and no runtime network calls; progress saves to this browser's `localStorage`. All tunable numbers and content live in `config.json`. Previews: `docs/room-3d.png`, `docs/room-table.png` and `docs/closeup.png`.

**Async multiplayer is built in — open "The Post".** Share a tenancy code or invitation link so a friend begins the exact same glasshouse; swap compact result cards to compare Insight on a local board; and paint a **Show Card** from a specimen in full bloom so it competes as an extra rival in a friend's next show. There is also a fresh shared Weekly Tenancy every Monday. Nothing is uploaded: cards travel by any chat you paste them into. See `MULTIPLAYER_OPTIONS.md`.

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
| Glasshouse (full screen) | The Glasshouse now opens **edge-to-edge**, with a compact top bar, a bottom dock and a slide-in **Care panel**. Click any of the **eight old worktables** in the room (or its numbered button in the *Old worktables* dock) and the camera walks over to it; **Tidy table** clears its junk. Click a plant or growing workbench (or a bay chip) to walk to that bench; **Inspect in 3D** or clicking the plant again opens its 3D close-up. Loose junk can still be clicked directly at the bench where you are standing. Use **Care panel** for the specimen, instruments, daily strength and journal, and **Dashboard** to switch to the compact two-column layout (its **Full screen** button brings this view back). |
| At a table or workbench | **‹ Prev / Next ›** (or the **Left / Right** arrow keys) step between the eight old worktables or between your growing benches. **Overview** or **Esc** returns to the whole room. Hovering a table, workbench or piece of junk in the room shows what a click will do. |
| 3D close-up | Click a living plant (or its dead husk) in the room, or **View in 3D** on the Specimen panel. A gloved **floating hand** is your pointer. Tools sit on the aged walnut desk: pick up the **watering can**, **mister**, **brass shears**, **seed pouch**, **pest net**, **husk trowel** (dead only) or a cabinet **bottle**, then click the pot, plant, blooms or a pest cluster to use it. Each tool has its own use animation (pour, squeeze and spray, snip, seed tip, net sweep, scrape). Click junk lying on the desk to tidy it away for free. Click empty space to put a tool down. **Look around:** drag to turn the plant right round (it coasts for a moment after a flick), drag up or down to change your view height; **scroll** or **pinch** to zoom between 65% and 160%, or use the **+ / − / ⟲** view buttons; the keyboard does the same (**+ / −** zoom, **0** resets, **arrow keys** orbit). Use **Back** or **Esc** to zoom back out. |
| Instruments | **Brass lens** (leaf, stem, soil surface), **Hygrometer** (soil moisture), **Tell-tale dial** (bed warmth). Readings cost nothing; none explains itself. |
| Daily strength | **Water**, **Mist**, **Stoke** and other interventions draw on a daily strength of **six**, shown as a bar of six brass pips and a `left / max` count in the **Strength monitor at the top of every screen** (top bar, glasshouse HUD and Arcade HUD alike) as well as the Care panel card. Hazards such as a Sopor Lily haze or a bandaged hand can cost one. **End the day** restores it and resolves the night, the weather and everything you did not see. |
| Specimen card | Plant seed or cuttings in an empty bay; take cuttings; collect seed (Rank 7+); use tonics, serums, traps and lures; catch pests with a timing bar (Space or **Strike**). |
| Arcade (3D shops) | The Arcade opens as seven walk-in **Three.js shops** — Market Stall, Apothecary, Seedsman, Blacksmith, Graftworks (Rank 3), the Patron's Agent (Rank 6) and, from Rank 4, the Fence. Walk between them with the **Shops** dock, **‹ Prev shop / Next shop ›** or the **Left / Right** arrow keys. **Hover** anything on the counter for its price tag and description, and **click the goods themselves** to buy or sell: bottles to buy, jars of pest parts to sell, seed packets, the coal scuttle, net, tweezers, valve wheel, lamp and trap, implants, Favour scrolls and black packets, illegal blooms at the Fence, and qualifying blooms beside the Patron's brief. **Ledger** opens a slide-in drawer with the full stock list, relationship meter and every trade button; **Plain view** returns to the classic list page (and its "Visit the shops in 3D" button comes back). |
| The Show | Opens every 14 days. Enter one specimen in full bloom. Imported Show Cards appear as extra rivals. |
| The Post | Async multiplayer: your tenancy code and invitation link, join a friend's code, the Weekly Tenancy, result cards and the comparison board, Show Card painting/importing and the correspondence rack. |
| Bench | Pest Codex, parts, crafting (Rank 5+), grafting (Rank 4+), implants. |
| The Ladder | Insight, the ten ranks, what each rank opens and where your Insight came from. |
| Begin anew | On the glasshouse panel (asks once). Also clears the save. |

## What is implemented

- **M1 — the systems slice.** Two Glass Bays, one ailing Glass Orchid, hidden conditions (moisture, warmth, humidity) and four afflictions (parched root, root rot, heat scorch, cold canker) with ambiguous visible symptoms. Instruments, right and wrong treatments, permanent death, day clock, weather with a barometer forecast, save and reload.
- **M2 — growth and shows.** Trait model, five growth stages, fortnightly show with theme, scoring, three rival houses (four rivals), circuits by rank, purses, Reknown, Seedsman, Blacksmith and the market stall with glut pricing.
- **M3 — Arcade and breadth.** All keepers, eight bed types, shared steam pressure budget and boiler valves from Rank 5, grafting into named cultivars, seven legal species with individual mechanics, propagation, Wardian shipping and auction from the higher ranks.
- **M4 - pests and weather.** Full weather set (Heatwave, Frost, Storm, Fog, Smog, Gale), gale pollen drift between neighbouring bays, pest arrival driven by weather and plant weakness, timing-bar capture (live capture keeps parts intact; killing yields scraps), six materials, eight recipes, five-entry Pest Codex, four tools. Species hazards are mechanical: a mature **Sopor Lily** can haze you into losing an intervention until you take Smelling Salts; a mature **Snaresnap** takes a cutting, bites the apprentice (two nights off routine watering) or leaves your hand bandaged for a day; a mature **Gravid Pod** self-sows into empty unwarded bays.
- **M5 - the underworld.** Illegal flora from the Fence, Heat with inspector warning, shakedown and raid thresholds, Reknown bribes, Favour at odds with Reknown and spendable at the Fence on two favours (Heat-cooling quiet word, black-packet illegal seed), Cellar and Decoy beds, Broken Orchid corruption, Emberfern scorch-shedding.
- **M6 - presentation.** A real-time **Three.js r188 WebGL** conservatory diorama (with the painted Canvas 2D room kept as an automatic fallback): an ornate iron-and-glass apse with arched tracery, a stained-glass fan, brass cresting, rosette bosses, wrought-iron scrollwork and filigree, a breathing sky for every weather, a tiled reflective floor, real 3D plants in pots standing on **aged wooden worktables**, with **eight old junk-strewn tables rising behind them** that you can tidy piece by piece. **Living ivy** climbs the apse and unfurls more leaves as days pass and the collection grows. A riveted boiler with a live pressure gauge, firebox glow and brass pipes, pendant gas lamps with additive glow halos, drifting dust, rain, snow and storm lightning complete the scene. PBR materials, a generated environment map, soft shadows, ACES tone mapping and UnrealBloom give it the Victorian steampunk mood. Previews: `docs/room-3d.png` and `docs/room-table.png`; design notes in `DESIGN.md` §18.
- **Full-screen glasshouse and walk-to tables.** The room defaults to a full-window diorama with an overlay HUD (day, weather, resources, other views, Care panel, Dashboard), an *Old worktables* tray, bay chips and a contextual card. Clicking an old table — or any visible workbench, plant or bay chip — glides the camera to frame it, lights it with a soft brass focus ring and opens its controls. Old tables can be tidied with one click or by clicking their junk once you are there; workbench cards offer Inspect in 3D, Water and Mist. Hit-testing is depth-tested against the real 3D meshes, so foreground plants win over tables behind them. The single WebGL canvas and its renderer are kept alive across UI updates and view switches, so focusing, tidying and returning never reload the scene. The Care panel slides in over the right edge with the full specimen, instrument, daily-strength and journal cards and gets out of the dock's way. Pure navigation and housekeeping state helpers live in `src/room-logic.js` and are covered by `tests/room.test.mjs`.
- **3D plant close-up with an aged tool desk and floating hand.** Clicking a plant in the room (or **View in 3D**) zooms smoothly into a **Three.js WebGL** close-up of that plant and its pot on an aged, scratched and stained walnut workbench, with PBR lighting, soft shadows, bloom, emissive petals, rotating 3D models for all twelve species, and a Canvas 2D software-3D fallback if WebGL is unavailable. Growth stage, health, wet/dry soil and full bloom come from the existing state. A gloved **floating hand** follows your mouse in place of the cursor: click a tool on the desk to pick it up (the real 3D tool lifts into your hand), then click the pot or plant to use it. Each tool has a distinct animated use — the watering can tilts and its rose wobbles as water arcs to the pot, the mister’s bulb squeezes in time with the spray, shears open and snip, the pouch tips seeds, the net sweeps, the trowel scrapes. Watering can = water, mister = mist, brass shears = take cutting, seed pouch = collect seed, pest net = catch one (the net sweeps, then returns to the desk while the existing capture bar opens), cabinet bottles/trap card = use that item, husk trowel = clear a dead plant. Every tool calls the same `rules.js` function as the Specimen buttons, so results are identical. Dried leaves, twine, broken clay, spilled soil, a crumpled seed packet and a rusty nail litter the desk and can be clicked away free of charge. A held-tool bar names what is in hand; click empty air to put it down. Drag rotates only the plant/pot (the desk and tools stay put). Back or Esc zooms smoothly back out. Screenshots: `docs/closeup.png` and `docs/closeup-tools.png`; notes in `DESIGN.md` §17.
- **The Arcade in 3D.** Every keeper's shop is a lit Three.js WebGL diorama in the same full-window style as the glasshouse: Market Stall (a trestle under a striped awning with bunting, flower crates and a dusk market square of bokeh lights), Apothecary (shelves of coloured bottles, a copper alembic, hanging herbs, Mrs. Cassia Wicker), Seedsman (a wall of labelled seed drawers, brass scales, Old Pell), Blacksmith (a glowing forge, anvil, tool rack, Mr. Anselm Tarr), Graftworks (a bubbling glass tank, brass pipework, turning gear, Madame Verity Coil), the Patron's Agent (burgundy damask, a gilt mirror, candelabra and the brief on a card) and the Fence (a brick alley, iron grille with a hooded voice behind it, lantern and crates). Each shop hangs its name on a brass-framed sign, PBR lighting with soft shadows and bloom, drifting dust and per-keeper animation (flickering forge, rising bubbles, turning gear, breathing keepers). Stock and tradeable things appear on the counter as procedural 3D models with readable tent-card price tags. Hovering highlights the goods, lifts them slightly and shows a description, price, stock left and refusal reason in the focus card (with a real button for keyboard users); clicking calls the **same rules function** as the matching ledger button, so prices, discounts, rank gates, stock limits and results are identical. Busy counters use a raised back shelf. The single shop WebGL canvas survives re-renders and falls back to the plain Arcade page if WebGL cannot start. Pure hotspot/price logic lives in `src/shop-logic.js` (covered by `tests/shops.test.mjs`), the renderer in `src/shops-three.js`. Previews: `docs/shop-stall.png`, `docs/shop-apothecary.png`, `docs/shop-seedsman.png`, `docs/shop-blacksmith.png`, `docs/shop-graftworks.png`, `docs/shop-patron.png`, `docs/shop-fence.png`; notes in `DESIGN.md` §19.
- **Daily strength monitor.** The daily action allowance now sits at the top of every screen — in the classic top bar and in both full-screen HUDs — as six brass pips and a `left / max` count that turn amber when spent. It updates after every intervention, including from the 3D close-up.
- **The Ladder.** Insight from three channels (Cultivation, Market, Workshop), ten ranks from Fenhand to Greenwright, decaying repeat awards, Learned-species trickle, rescue and first-bloom awards, commissions, propagation, the annexe and a routine-care apprentice. Keeper relationships now have four real tiers (Cool, Known, Trusted, Confidant): each new tier pays 100 Workshop Insight once, brings a 5/10/15% discount, and adds 1/1/2 stock to every item at restock.
- **The Post (async multiplayer).** Seeded tenancies with portable codes and invitation links, a deterministic Weekly Tenancy, checksum-protected result cards, a local side-by-side board, and correspondence Show Cards that are re-scored under the host's theme and compete as extra rivals. Zero backend; details and honest limits in `MULTIPLAYER_OPTIONS.md`.

## Tests

```powershell
npm test
# or: node --test tests/rules.test.mjs tests/share.test.mjs tests/mechanics.test.mjs tests/tools.test.mjs tests/room.test.mjs tests/shops.test.mjs
```

64 Node tests under Node (no dependencies).

- **32 rule tests** in `tests/rules.test.mjs`: ambiguity of symptoms, lens reveal rules, recovery by correct treatment and worsening by wrong treatment for each cause, permanent death, action limits, boiler and coal, weather onset and forecast, heatwave pressure, XP decay and rank thresholds, market and glut, illegal sales, shop gating and stock, beds by rank, grafting, implants, pest capture and crafting, propagation, shows and scandals, black market thresholds and hiding, Fence gating, pressure budget, patron commissions, gale drift and Ward sealing, save round-trip, daily-strength and room-state migration, and an end-to-end rescue of the starting orchid.
- **11 async multiplayer tests** in `tests/share.test.mjs`: tenancy-code round-trip, typo and rules-mismatch refusal, weekly seed boundaries, seeded determinism, same-actions replay, result-card round-trip and tamper refusal, board ordering, Show Card round-trip and local scoring, claim clamping, cards as extra rivals without touching rival arcs, and old-save migration.
- **5 later-mechanics tests** in `tests/mechanics.test.mjs`: Sopor Lily haze cost and Smelling Salts cure (plus chance 0, too-young Lily, and the minimum-intervention floor), all three Snaresnap hazards and recovery, Gravid Pod self-sowing caps and Ward-bed immunity, Favour spending without Reknown or coin effects, and keeper tiers (first-dealings award, promotion award, discount timing, restock stock bonus, trade-in regard and old-save boolean migration).
- **4 tool-desk tests** in `tests/tools.test.mjs`: which tools appear on the desk and when they are dim (no pests for the net, too young for shears, seed pouch only when unlocked / in bloom, sticky trap only with pests, empty bottles leave the desk); tool-to-target compatibility and refusal messages; every tool action going through the same rules functions as the Specimen panel (water, mist, cutting, seed, tonic, sticky trap, net); and the dead-husk-only trowel clearing the bay.
- **3 room-navigation tests** in `tests/room.test.mjs`: the eight old worktables (numerals, rows and distinct junk descriptions) and their starting state; wrapped Previous/Next stepping for any list; and tidying old tables, workbench corners and desk pieces touching only cosmetic `state.room` flags, being idempotent and surviving save migration.
- **9 shop tests** in `tests/shops.test.mjs`: every keeper's shop computes hotspots (empty while rank-locked); Apothecary stock prices, stock decrement, "not enough sovereigns", rank and sold-out reasons; Blacksmith tools becoming "Already owned" and coal/valve purchases; pest-part jars and cuttings selling the whole lot/index for the configured value; Market Stall bloom pots and curios selling at the stall price and illegal species being kept off the honest stall; Fence illegal blooms, Favour tokens and black packets gated by Favour; the Patron brief as an info card with qualifying blooms as the offer; `stepKeeper` wrapping through open shops only; counter slot layout within the counter; and signatures, labels and calls-to-action for every action.

## Project layout

```
index.html            single page
style.css             Victorian instrument-panel styling
config.json           every tunable number and all content
src/main.js           boot, save wiring, tenancy restart
src/config.js         loads and validates config.json
src/rng.js            seeded, save-friendly random numbers
src/state.js          localStorage read/write/migrate (gives old saves a tenancy code)
src/leveling.js       Insight, ranks, award decay
src/share.js          async multiplayer codecs: tenancy codes, weekly seed, result and Show Cards
src/rules.js          pure simulation: a day, an action, a market, a show…
src/render.js         Canvas 2D conservatory fallback renderer
src/closeup3d.js      procedural species/pot models, hotspots and Canvas 2D close-up fallback
src/tool-logic.js     pure tool-desk rules: which tools are available, tool-to-target mapping, action dispatch
src/closeup-tools.js  procedural Three.js models for the aged desk, cleanable desk junk, watering can, mister, shears, pouch, net, trowel, bottles
src/three-fx.js       Three.js helpers: PBR face meshes, glow sprites, environment reflections
src/three-render.js   Three.js WebGL room diorama: ornate apse, old worktables and clutter, growing ivy, camera glide, depth-tested table picking
src/room-logic.js     pure helpers for the full-screen room: old-table descriptions, Prev/Next wrapping, cosmetic tidying
src/closeup-three.js  Three.js WebGL close-up renderer with tool desk, floating-hand picking, orbit/zoom camera, PBR lighting, bloom and FX
src/shop-logic.js     pure Arcade-shop logic: keeper order and stepping, clickable hotspots per keeper, prices, reasons, counter slot layout
src/shops-three.js    Three.js WebGL shop dioramas: per-keeper scenes, procedural goods and price tags, picking, highlight ring, hover/selection
vendor/three/         vendored Three.js r188 build, MIT licence and postprocessing/environment addons
src/ui.js             views, instruments, modals, capture timing bar, The Post, full-screen glasshouse HUD, walk-to table cards, Care panel, 3D close-up overlay, 3D Arcade shops, strength monitor
tests/rules.test.mjs  rule tests
tests/share.test.mjs  async multiplayer tests
tests/mechanics.test.mjs  species hazards, Favour spending and keeper tiers
tests/tools.test.mjs  tool desk availability, target mapping and rule parity
tests/room.test.mjs   old worktables, Prev/Next wrapping and cosmetic housekeeping persistence
tests/shops.test.mjs  Arcade shop hotspots, stock/trade parity with rules.js, keeper stepping and counter layout
DESIGN.md             decisions, balance tables, where to change each number
MULTIPLAYER_OPTIONS.md  async multiplayer: what shipped, what was left out and why
```

## Saving

One `localStorage` slot (`glasshouse.save.v1`), written after every action and every day. Reloading continues the same tenancy. The save also holds your tenancy seed/code, pen name, correspondence Show Cards and comparison board. There is no cloud save; clearing browser data or another device starts a new glasshouse (join a tenancy by code to play the same seed elsewhere).

## Configuration

`config.json` holds all balance numbers (weather strengths, comfort bands, action amounts, growth, prices, drop rates, rank thresholds, Insight awards, show purses, Heat thresholds…). `DESIGN.md` maps each tuning goal to the exact path. Content is data too: species, afflictions, weather, pests, materials, recipes, shop stock, themes, rivals and bed types are entries in the config, not branches in code.
