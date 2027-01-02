# The Glasshouse — Design & Balance

This document records every design decision, the balance numbers, and where to change them. **All numbers live in `config.json`**; the paths below are relative to its root. Code never hard-codes a tunable value.

---

## 1. Pitch and pillars

You are a 19th-century grower in a glasshouse that is half cathedral, half machine. Nurture fantasy plants from cutting to perfect bloom, keep the boiler alive, hunt pests, trade in the Arcade and carry a specimen from the village fête to the Royal Exhibition. Tone: gaslight, soot, fragile beauty, obsession.

| Pillar | How the game enforces it |
| --- | --- |
| **Diagnosis is the skill** | The plant's true conditions (moisture, humidity, warmth) and affliction are never printed. The lens shows only leaf/stem/soil-surface signs; hygrometer reads only soil moisture; the tell-tale dial reads only bed warmth. The same "curled, dull leaves" glance appears for every affliction. Only treatment success reveals that a reading was right — and only as Insight, never as a named cause. |
| **The conservatory is a machine** | Boiler pressure decays daily; stoking costs coal; pressure sets bed warmth; weather hits the boiler, the beds and the pest population at once. From Rank 5 every bed draws on one shared pressure budget and valves trade coal against heat. |
| **Two economies, two audiences** | Above: Sovereigns (coin) and Reknown (standing, only from shows and commissions). Below: pest parts, Fence money, Favour and Heat. Favour lowers Reknown; bribes are paid in Reknown. |
| **Everything connects** | Weather → pest arrival → parts → workshop remedies and lures → healthier, better-formed plants → show scores → Reknown → county/national/royal access and patron commissions. |

**Language:** British English throughout (`colour`, `centre`, `grey`; in-game labels: Sovereigns, Reknown, “Mist”, “Village Fête”).

---

## 2. Technical decisions

- **Plain HTML/CSS/JS modules, no build step, no runtime network calls.** `index.html` loads `src/main.js`; `fetch('config.json')` reads the single tuning file. One library is vendored: **Three.js r188 (MIT)** under `vendor/three/` (`three.module.js`, `three.core.js`, plus the `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`, `ShaderPass`, `MaskPass`, `RoomEnvironment` and shader addons), wired with an inline import map. Published as static files on GitHub Pages.
- **Why a static server is needed locally:** browsers block `fetch()` and ES modules on `file://`. The online copy has no such limitation; locally use `python -m http.server 8010` (or `npm run serve`). This is the only concession; there is no backend code.
- **Graphics engine review and the Three.js switch.** After the first build the landscape was reviewed on GitHub (1 January 2027): Three.js `mrdoob/three.js` (~124k stars, MIT, pushed that day, latest r188), PixiJS `pixijs/pixijs` (~49k stars, MIT, WebGL/WebGPU 2D), Babylon.js (~27k, Apache-2.0), Phaser (~41k, MIT, 2D game framework), PlayCanvas (~17.7k, MIT, WebGL2/WebGPU), OGL (~4.8k) and regl (~5.6k). **Three.js was chosen** because the game needs a real-time lit 3D scene rather than a faster 2D sprite engine, it is MIT and actively maintained, it can be vendored for offline/static use, and its addons cover bloom, tone mapping and environment lighting without a framework. M6's original Canvas 2D scene (`src/render.js`) was therefore replaced as the primary room renderer by `src/three-render.js`, a Three.js diorama with an iron-and-glass apse, PBR floor, real 3D pots and plants, boiler, lamps, weather sky and particles; the painted Canvas 2D renderer remains as an automatic fallback if WebGL cannot start. The close-up similarly uses `src/closeup-three.js`. No rules or save format changed; both room and close-up read state only. See §18 for the room renderer and §17 for the close-up. The greenhouse is still not a first-person walk-around 3D world; the camera is fixed to a composed diorama view with a small orbit in the close-up.
- **Persistence:** one `localStorage` slot, `config.save.key` (`glasshouse.save.v1`), schema `config.save.schema` (1). `src/state.js` guards against malformed saves and older schemas (a mismatched schema is ignored, not half-loaded). The save is written after every action, day and view change.
- **Determinism:** all randomness runs through a seeded generator whose state is stored in the save (`state.rngState`). A new game's seed is drawn from time and `Math.random`; tests pass an explicit seed. Given the same seed and the same choices, the weather sequence, pest arrivals, rival scores and grafting jitter are repeatable. (This matters for the async multiplayer options in `MULTIPLAYER_OPTIONS.md`.)
- **Separation:** `rules.js`, `leveling.js`, `rng.js` and `share.js` are pure Node-testable; `render.js` (Canvas 2D fallback), `three-render.js`, `closeup3d.js`, `closeup-three.js`, `three-fx.js` and `ui.js` are presentation only; `main.js` wires them. The vendored Three.js modules are static assets, not rules dependencies.

---

## 3. The day

`config.day`

| Value | Default | Meaning |
| --- | --- | --- |
| `interventionsPerDay` | 6 | The grower's **daily strength**: Water, Mist, Stoke, using an item, taking a cutting/seed, grafting, fitting an implant and each capture attempt all spend one. Instruments and housekeeping (tidying junk) are free. A Sopor Lily haze or a bandaged hand costs one more, floored at `minInterventions`. |
| `showIntervalDays` | 14 | Fortnightly show cycle and shop restock cycle. |
| `firstShowDay` | 12 | First village fête; the opening orchid is at growth 46 and reaches bloom around day 9–11 with steady care. |

Order of resolution when **End the day** is pressed (`endDay` in `rules.js`):

1. Apprentice (Rank 9) waters any bay whose plant is more than 10 below its moisture comfort floor (+16).
2. Boiler pressure decays: `(pressureDecay + weather.boilerDrain + demand × budgetDemandDrain + rustcaps × rustcapDrain) × valve.decay` — the demand term only from Rank 5. `rustcapDrain` is added after the valve multiplier.
3. Night toll in each bay, for the weather **of the day just ending**: warmth relaxes towards `baseWarmth + (pressure − neutral) × warmthPerPressurePoint × valve.warmth + weather.warmthHold + bedType.warmthMod`; soil evaporates `(weather.evaporation + max(0, warmth − species.warmThreshold) × species.warmEvaporation) × bedType.evapMul`; humidity relaxes towards `weather.ambientHumidity + bedType.humidityMod`.
4. Affliction progress (see §4), growth, vigour, rescue tracking, death.
5. Neighbour effects: Emberfern sheds +2.5 warmth to neighbours when its own bed is above comfort + 2; Broken Orchid adds +1.2 severity to neighbours. **Ward beds are immune.**
6. Pests: Snaresnap eats one resident pest and gains +3 growth; new arrivals are rolled (see §8).
7. Heat decays; crossing inspector / shakedown / raid thresholds fires (see §10).
8. The day advances: a new weather is drawn, its onset is applied to every living plant when the weather changes, and — if it is a Gale — pollen drifts between neighbouring bays (see §6). Actions reset.
9. A show closes unentered (next one scheduled), shops restock on the show cycle, patron commissions expire/refresh.

On the glasshouse panel, one action is two clicks (choose instrument, read; choose intervention, see the journal line). The journal never interprets; it records weather prose, actions and events.

---

## 4. Diagnosis and afflictions

### Hidden model

Each living plant carries six continuous values 0–100: `moisture`, `humidity`, `warmth` (the bed environment) and `vigour`, `severity`, `growth`. The cause of illness is whichever affliction currently has the largest **stress**, where stress is a sum of weighted shortfalls outside the species' comfort band:

```
stress(cause) = Σ over drivers: weight × distance outside band
```

`afflictions` in `config.json`:

| id | Label (internal only) | Treatment that answers it | Progression | Recovery | Drivers (field, direction, from, weight) | Obscurity |
| --- | --- | --- | --- | --- | --- | --- |
| `drought` | Parched root | **Water** | 0.55 | 7/day | moisture below min ×1.0; warmth above max ×0.35 | common |
| `damp` | Root rot | **Stoke** | 0.50 | 6/day | moisture above max ×1.0; humidity above max ×0.35; warmth below min ×0.3 | common |
| `scorch` | Heat scorch | **Mist** | 0.60 | 7/day | warmth above max ×1.0; humidity below min ×0.4; moisture below min ×0.25 | common |
| `chill` | Cold canker | **Stoke** | 0.50 | 6/day | warmth below min ×1.0; moisture above max ×0.25 | obscure |

- Total stress is multiplied by hardiness mitigation `1 − hardiness/100 × 0.25` (0–25% less stress). `1.0` per implant when the bed is wetter than the plant likes is added for implanted plants (0.5 × implant count × `implants.dampExtraStress`).
- If stress > 0.5: dominant cause becomes the plant's `cause`, severity rises by `stress × progression` (of the dominant cause) plus pest damage; the episode is active. A change of cause resets the episode's diagnosis flag and, on Mimic Vine, picks a new decoy appearance.
- If stress ≤ 0.5 but pests are present: pests keep adding severity; no recovery.
- Otherwise severity falls by the current cause's recovery (or 0 if none). When severity reaches 0: cause clears, `episodeActive` ends, `learned[species]` increments, and the **treatment carried through** award is paid once per episode.
- The dominant affliction's recovery is used when no stress remains even if the cause has just been cleared.

### What the player sees

- **Glance** (`glanceBands` in config): five severity bands with identical text for every affliction (0 healthy, 1–19 mending, 20–49, 50–74, 75–100). The starting severity 24 shows the third band: “The leaves hang half-closed and dulled, as though listening to bad news.”
- **Brass lens** (`afflictions.*.lens`): three texts per cause — `sick` (severity ≥ 15), `mending` (1–14), `gone` (when severity is 0; drawn from `lastCause`). These *are* cause-specific, but they are observation, not labels, and require inference alongside the other instruments. Mimic Vine (`species.mimicLens`) shows a randomly chosen *other* cause's lens text while ill — the instruments and the eventual recovery are the truth. A dead plant answers nothing.
- **Reveal rules:** `tools.master_lens` (crafted) appends the internal label when severity ≥ 15; an `implant_eye` (Ocular Lens) appends it at any severity. Nothing else names the cause.
- **Hygrometer:** gives a 0–100 dial of `moisture` with a word (`instrumentWords.moisture`: ≤20 Bone-dry, ≤34 Dry, ≤50 Damp, ≤68 Wet, >68 Sodden). It reads zero for an empty bay and still reads the soil round a husk.
- **Tell-tale dial:** dial of `warmth` with a word (`instrumentWords.warmth`: ≤36 Cold, ≤46 Cool, ≤56 Temperate, ≤68 Warm, >68 Hot).
- **No diagnosis is ever stated.** The only feedback that a choice was right is the Insight line (“Something in the specimen answers. Insight +X (Cultivation).”), paid once per episode on the first action that matches `afflictions[cause].treatment`.

### Wrong treatment

Wrong treatment is not a bolted-on penalty table; it is physical. Watering a drowned plant raises moisture further above the comfort band, so overnight stress and severity climb. Stoking a scorched bed raises warmth. Misting a root-rotted bed raises humidity. This is asserted for all three starting causes by test. A merely unhelpful action (e.g. mist on drought) fails to remove the cause, so the affliction keeps progressing. Blunt cures (tonics) lower severity temporarily but do not remove the condition, so the cause returns unless the environment is right.

### Vigour, rescue, death

`config.damage`: while stress > 0.5 or pests are present, vigour falls by `unwellDrain (0.35) + max(0, severity − wearThreshold (18)) × wearRate (0.1) + pests × pests.damage.vigour (0.35)`; otherwise it rises by `vigourRecovery (2.0)` at severity 0, or 0.4 while mending. Starting vigour 76, starting severity 24. Neglect alone kills a Glass Orchid in roughly 13–16 fair days (test capped at 20); the early-game pests and weather can shorten or lengthen that. **At vigour 0 the plant is dead, permanently**: `dead = true`, pests cleared, all care actions and grafts refuse it, a dead plant never changes again, and a save round-trip keeps it dead. Only clearing the husk (free) makes the bay usable.

**Rescue:** each day with vigour below `riskVigour` (20) increments `riskDays`; on reaching `recoveryVigour` (45) alive, a Rescue award of `rescueBase (80) + rescuePerRiskDay (20) × riskDays` is paid once (decayed per species).

### Where to tune

| Goal | Path |
| --- | --- |
| Faster/slower kill from neglect | `afflictions.*.progression`, `damage.*` |
| Harsher/gentler diagnosis | `afflictions.*.drivers[*].weight`, `species.*.comfort` |
| Different wrong-treatment strength | `actions.*` amounts, `afflictions.*.drivers` |
| Ambiguity texts and lens wording | `glanceBands`, `afflictions.*.lens` |
| Dial words | `instrumentWords` |
| Starting severity / vigour / growth / cause | `start.*` (`cause: "any"` picks from `start.causes`) |
| Pests keeping a plant sick | `pests.damage`, `pests.spawnBase` |

---

## 5. Plants

### Trait model

Numeric traits `vigour` (innate hardiness of line — currently used as a rolled trait and show input via cultivar; hardiness drives stress mitigation; bloomSize, scent and variegation drive show and price), `hardiness`, `bloomSize`, `scent`, `variegation`, plus `colour` strings. `rarity` (1–10 scale, species value 2–7) sits on the species, copied to a cultivar as `plant.rarity` when grafting. Seeds and cuttings roll each numeric trait with ±`grafting.seedVigourVariance` (6). Condition is not a trait roll; it is `vigour` plus severity.

### Growth stages (`stages`)

`cutting` (0) → `seedling` (8) → `growing` (25) → `budding` (60) → `bloom` (100). Growth per day = `species.growthPerDay × weather.growthMul × bedType.growthMul × (climber bonus in Arboreal Cage) × (severity penalty: max(0.2, 1 − severity/120)) × (Lantern no-glow penalty 0.7) × implant growth multipliers × (1 + (warmth − 55) × 0.003)`. Seeds start at growth 4, shop cuttings at 20, grafts at `grafting.startGrowth` (10). First reach of bloom pays 150 Insight once per species and triggers illegal-bloom Heat.

### Species (`species`)

| id | Name | Rarity | Guide | Seed price / Rank | Growth/day | Moisture | Humidity | Warmth | Tags | Mechanic as implemented |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `glass_orchid` | Glass Orchid | 3 | 28 | 18 / 1 | 6.0 | 34–66 | 48–76 | 44–64 | glass, pale, fragile | Starting species; tight bands make humidity swings bite. |
| `emberfern` | Emberfern | 2 | 20 | 10 / 1 | 6.8 | 28–58 | 30–60 | 52–76 | ember, fire, soot | When its warmth exceeds comfort + 2 it adds +2.5 warmth to each neighbour (hardiness-mitigated). Fern renderer with glowing tips. |
| `lantern_bloom` | Lantern Bloom | 4 | 38 | 24 / 1 | 5.4 | 38–70 | 46–74 | 42–62 | glow, pale | Growth ×0.7 and dim bulbs unless an adjacent living bay holds a species tagged `glow`. |
| `rustcap` | Rustcap | 2 | 18 | 9 / 2 | 6.2 | 55–85 | 65–92 | 24–48 | dark, soot, deep | Adds `boiler.rustcapDrain` (1.6) pressure decay per day per living Rustcap. |
| `mimic_vine` | Mimic Vine | 4 | 42 | 26 / 2 | 6.0 | 34–68 | 42–74 | 40–64 | climber, deceptive | Lens shows another cause's sick text (deterministic pick per episode). |
| `sopor_lily` | Sopor Lily | 5 | 52 | 32 / 3 | 5.0 | 40-72 | 50-80 | 42-62 | pale, fragrant, deep | Perfume cuts pest arrival x0.55 on its own and adjacent bays. From growth 25, each night rolls `sopor.chance` 0.35 for morning haze: the grower loses one intervention that day until they take Smelling Salts (one `reagent_salts`, from the alert, costing no intervention). |
| `snaresnap` | Snaresnap | 5 | 48 | 30 / 4 | 5.6 | 44-78 | 55-88 | 40-62 | climber, carnivorous, deep | Eats one pest per night and gains +3 growth. From growth 60 and outside a Ward bed, one hazard per night: if cuttings are in stock it eats one on `snap.cuttingChance` 0.25; otherwise it bites a healthy apprentice on `apprenticeChance` 0.2 (they rest 2 nights and routine watering stops), else the grower on `fingerChance` 0.15 (a bandaged hand costs one intervention the next day). |
| `whisperleaf` | Whisperleaf | 6 | 44 | 30 (Fence) | 6.0 | 36–68 | 44–74 | 44–66 | illegal, narcotic, pale | Illegal. `heatGrow` 9, `heatSale` 14, `fenceMult` 4.0. |
| `gravid_pod` | Gravid Pod | 6 | 50 | 34 (Fence) | 6.6 | 38–70 | 46–76 | 46–68 | illegal, invasive, green | Illegal. Heat 10 / 15, Fence ×3.2. From growth 80, each night `selfSow.chance` 0.35 plants one seed in the first empty non-Ward bay, up to 2 seeds per parent and 5 living Gravid Pods in total. Self-sown seedlings start at growth 4, carry no Insight award and still add Heat if they bloom. |
| `emberdust_poppy` | Emberdust Poppy | 6 | 48 | 36 (Fence) | 5.8 | 28–56 | 28–58 | 56–80 | illegal, ember, glow | Illegal. Counts as a `glow` neighbour; Heat 10 / 16, Fence ×4.2; draws a warm glow. |
| `nightshade_bloom` | Nightshade Bloom | 7 | 56 | 40 (Fence) | 5.4 | 40–72 | 48–78 | 42–64 | illegal, venom, dark | Illegal. Heat 12 / 20, Fence ×4.8. |
| `broken_orchid` | Broken Orchid | 7 | 52 | 38 (Fence) | 6.2 | 32–64 | 46–78 | 44–66 | illegal, glass, unstable | Illegal. Adds +1.2 severity/day to adjacent bays (Ward beds immune). Heat 12 / 18, Fence ×4.0. |

`species.*.drift`: `warmThreshold` (warmth above which extra evaporation begins), `warmEvaporation` (moisture per degree per day), `humidityRelax` (fraction of the gap to ambient closed per day). `bloomStyle` selects the renderer. `pestSusceptibility` weights pest choice (unspecified pests count 0.6).

**Species mechanics now implemented, with honest abstractions:** Sopor Lily's stun is an action-costing morning haze (never fewer than `day.minInterventions` 1 intervention) cleared by Smelling Salts rather than a lost-time cutscene. A Snaresnap's "finger" is a bandaged hand that costs one intervention; it does not permanently maim the grower, and a bitten apprentice rests two nights rather than being eaten. Gravid Pod seeds self-sow into empty bays as described above. "Cracks with humidity swings" remains a flavour description of the Glass Orchid's narrow comfort bands and scorch humidity weight rather than a separate cracking subsystem.

---

## 6. Weather

`weather.types` — every weather has `onset` (deltas applied to each living plant the moment the weather arrives), `warmthHold` (added to the night's warmth target while it lasts), `ambientHumidity`, `evaporation`, `boilerDrain`, `pestFactor`, `growthMul`, `weight` (draw weight), plus colours and prose for the painter.

| id | Label | Onset warmth / moisture / humidity | Hold | Ambient RH | Evap | Boiler drain | Pest × | Growth × | Weight |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fair` | Fair | 0 / 0 / 0 | 0 | 52 | 5 | 4 | 1.0 | 1.0 | 34 |
| `heatwave` | Heatwave | +12 / −8 / −10 | +14 | 28 | 11 | 10 | 1.25 | 1.0 | 12 |
| `frost` | Frost | −14 / +2 / −4 | −12 | 40 | 3 | 9 | 0.5 | 1.0 | 12 |
| `storm` | Storm | −4 / +14 / +14 | −3 | 84 | 1 | 8 | 0.8 | 1.0 | 12 |
| `fog` | Fog | −2 / +4 / +12 | −2 | 88 | 1 | 5 | 1.5 | 0.94 | 12 |
| `smog` | Smog | +2 / 0 / +2 | +3 | 60 | 3 | 7 | 1.4 | 0.85 | 11 |
| `gale` | Gale | −5 / −4 / −8 | −4 | 38 | 8 | 7 | 1.1 | 1.0 | 10 |

- **Forecast:** `state.weatherPlan` holds today and the next two days (`weather.planLength` 3). The top bar always shows tomorrow and the day after (the brief asks 1–2 days ahead). A new draw never repeats a non-fair weather immediately (up to 3 re-draws).
- **Gentle opening:** new games always start `fair, fair, <drawn>`. Weather first turns on Day 3. This is a deliberate onboarding cushion.
- **Worked tension:** with pressure P, the Glass Orchid's warmth target is `50 + (P − 45) × 0.32 + hold`. In a Heatwave (+14 hold, +12 onset) a stoked boiler pushes it past its 64 warmth ceiling and into scorch; letting the fire die and misting holds it. In a Frost (−12 hold, −14 onset) an unstoked pressure below about 64 cannot keep it above 44 warmth, so the forecast is the cue to stoke before the frost arrives.
- **Gale pollen drift** (`config.drift`): when a new day is a Gale, each adjacent pair of bays not warded, where at least one plant has growth ≥ 45, has `chance` 0.35 of the larger plant donating its species tags to the other (`extraTags`, affecting show theme matching and cultivar inheritance), plus +3 variegation. The journal describes it. This is cross-breeding *between your own beds*; rival gardens are not simulated as pollen sources.

**Tuning:** `weather.types.*` (strength, drain, pest factor), `weather.types.*.weight` (frequency), `weather.planLength`, `boiler.warmthPerPressurePoint`, `drift.*`.

---

## 7. Boiler, steam and beds

### Boiler (`boiler`)

| Key | Value | Meaning |
| --- | --- | --- |
| `initialPressure` | 52 | New-game pressure. |
| `neutralPressure` | 45 | Pressure at which pipes neither warm nor chill. |
| `baseWarmth` | 50 | Warmth target at neutral pressure with no weather hold. |
| `warmthPerPressurePoint` | 0.32 | Warmth target added per pressure point above neutral (× valve warmth). |
| `warmthRelax` | 0.5 | Fraction of the gap to target warmth closed each night. |
| `pressureDecay` | 4 | Base daily pressure loss. |
| `stoke.pressureGain` | 26 | Pressure per Stoke (× valve gain); 1 lump of coal; +3 warmth all plants; −3 humidity. |
| `budgetDemandDrain` | 0.55 | Per point of total bed steam demand per day (Rank 5+ only). |
| `rustcapDrain` | 1.6 | Per living Rustcap per day. |
| `coalMax` | 36 | Coal bunker capacity. |
| `valves.1` Banked | gain 0.70, decay 0.65, warmth 0.75 | Less per stoke, slower loss. |
| `valves.2` Steady | 1.0 / 1.0 / 1.0 | Default. |
| `valves.3` Roaring | 1.25 / 1.35 / 1.30 | More per stoke, more heat, faster decay. |

Valve `decay` multiplies `(pressureDecay + weather.boilerDrain)`; valve `gain` multiplies stoke pressure; valve `warmth` multiplies the pressure-to-warmth slope (and only applies once the budget is unlocked at Rank 5). Before Rank 5 the valve row is disabled and beds warm alike. Test: Roaring gives more pressure per lump than Banked; adding beds (demand) makes pressure fall faster.

### Bed types (`bedTypes`) and slots (`bedSlots`)

Each type has `demand` (steam draw, Rank 5+), `warmthMod`, `humidityMod`, `evapMul`, `growthMul`, `climberBonus`, `costMul`, `unlock` (unlock feature key or `rank1`).

| id | Name | Demand | Warmth mod | Humidity mod | Evap × | Growth × | Climber × | Cost × | Unlocked |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `glass_bay` | Glass Bay | 1.0 | 0 | 0 | 1.0 | 1.0 | 1.0 | 1.0 | start |
| `cellar_bed` | Cellar Bed | 0.0 | −10 | −6 | 0.4 | 0.9 | 1.0 | 0.9 | Rank 4 (black market); hides 75% of Heat (`heatFactor` 0.25) |
| `decoy_bay` | Decoy Bay | 0.5 | +2 | 0 | 1.1 | 1.15 | 1.0 | 0.7 | Rank 4; if it holds a living legal plant, all Heat gains ×0.6 (`decoyFactor`) |
| `fungal_bed` | Fungal Bed | 0.5 | −8 | +18 | 0.6 | 1.0 | 1.0 | 1.2 | Rank 7 |
| `ember_frame` | Ember Frame | 1.4 | +12 | −15 | 1.5 | 1.0 | 1.0 | 1.3 | Rank 7 |
| `ward_bed` | Ward Bed | 1.2 | 0 | −5 | 1.0 | 0.9 | 1.0 | 1.5 | Rank 7; no pest arrivals, blocks neighbour scorch/corruption and Gale pollen |
| `arboreal_cage` | Arboreal Cage | 0.8 | 0 | 0 | 1.0 | 1.0 | 1.3 | 1.4 | Rank 8 (tag `climber` only) |
| `bog_tank` | Bog Tank | 1.0 | +2 | +20 | 0.5 | 1.0 | 1.0 | 1.6 | Rank 8 |

Slots (index = beds already built): 1–2 free; 3rd costs 40 × `costMul`, 4th 85, both requiring Rank 4; 5th–8th cost 240 / 360 / 520 / 760, requiring Rank 9 (Curator's annexe). Building a bed type for the first time pays 60 Insight (Workshop, once per type). Plants in beds are shown in two rows of four on the canvas when there are more than four.

**Tuning:** `bedSlots[*].cost`, `bedTypes.*` mods, `boiler.*`. Demand only bites once `unlocks.pressureBudget` (5) is reached; to make the steam budget matter earlier, lower that number.

---

## 8. Pests, capture, parts, crafting

`pests`: `spawnBase` 0.16 per living plant per day, capped at `maxPerBed` 3; modified by weather `pestFactor`, Sopor Lily perfume (×0.55 per neighbouring or own Sopor Lily), and plant weakness `(1 + (1 − vigour/100) × 0.6)`; suppressed by `wardDays` (Ward Poultice) and by Ward beds. A spawning bed picks a pest weighted by `pest.weight × weatherBias × speciesSusceptibility`. Damage: `damage.severity` 0.7 per pest per day (added to severity, prevents recovery), `damage.vigour` 0.35 per pest per day.

| id | Pest | Parts (live capture) | Scraps (killed) | Weather bias | Weight |
| --- | --- | --- | --- | --- | --- |
| `soot_moth` | Soot Moth | 1 iridescent wings, 1 silk | 2 chitin scrap | fog 1.6, smog 1.4, heatwave 1.2 | 10 |
| `brass_aphid` | Brass Aphid | 1 chitin | 2 chitin scrap | heatwave 1.4, gale 1.3 | 12 |
| `glass_midge` | Glass Midge | 1 phosphorescent dust | 1 chitin scrap | fog 1.7, storm 1.3, heatwave 1.1 | 11 |
| `bell_wasp` | Bell Wasp | 1 venom sacs, 1 pheromone glands | 2 chitin scrap | heatwave 1.5, smog 1.2 | 7 |
| `cinder_beetle` | Cinder Beetle | 2 chitin, 1 pheromone glands | 3 chitin scrap | heatwave 1.8, frost 0.4 | 8 |

**Capture** (`pests.capture`): a timing bar sweeps 0→1→0 in `sweepSeconds` 1.7s. Live band width = `zoneBase` 0.14 + `netBonus` 0.16 if net + `tweezersBonus` 0.08 if tweezers + `lampBonus` 0.26 if a Pheromone Lamp is lit for that attempt (cap 0.72). Kill band extends `killHalfWidth` 0.2 either side of the live band; the rest misses. Live = all listed parts, first discovery sets the Codex page (+25 Insight, Workshop, once) and counts toward the Codex; killed = scraps only; miss = nothing, pest stays. Every attempt costs one intervention and removes one pest only on live/kill. A Sticky Trap item removes one pest as scraps without a bar (one intervention). A lit lamp is consumed whether or not the attempt succeeds.

**Snaresnap hazards** (`species.snaresnap.snap`; checked each night after it eats one pest, for growth ≥ 60 and never in a Ward bed): with any cuttings in stock it tries `cuttingChance` 0.25 to eat one (chosen with `randInt`); otherwise it tries `apprenticeChance` 0.2 to bite a rested, unlocked apprentice (no effect before Rank 9 or while they are already resting), and if that does not happen it tries `fingerChance` 0.15 to bite the grower. A bite sets `state.snapBite = {days: 1, lost: 1}`, costing one intervention the following day; the bandage is gone after that day's night. An apprentice bite sets `apprenticeRestDays = snap.apprenticeRestDays` 2: at the top of the next two `endDay` calls the apprentice skips routine watering, a journal line records it, and the counter falls by one. Cuttings eaten are removed from `state.cuttings`, named in the journal, and are not compensated.

**Gravid Pod self-sowing** (`species.gravid_pod.selfSow`): after pests and before Heat each night, every living Gravid Pod at growth ≥ 80 with fewer than `maxPerPlant` 2 self-sown children and while the glasshouse holds fewer than `maxPlants` 5 living Gravid Pods rolls `chance` 0.35. On success the first empty bay whose bed type is not `ward` receives a new `makePlant(..., 'gravid_pod', { growth: 4, vigour: 70 })` with `selfSown: true`; the parent's `selfSown` counter rises by one and the journal names the bay. If no such bay exists, or the cap is reached, nothing happens and the roll is not consumed. A Ward bed is never chosen. Self-sown plants carry no new-species Insight (the parent already discovered it), grow normally, and add Heat on blooming as any illegal plant does.

**Materials** (`materials`): chitin 4, iridescent wings 7, venom sacs 9, pheromone glands 8, silk 6, phosphorescent dust 10, chitin scrap 1 (Apothecary values in `trade.apothecaryParts`).

**Recipes** (`recipes`, bench at Rank 5, first make of each pays 60 Workshop Insight once):

| Recipe | Needs | Gives |
| --- | --- | --- |
| Superior Tonic | chitin 1, venom sacs 1, reagent salts 1 | `tonic_superior` ×1 |
| Growth Serum | phosphorescent dust 1, silk 1, reagent spirit 1 | `growth_serum` ×1 (+10 growth) |
| Ward Poultice | chitin 2, silk 1 | `ward_poultice` ×1 (−15 severity, no pests for 3 days) |
| Show Lure | pheromone glands 1, phosphorescent dust 1 | `show_lure` ×1 (+10 show score for the next show that specimen enters) |
| Brass Trinket | iridescent wings 1, silk 1 | `trinket` ×1 (sells for 14 at the stall) |
| Sticky Trap | chitin 1, silk 1 | `sticky_trap` ×1 |
| Pheromone Lamp | pheromone glands 1, reagent spirit 1 | `pheromone_lamp` ×1 |
| Master Lens | iridescent wings 1, phosphorescent dust 1, reagent spirit 1 | tool `master_lens` |

**Tuning:** `pests.spawnBase`, `pests.damage`, `pests.list.*.weatherBias`, `pests.capture.*`, `recipes[*].needs`.

---

## 9. Economy, Arcade and the market

### Currencies

- **Sovereigns** (`state.coins`): start 20. Sinks: coal (1 each; 5 for 5 from the Blacksmith), tools, tonics, seeds, implants, entry fees, beds, raids (25% fine). Sources: market, shows, Fence, commissions.
- **Reknown** (`state.reknown`): only from shows and patron commissions (and a little from a 1st-place reward roll). Spent only on shakedown bribes; it is never spent on goods. Its purpose is standing (the show circuit is gated by Insight rank, Reknown is the public score shown and the bribe currency).
- **Insight** (`state.insight`): never spent; see §12.
- **Genetics**: seeds and cuttings (inventory objects carrying rolled traits, optional cultivar name). Cuttings can be planted, grafted, sold to Old Pell, or received from rivals.
- **Favour / Heat**: see §10.

### Market value

`plantQuality = (0.55 + 0.45 × bloomSize/100 + scent/400) × (1 + variegation/300) × (0.6 + 0.4 × vigour/100) × (1 − severity/250)`, ×1.25 if a named cultivar.

`price = species.guidePrice × quality × channel`:
- **Stall** (`sellPlant channel 'stall'`): ×1.0; ×`themeMult` 1.5 if the plant matches the current show theme (tag or trait); × glut factor `max(glutMin 0.35, 1 − 0.2 × previous sales of that species this cycle)`. Glut resets at each restock. Legal plants only, in bloom, alive.
- **Wardian case** (`'wardian'`, Rank 8): ×`wardianMult` 1.6, no glut, no theme. First shipment pays 80 Workshop Insight once.
- **Auction house** (`'auction'`, Rank 10): ×`auctionMult` 1.25, named cultivars only.
- **The Fence** (`'fence'`, Rank 4): × species `fenceMult` (3.2–4.8). Illegal plants only, in bloom. Adds Heat and Favour; no Insight.

Market Insight (`insight.market`): `20 × (price/guidePrice)²` × 1.25 for auction sales; decayed per species (`sale:<species>`) so repeated dumping of one species pays less.

### Keepers and shops (`shops.list`)

Relationships (`state.shop.rel[keeper]`) rise by `relPerPurchase` 1 per purchase and `relPerTrade` 1 per part or cutting trade-in. Tiers `relTiers`: Cool (0 regard, no discount, no stock bonus), Known (8, 5% off, +1 stock per item), Trusted (20, 10% off, +1 stock), Confidant (40, 15% off, +2 stock). Every new tier reached pays `insight.workshop.newMerchantTier` 100 Insight once; the first purchase reaches the opening Cool tier, so first dealings still pay 100, and each later tier pays another 100. `state.flags.merchantTiers[keeper]` stores the highest tier index paid (0-3; older saves with `true` migrate to 0). `shopPrice` applies the current tier's `discount` at purchase time (the purchase that earns a new tier is at the old price); `shopStockFor` adds the tier's `stockBonus` to every item when `restock` runs at the start of each show cycle. Regard is not spent by buying. **Shop power is horizontal:** tools widen what you can do (capture bands, inspection, timing) rather than multiplying yields; tier discounts and stock are conveniences, not yield multipliers.

| Keeper | Rank | Wants | Stock (price, count per cycle) |
| --- | --- | --- | --- |
| **The Market Stall** | 1 | your best blooms | No stock; sells legal blooms and Curios (trinket 14); shows the price board from Rank 2. |
| **Apothecary** — Mrs. Cassia Wicker | 1 | pest parts | Restorative Tonic 9 (3); Distilled Spirit 5 (6); Smelling Salts 6 (6); Superior Tonic 22 (2, R3); Growth Serum 16 (2, R3); Nutrient Feed 12 (3, R3). Buys any part at `trade.apothecaryParts` (chitin 3, wings 6, venom 9, glands 8, silk 5, dust 10, scrap 1). |
| **Seedsman** — Old Pell | 1 | coin, cuttings | Seeds: Glass Orchid 18 (2), Emberfern 10 (3), Lantern Bloom 24 (2); rank 2: Rustcap 9 (2), Mimic Vine 26 (2); rank 3: Sopor Lily 32 (1); rank 4: Snaresnap 30 (1). Buys cuttings at `guidePrice × cuttingValueFactor (0.35)` + 6 if named cultivar. |
| **Blacksmith** — Mr. Anselm Tarr | 1 | sovereigns | Coal scuttle, 5 lumps for 5 (4 per cycle; unlimited rank). Rank 3: Fine Net 18 (1), Brass Tweezers 14 (1), Boiler overhaul +14 pressure 8 (2), Sticky Trap 7 (3). Rank 5: Pheromone Lamp 9 (3). |
| **Graftworks** — Madame Verity Coil | 3 | coin and rare parts | Pressure-fed Heart 46 (1), Brass-leaf Weave 52 (1), Valve Stem 58 (1), Ocular Lens 48 (1). |
| **Patron's Agent** — Lady Honoria Vane's secretary | 6 | Reknown | One commission at a time; see below. |
| **The Fence** | 4 | illegal blooms | One seed each per cycle, 30–40 sovereigns: Whisperleaf, Gravid Pod, Emberdust Poppy, Nightshade Bloom, Broken Orchid. Buys illegal blooms only. |

**Items (`items`) and effects:** Restorative Tonic −12 severity +6 vigour; Superior Tonic −22 / +12; Nutrient Feed +8 vigour; Growth Serum +10 growth; Ward Poultice −15 severity and 3 pest-free days; Show Lure +10 at the next show; Sticky Trap kills a pest for scraps; Pheromone Lamp widens the live capture band by 26 points for one attempt; Brass Trinket sells for 14; reagents are bench-only. Using any of these costs one intervention.

**Patron commissions (`patron`):** at Rank 6 a card is always open, refreshed every `refreshDays` 14. Four templates, drawn by rng: Something that glows (tag `glow`, 48 sovereigns + 8 Reknown), Fragile glass (tag `glass` and bloom form ≥ 58, 44 + 9), A scent to remember (scent ≥ 75, 52 + 10), The collector's piece (rarity ≥ 5, 70 + 12). Deliver a matching living bloom-stage plant; the specimen is handed over. First commission pays 80 Workshop Insight once.

**Tuning:** `shops.list.*.stock[*].price/.stock/.rankReq`, `market.*`, `trade.*`, `patron.commissions`, `items.*.desc`.

---

## 10. Shows, rivals, implants, the underworld

### Shows (`shows`)

- Opens on `state.show.nextDay`: first **Day 12**, then every 14 days (Days 12, 26, 40…). Entering happens on that day only; if the day is ended without entering, the show is recorded as missed and the next is scheduled. Entry costs `shows.entryFee[circuitIndex]` (3 / 8 / 20 / 48) and needs one living specimen in **bloom**. The specimen returns to its bay afterwards (lure flag consumed). A banned grower cannot enter.
- **Theme** (`shows.themes`): rotates by +3 positions each show. Seven themes: Things That Glow (tag glow), Pale Fragility (glass/pale), Ember and Ash (ember/fire/soot), Soot and Shadow (dark/deep), The Scented Hour (scent ≥ 65), Freaks of Form (variegation ≥ 35), Beautiful Poisons (venom/narcotic). Each carries a bonus of 30 for a matching specimen (any one matching tag/trait; no stacking).
- **Score** (`scorePlant`, weights in `shows.weights`): `bloomSize × 0.45 + (vigour × 0.6 + (100 − severity) × 0.4) × 0.35 + rarity × 2.0 + theme bonus (30 or 0) + cultivar 4 + min(3, variegation/20) + lure 10`. Roughly: a healthy Glass Orchid in bloom off-theme scores 64; on-theme up to 94. Modified entries gain nothing and carry scandal risk.
- **Circuits** (`shows.circuits`): Village Fête (Rank 1, purse 18/10/5, Reknown 6/4/2, rivals ×1.0), County Show (Rank 6, 56/30/15, Reknown 14/9/5, rivals ×1.3), National Exhibition (Rank 8, 140/80/40, Reknown 30/18/10, rivals ×1.7), Royal Exhibition (Rank 10, 340/200/100, Reknown 60/38/20, rivals ×2.2). The highest circuit whose `rankReq` is met is used.
- **Rivals** (`shows.rivalRoster`): each show every rival scores `base × circuit.rivalScale × (1 + variance × U(−1,1))`. Bases: Miss Havisham 72 ±8%, Dr. Vex 69 ±10%, The Willow Sisters 67 ±7%, Barnaby Soot 64 ±8%. Beating a rival increments its count; on reaching `beatUnlockAt` 3 (and once only), that rival sends a cutting of their signature species with their flavour line. Rival scores scale by the circuit's `rivalScale`; the rivals' own gardens are not simulated and the player's gale pollen does not reach them.
- **Prizes:** top three get the circuit's purse and Reknown; first place additionally rolls the `rewardTable` (Lantern Bloom seed, Sopor Lily seed, Snaresnap seed, trinket, 5 coal, +4 Reknown, or a Show Lure; weights 4/3/3/3/3/2/3/2). Unplaced entries earn nothing but are seen by rivals (beating counts still apply).
- **Scandal:** a modified entry (any implant) has `implants.scandalChance` 0.30 + `scandalExtraPerImplant` 0.10 per extra implant of being struck from the rolls: no purse or Reknown, −15 Reknown, barred for 14 days. Pure specimens are never scandalous.
- **Tuning:** `shows.circuits[*].purse/reknown/rankReq/rivalScale/entryFee`, `shows.weights`, `shows.themes`, `rivalRoster[*].base/variance`, `beatUnlockAt`, `rewardTable`, `implants.scandal*`, `day.firstShowDay/showIntervalDays`.

### Implants (`items.implant_*`, `implants.list`)

| Item | Price | Effect |
| --- | --- | --- |
| Pressure-fed Heart | 46 | +8 vigour on fitting; ×1.10 growth per day; +0.25 steam demand. |
| Brass-leaf Weave | 52 | +15 hardiness (up to 15% extra stress mitigation); +0.25 steam demand. |
| Valve Stem | 58 | ×1.20 growth per day; +0.25 steam demand. |
| Ocular Lens | 48 | The lens names the affliction at any severity; +0.25 steam demand. |

Fitting costs one intervention; one of each per specimen. Any implant sets `modified = true`. Implanted plants suffer extra stress when their bed is wetter than they like (`implants.dampExtraStress` 1.0, halved per implant in code: 0.5 × count × 1.0). A grafted child of modified parents loses 5 hardiness. Implants give no show bonus — they are productivity and diagnosis tools for the Open grafter, while Pure growers keep the show ceiling and never risk scandal. This is the intended two-playstyle tension.

### The underworld (`blackMarket`, `drift`)

- Illegal seed is sold only by the Fence (Rank 4). Illegal plants cannot be sold at the stall; only the Fence buys them, at species `fenceMult` × guide price × quality.
- **Heat** rises: at bloom (in `endDay`/grow) by `heatGrow` × hiding factor of the bay; on a Fence sale by `heatSale` × hiding factor. Hiding factor = `bedType.heatFactor` (Cellar 0.25, others 1.0) × `decoyFactor` 0.6 if any Decoy Bay currently holds a living legal plant. Heat decays by `heatDecay` 1.2 per day.
- **Thresholds** (checked each night, tier = 3 if ≥ raidAt, 2 if ≥ shakedownAt, 1 if ≥ inspectorAt, else 0; action fires when the tier rises above `state.heatTier`):
  - `inspectorAt` 25 — a warning only (journal).
  - `shakedownAt` 50 — a man waits by the boiler: pay `ceil(Heat/2)` Reknown to launder Heat to `bribeHeatTo` 12 and gain +2 Favour, or refuse. Refusing leaves Heat where it is; a later rise to the raid tier triggers the raid. If the player cannot afford it, the button is disabled.
  - `raidAt` 80 — lose every illegal plant, illegal seed and illegal cutting; a fine of `raidFineFraction` 25% of current sovereigns; `raidHeatTo` 15; banned from shows for `raidBanDays` 14 (shows cannot be entered while `day < showBanUntilDay`).
- **Favour** +`favourPerSale` 4 per Fence sale (+2 per shakedown paid). Each Favour gain lowers Reknown by `reknownLossPerFavour` 0.5 (floored at 0): the two audiences dislike each other. Favour is now spendable on the Fence view under "Favours owed to you"; rewards live in `blackMarket.favourShop` and cost Favour without changing Reknown or coins. Shipped rewards: **A quiet word** (6 Favour) lowers Heat by 15; **A black packet** (5 Favour) gives one seed of a randomly chosen illegal species (no up-front Heat; normal Heat applies when grown or sold). Spending Favour does not lower Reknown, while earning it does. Button is disabled below the cost; `spendFavour` refuses unknown rewards.
- Fence stock: one seed each of the five illegal species per show cycle, 30–40 sovereigns.
- **Tuning:** `blackMarket.*`, `species.*.heatGrow/heatSale/fenceMult/corruption`, `bedTypes.cellar_bed.heatFactor`, `bedTypes.decoy_bay.decoyFactor`.

---

## 11. Grafting, propagation, cultivars, higher ranks

- **Grafting** (`grafting`, Rank 4, `graft`): two different bays with living plants at growth ≥ 25. Child takes parent A's species and bay A; bay B is emptied; both parents are consumed. Numeric traits = average of parents + uniform jitter ±7, clamped 1–100; non-numeric trait from the stronger parent; colour text kept; tags are the union (so mechanics like `glow`, `ember`, `climber` and themes carry across); `extraTags` carries the union too. Rarity = max(rarities) + 1 if the species differ, +1 more at Rank 10 (`legendary`), capped at 7. Name = prefix + suffix from `namePrefixes`/`nameSuffixes`, re-rolled if already in use. Child starts at growth 10, vigour 72, named cultivar `{name, parents, generation}`. A cultivar sells for ×1.25 market quality, scores +4 at shows, can be auctioned at Rank 10, and can be cut/sold/planted like any cutting. First successful graft pays 60 Workshop Insight once. Costs one intervention.
- **Cuttings** (from the start): living specimen at growth ≥ 25; costs one intervention, parent loses 4 vigour (never below 1); produces `{species, traits, cultivar?, extraTags?}` in `state.cuttings` (plantable as a seedling at growth 20, or sellable to Old Pell).
- **Propagation** (`unlocks.propagation` Rank 7): Collect seed from a living bloom-stage plant (one intervention) → seed packet with traits jittered ±4, cultivar name and extra tags inherited. Seeds (collected or bought) plant as a cutting-stage plant at growth 4. First planting of a species pays the 200 new-species award once per species (the starting Glass Orchid is marked as already known; the two starting seed packets are not).
- **Wardian case** (Rank 8): ships a legal bloom plant for ×1.6 market value, no glut; first shipment pays 80 Workshop Insight once.
- **Auction house** (Rank 10): named cultivars ×1.25 value and ×1.25 market Insight; shows only for cultivars.
- **Annexe and apprentice** (Rank 9): bays 5–8 become buildable; the apprentice waters any bay below moisture floor − 10 by +16 each night (no intervention cost; before the night toll and before affliction checks).
- **Legendary hybridisation** (Rank 10): +1 rarity on every graft.

**Tuning:** `grafting.*`, `unlocks.*`, `species.*.guidePrice`, `market.wardianMult/auctionMult`, `insight.workshop.*`.

---

## 12. The Ladder — Insight, ranks and decay

Numbers in `insight` and `ranks`. Insight is never spent and never falls. Rank = the highest rank whose threshold is met.

| Rank | Name | At | Opens (as implemented) |
| --- | --- | --- | --- |
| 1 | Fenhand | 0 | Two Glass Bays, the brass lens, hygrometer and tell-tale dial; watering, misting and stoking; the market stall, the Seedsman's common packets, the Apothecary and coal from the Blacksmith; the village fête. |
| 2 | Seedkeeper | 300 | The price board; rarer slips at the Seedsman and cuttings trade. |
| 3 | Apprentice Cultivator | 900 | Nutrients and superior tonics at the Apothecary; the Blacksmith's tool rack (net, tweezers, sticky traps, overhaul); the Graftworks (implants). |
| 4 | Journeyman Grower | 1,950 | The grafting bench; the third and fourth bays; the Cellar — black market, Fence, Cellar and Decoy bays. |
| 5 | Graftsmith | 3,900 | The steam pressure budget and boiler valves; the workshop bench (crafting). |
| 6 | Hothouse Artisan | 7,200 | The County Show; the Patron's Agent and commissions. |
| 7 | Master Cultivator | 12,600 | Propagation (own seed); Fungal Bed, Ember Frame, Ward Bed. |
| 8 | Wardian Adept | 21,000 | The Wardian case; Bog Tank, Arboreal Cage. |
| 9 | Curator | 34,000 | The annexe (bays 5–8) and the apprentice. |
| 10 | Greenwright | 54,000 | Legendary hybridisation (+1 rarity on grafts); the auction house. |

**Where the table came from and where it was reconciled with the milestone brief.** The user's ladder puts the lens at Rank 3, the boiler and second bed at Rank 4 and the show at Rank 6. The milestone brief requires M1 (before any ranking) to include the diagnosis instruments and the full investigate loop, start with two Glass Bays, and M2 requires a fortnightly show. Reconciled as follows: instruments and the opening two Glass Bays are Rank 1 (M1 DoD wins); the *steam pressure budget*, valves and the workshop bench arrive at Rank 5 as the ladder says; "a second bed" becomes bays 3–4 at Rank 4; "the show" at Rank 6 becomes the County circuit, while the village fête runs from Rank 1; the diagnosis *lens* is present from start, and Rank 3's "naming the problem" is expressed through the Ocular Lens implant at the Graftworks and superior tonics/nutrients; coal is sold by the Blacksmith from Rank 1 (not gated behind Rank 3) so a grower can never soft-lock without heat in a frost. Rank 4 carries the black market as the core design requires (the ladder's own Rank 4 is Journeyman Grower). These are deliberate, documented deviations, not code drift.

**Sources of Insight (all values in `insight.*`):**

| Channel | Event | Base | Multiplier / notes | Decay key |
| --- | --- | --- | --- | --- |
| Cultivation | Correct diagnosis (first matching treatment of an episode) | 15 common, 60 obscure | ×2 if severity < `earlySeverityMax` 25 when treated; ×`learnedFactor` 0.1 once species is Learned | `dx:<species>:<cause>` |
| Cultivation | Treatment carried through (severity returns to 0) | 20 | × learned factor; increments `learned[species]` | `rx:<species>` |
| Cultivation | Rescue (vigour was below 20, reaches 45 alive) | 80 + 20 per day at risk | — | `rescue:<species>` |
| Cultivation | First bloom of a species | 150 | once per species, never decays | `bloom:<species>` (once) |
| Cultivation | New species planted | 200 | once per species (starting orchid pre-marked) | `species:<id>` (once) |
| Market | Sale at stall / Wardian / auction | `20 × (price ÷ guide)²` | ×1.25 for auction; decays per species; a glut lowers price and therefore XP automatically | `sale:<species>` |
| Workshop | First dealings / each new keeper tier | 100 | once per keeper per tier reached: Cool, Known, Trusted, Confidant | `merchant:<keeper>:t<index>` (once) |
| Workshop | New bed type built for the first time | 60 | once per type | `structure:<type>` (once) |
| Workshop | New Codex pest species caught alive | 25 | once per pest | `codex:<pest>` (once) |
| Workshop | New recipe made for the first time | 60 | once per recipe | `recipe:<id>` (once) |
| Workshop | First graft | 60 | once | `graft:first` (once) |
| Workshop | First Wardian shipment | 80 | once | `shipment:first` (once) |
| Workshop | First patron commission delivered | 80 | once | `commission:first` (once) |

**Decay rule:** for repeatable keys, factor = `max(minimumFactor 0.1, repeatedAwardFactor 0.5 ^ previousPaidCount)`; xp = round(base × multipliers × factor). So second payment is half, third quarter, and never below 10%. Once-only keys are tracked in `state.flags.once` and pay nothing further.

**Learned rule:** `learned[species]` counts treatment successes; at `learnedAfter` 3 or more, diagnosis and treatment awards for that species are ×`learnedFactor` 0.1. (Rescue, bloom, sale and breed breadth remain worthwhile.) This is the "move on to new species" pressure.

**Nothing routine pays:** watering a healthy plant, buying, rebuilding a known bed type and instruments pay 0. No action grants XP by itself.

**Anti-stall:** every rank above 1 has at least three independent routes and at least one that does not depend on the previous rank's unlock:
- Rank 2 (300): first bloom 150 + first diagnosis 15–60 + treatment 20 + Codex 25 each + first-keeper 100 + any market sale.
- Rank 3 (900): new species 200 each, market sales, further Codex entries, first structure 60, treatments, rescues, first commissions only later.
- Rank 4 (1,950): Codex/crafting not yet open, but market sales (including Wardian later), new species, rescues, first bloom of every species, market glut-free species rotation, grafts not yet needed.
- Rank 5 (3,900): market sales with cultivar? (grafting already open at 4), new recipes 60 after 5, new structures, Codex, patron not yet; grafting itself pays 60 and creates higher-quality sales.
- Rank 6+ (7,200+): patron commissions 80, new recipes/structures/codex, Wardian later, scaling market XP from higher-quality cultivars, plus the earlier routes. No single gate (Reknown, a shop, a species) is required to progress; Reknown is never needed to earn Insight.

**Tuning:** `ranks[*].at`, `unlocks.*`, `insight.*`.

---

## 13. Save format

```
schema: 1                       save.schema; mismatches are ignored
rngState                        mulberry32 state (continue the same random stream)
day, weather, weatherPlan[]     clock & forecast
actionsUsed
sopor { active, lost, sourceBed, wakeItem, wakeUses } | null   (today's Sopor Lily haze)
snapBite { days, lost } | null                                 (today's bandaged hand)
apprenticeRestDays                                             nights of routine care still missed
coins, reknown, heat, favour, heatTier, pendingShakedown, showBanUntilDay
boiler {pressure, coal, valve}
beds[] { id, type, plant | null }
plant { id, species, traits{}, moisture, humidity, warmth, severity, cause, lastCause, mimicCause,
        vigour, growth, bloomed, dead, deathDay, riskDays, diagnosedEpisode, episodeActive,
        pests[], implants[], modified, lure, wardDays, cultivar, extraTags, plantedDay,
        selfSown? (Gravid Pod child count: parent only; children carry selfSown: true) }
nextPlantId
insight { total, byChannel{cultivation,market,workshop}, log[] }
awards{}, learned{}, flags{once{}, merchantTiers{keeper: highest tier index paid}, structures{}, recipes{}}
seeds[], cuttings[]             [{species, traits, cultivar?, extraTags?}]
inventory { items{} }, parts{}, tools{net, tweezers, master_lens}
codex { pests{ id: {seen, live} } }
shop { rel{}, stock{}, restockDay }
show { nextDay, index, themeIndex, lastResult, rivalWins{} }
patron { commission, index, offeredDay, deadlineDay } | null
glut{}, journal[], stats{..., bestPlacement}, pendingRankUp
share { seed, code, displayName, weekly|null, challengeFrom|null, cards[], board[] }
room { tables[bool × 8], desks{ bayIndex: [bool × 6] } }   (cosmetic: which old-table and desk junk has been tidied)
```

`state.js#migrate` fills missing fields defensively and returns null on schema mismatch or malformed data. Two windows open on the same save would overwrite each other (last write wins); there is no cross-tab locking. `room` is optional decoration state introduced with the old-table/desk housekeeping pass: missing entries mean “still cluttered”, and it never alters rules, timings, economy or the RNG stream.

---

## 14. Testing and verification

- **55 Node tests**: 32 rule tests in `tests/rules.test.mjs`, 11 async-multiplayer tests in `tests/share.test.mjs`, 5 later-mechanics tests in `tests/mechanics.test.mjs`, 4 tool-desk tests in `tests/tools.test.mjs` and 3 room-navigation tests in `tests/room.test.mjs`; run `npm test`. See README for the lists.
- **Full-screen glasshouse and walk-to-tables browser pass (local static server, via the agent browser):** the Glasshouse loaded directly into the fixed full-window `.gh-stage` with the canvas at 1280×720, `body.room-full`, a single-row 57px HUD (brand, Day 1 · Fair, resources, Arcade/Show/Post/Bench/Ladder, Care panel, Dashboard), the eight-button *Old worktables* tray (orange/teal dots) and three bay chips on one row, with no page errors. Hovering the visible top of old worktable VII showed “Junk-strewn · click to go to it / Old worktable VII” and a hover ring; clicking it glided the camera to `(0.55, 5.06, −0.5)` looking at the table, lit a brass focus ring and opened the focus card (“Old worktable VII · Back row”, sack-of-bone-meal blurb, ‹ Prev / Next › / Tidy table / ⌂ Overview). Tidy table set `state.room.tables[6] = true`, hid the clutter, changed the card to “Swept clean · Tidied”, showed the toast “Old worktable VII cleared of junk.”, and left the camera and exact same canvas/renderer instance in place. The tray’s cleaned dot changed, and a reload kept the tidied table and tray state. A depth scan at the overview showed `pickTable` returning the foreground plant for pixels over the two pots and `table:2..7` for visible old tables, so foreground plants win while visible old-table surfaces open the table. In a later focused old-table state, hovering the junk vignette showed “Click to tidy it away / Loose junk on old worktable I” and clicking it cleared the table and updated the card in place without moving the camera. Prev/Next and Left/Right arrow stepping cycled old tables (I → II → I); Esc returned to overview. Bay chips and visible plants walked the camera to their workbenches (bay focus `(-2.53, 3.77, 4.88)`), showing name, stage, growth/condition, ‹ Prev / Next ›, Inspect in 3D, Water, Mist and Overview; clicking Water used one intervention (moisture 20→50, `actionsUsed` 1) with focus/camera preserved; clicking the plant again opened the Three.js close-up (“Day 1 · Fair · 6 of 6 interventions left”), and Back returned to the same bay focus and camera. The empty second bay card offered Care panel; stepping to Bay II and planting a Glass Orchid from the drawer changed both the card and Specimen panel without moving the camera, and the drawer retained its scroll position after using the Hygrometer. With the drawer open the dock shrank to 828px and ended at x=844, clear of the drawer at x=874; at 1280 the drawer was 392px wide with sticky header. Dashboard switched to the classic two-column layout (same canvas, camera back at overview, Full screen button present), clicking a visible old table there jumped to full-screen table VIII focus, and Full screen returned to the overview. Switching to Arcade detached the canvas (normal topbar/nav/body class restored) and returning to the Glasshouse reinserted the same canvas and renderer at overview with no errors. 55 Node tests passed.
- **Aged tables, ivy, daily strength and tool-animation browser pass (local static server, via the agent browser):** a fresh game confirmed the daily-strength card renders six brass pips and a “6 / 6” count, config `day.interventionsPerDay` is 6, and the close-up header reads “6 of 6 interventions left”. The Three.js room built eight background tables (`bgTables.length === 8`), eight active workbenches in the eight-bay state, twelve projected cleanup spots in the two-bay state (eight spare tables plus two corners on each of two benches) and 205 instanced ivy leaves, of which 51 showed on Day 1 and 205 with eight grown beds on Day 64. A synthetic click on spare-table junk cleared table 0 (`state.room.tables[0] = true`, its clutter mesh hidden, spot removed, seven spare-table spots left); clicks on a bench corner then set `state.room.desks[0]` to six `true` flags, hid that bench’s clutter and did not open a close-up. In the close-up, six junk hotspots were present; clicking “Dried leaves” set `state.room.desks[0][0] = true`, removed the leaf mesh, flashed “Dried leaves tidied away.” and recorded no page errors. Picking up the watering can lifted it into the hand and clicking the pot used one intervention (moisture 48→78, actions used 1) with `heldAnim.kind === 'water'` running for 1150ms while the can tilted and the water stream played to the soil. Tool wrappers exposed their articulated parts (watering can rose, mister bulb, two shears arms). Picking up the net and clicking a Glass Midge target set `closeup.busy`, played the `net` sweep, then after 340ms cleared `busy`, returned the net and opened the existing capture bar over the close-up. Tidying a desk piece persisted across a full page reload (`state.room.tables` and `state.room.desks[0]` intact, bench clutter still shown for the remaining pieces, ivy at 205 leaves on Day 22). The three- and four-bay layouts rebuilt with three and four active benches, widths 2.02 / 1.82 capped below their 2.20 / 1.98 spacings, and no page errors were recorded. Layout widths for the three- and four-bay cases are capped by `_tableDims` so adjacent old benches never intersect. The 52 Node tests pass, including the new daily-strength/room-state migration test. Previews refreshed: `docs/room-3d.png`, `docs/closeup-tools.png`.
- **Tool desk and floating hand browser pass (local static server, via the agent browser):** opened the Three.js close-up and saw the walnut desk with watering can, mister, brass shears and pest net (net dim with "no pests"), plus the seed pouch once propagation was unlocked, seven cabinet bottles and a sticky-trap card when stocked, and only the husk trowel on a dead plant. Moving onto the desk showed the SVG gloved hand following the pointer and a "On the desk — click to pick up" tooltip. Clicking the watering can lifted the 3D can off the desk into the hand, showed the "In hand — Watering can" chip and highlighted its row; hovering the leaves showed "The leaves · Watering can / Water to the root" and clicking them used one intervention and raised soil moisture 62→78. Clicking the mister, then the pot, used the second intervention and raised humidity to 56; the held mister then showed the spent-day reason and the desk tools dimmed. Collecting seed with the pouch raised seeds 2→3 and kept the pouch in hand; clicking empty air returned it to the desk. The net picked up, then clicking the Glass Midge cluster opened the existing capture bar above the dimmed close-up and returned the net. No page errors were recorded. The final previews are `docs/closeup.png` and `docs/closeup-tools.png`.
- **Later-mechanics browser pass (local static server, via the agent browser):** forced the Sopor Lily to bloom early and ended the day; the haze alert appeared with no salts, the pips dropped to one, the "Take Smelling Salts" button was disabled; adding one salt enabled it, clicking cleared the haze without spending an action, restored two pips and let Water and Mist both be used. On the Arcade's Fence tab, 10 Favour showed both rewards enabled; "A quiet word" took Favour 10→4 and Heat 20→5 with the buttons correctly disabling at 4; setting Favour to 5 and taking "A black packet" gave a Nightshade Bloom seed and Favour 0 with Heat unchanged. On the Seedsman tab at 7 regard and Cool tier, the orchid seed showed 18 sovereigns; buying it promoted Old Pell to Known, paid 100 Workshop Insight, logged the promotion and displayed "17 sovereigns was 18" with the new tier's perks and next-tier progress. A bandaged hand plus a resting apprentice rendered both alerts and a one-pip day with the explanatory note. No page errors were recorded.
- **3D close-up browser pass (local static server, via the agent browser, plus the published site after deploy):** opened the fresh Glass Orchid close-up from the room canvas and from **View in 3D**; the opening overlay appeared with no page errors. At 46% growth the model showed a rosette with no flower spikes and three hotspots (Water/Mist/Take a cutting); at 72% (budding) buds appeared; at 100% two spikes of open pale blooms, Pest clusters and all seven cabinet bottles appeared; the dead state showed only the brown husk and a single Clear the husk hotspot. All twelve species were built in sequence through the bloomStyle builders with no errors (about 2,700–4,200 faces per scene). Hovering the leaves showed the "Mist the air" tooltip; a 70px drag changed yaw to 0.434 without spending an action; clicking Water used one intervention and showed "Watered to the root."; after the day was spent the hot-spot bars reported Water and the bottles disabled; resetting actions let Nutrient Feed raise vigour 84→92 and consume its bottle, Take a cutting raise cuttings 1→2, Collect seed raise seeds 2→3; clicking a Glass Midge cluster opened the existing capture dialog over the dimmed close-up (Step Back returned to the close-up); Clear the husk emptied Bay I and closed the overlay; Escape and Back both removed the overlay and restored scrolling; a click on the plant in the room canvas selected Bay 0 and opened its close-up. The full-bloom preview is saved as `docs/closeup.png`.
- **Three.js graphics pass (local static server, via the agent browser):** after reviewing the engine landscape on GitHub (see §2), Three.js r188 and its post-processing/environment addons were vendored and wired with an import map. The room confirmed it was running the Three WebGL renderer (`renderer.webgl` present, no Canvas 2D fallback) and rendered the iron-and-glass apse, tiled floor, two pots, boiler, lamps and weather sky without page errors. Four-bay Fair and eight-bay Storm states were then exercised: the four-bay scene showed Glass Orchid, Sopor Lily and Lantern Bloom in bloom with tile reflections and an empty bay; the eight-bay Storm scene showed mixed species on two rows with rain, dark fog, lightning lighting values and glowing embers/pods/bells. The close-up was opened from the View in 3D button with the Three renderer: full-bloom orchid, seven cabinet bottles, pests and seed pod appeared with PBR shading, contact shadow, bloom and hover ring. Synthetic pointer clicks on the projected Water and Mist hotspots used one intervention each and showed the right flash; hovering the leaves showed the tooltip; dragging 64px changed yaw to 0.397 and pitch to 0.144 without spending an action; Back closed the overlay cleanly. The original 47 Node tests still pass and no rules or config balance values were changed by the renderer swap. Screenshots: `docs/room-3d.png`, `docs/closeup.png`.
- **Async multiplayer browser pass (via the agent browser against the local static server):** "The Post" rendered; began the Weekly Tenancy (2026-W53, code `GLH1-1VLDJH6-0GOEX19-RV`) from the confirmation modal and saw state reset to Day 1 with the weekly metadata; typed a pen name and confirmed it persisted after reload; pasted a friend's result card and saw the board order Ada (640 Insight, Day 11) above the live player row; imported a correspondence Show Card (`Ada — Aurelbloom`), saw the duplicate and tampered-checksum refusals, then entered the open Village Fête and watched the card place first of six (128.9) while the player placed third; reloaded and continued. Invitation links were tested three ways: opening one over an existing save produced the invite modal (declining kept the old tenancy), accepting started the encoded Day 1 tenancy and cleared the hash, and opening one with no save began that tenancy immediately. Manual code entry refused a typo, opened the confirmation modal for a valid code, and closing it changed nothing. A pasted `#tenancy=` link on an already-open page was also picked up on `hashchange` (fresh load). No page errors were recorded.
- **Browser playthrough (verified during the build, via the agent browser against a local static server):** a fresh game loaded (`fair, fair, fog`), instruments read lens/hygrometer/dial text, two actions per day, capture timing bar produced a live Glass Midge (+25 Insight, phosphorescent dust, Codex page), the orchid reached bloom on Day 11, a Soot Moth and another midge arrived, and on Day 12 the Show view accepted the orchid (score 64.1, third place: 5 sovereigns, +2 Reknown). Higher-rank flows were exercised by raising Insight: building Glass/Ember Frame/Cellar/Bog/Arboreal beds via the modal, buying from every keeper, crafting five recipes, grafting Glass Orchid × Emberfern → “Solwrithe”, fitting Heart and Eye implants, selling an Emberdust Poppy to the Fence (+188 sovereigns, Heat 16, Favour 4, Reknown −2), the shakedown banner and paying 26 Reknown, a raid (confiscation, 250 fine, ban until Day 28), and a Patron commission delivery (+48 sovereigns, +8 Reknown, +80 Insight). No page errors were recorded in these runs.
- The shipped local save in any particular browser is irrelevant to other players; saves are per-origin.

---

## 15. Honest limitations and future work

- **The room is a Three.js 3D diorama with a fixed camera, not a walk-around first-person 3D world** (see §2 and §18). It is genuine real-time WebGL (PBR, shadows, bloom, fog, particles and a composed apse), and the close-up (§17) adds limited orbit drag, but there is no free movement through the glasshouse. If WebGL cannot start, the room and close-up fall back automatically to the older Canvas 2D renderers, which look noticeably simpler.
- **The 3D close-up covers the Specimen panel's plant actions only:** Water, Mist, cabinet items, Take a cutting, Collect seed, Catch one and Clear the husk. Actions offered in other views (selling a plant at the Stall or Fence, entering a Show, delivering a Patron commission, fitting implants on the Bench, grafting two plants) and the boiler-level Stoke remain in their existing views and are deliberately not duplicated in the close-up. Disabled actions are represented by dim objects and greyed legend rows rather than new controls. The close-up adds no gameplay state and no new mechanics; performance scales with the face count and is tuned for desktop and tablet-width canvases, with the layout collapsing to a single column below 900px. In the Three.js tool-desk mode every action is deliberately two-step (pick up a tool, then click a target) and the cursor is a floating gloved hand; the Canvas 2D fallback keeps direct one-click hotspots. There is no separate harvest/sale button in the close-up: "harvest" maps to the existing shears (Take a cutting), seed pouch (Collect seed) and, for the blooms themselves, the market/show views elsewhere. Touch input uses taps instead of hover; tooltips appear on pointer hover only, while the held-tool chip and legend always name the tool in hand.
- **The rank table is reconciled with M1–M2 rather than matching the pasted ladder literally** (§12): the brass lens and other instruments are present from Rank 1, the opening house has two Glass Bays, the *steam pressure budget* and bed valves arrive at Rank 5, and the Village Fête runs from Rank 1 while the County circuit and Patron's Agent open at Rank 6. The ladder's Rank 3 "name the problem" is expressed by the Ocular Lens implant plus the superior tonics and nutrients. These choices were not reverted in the mechanics pass because doing so would break the M1 diagnosis loop or the M2 show.
- **Species mechanics are implemented with abstractions:** the Sopor Lily's stun is an action-costing morning haze (never fewer than one intervention) cleared by Smelling Salts; a Snaresnap's "finger" is a one-day bandage and a bitten apprentice rests two nights rather than being eaten. Gravid Pods self-sow only into empty, non-Ward bays and are capped per parent and in total. "Cracks with humidity swings" remains a description of the Glass Orchid's narrow comfort bands and scorch weight, not a separate system.
- Gale pollen only drifts between the player's adjacent bays; rivals' gardens are not simulated.
- Favour now has two real sinks at the Fence (A quiet word cools Heat; A black packet yields an illegal seed). It is not a full parallel shop with its own stock or levelling, and Reknown can still be spent only on shakedown bribes; there are no vanity purchases beyond trinkets.
- Keeper tiers now have mechanical meaning: each new tier pays 100 Insight once, gives a 5/10/15% discount, and adds 1/1/2 stock per item at restock. There are still no tier-exclusive stock items, no relationship decay, and no dialogue beyond the existing lines. The "new merchant tier" award is `merchant:<keeper>:t<index>` and fires when the regard threshold is actually crossed, not merely on first purchase repeatedly.
- The online copy is static GitHub Pages; there is no cloud save, no central leaderboard and no realtime play. Async multiplayer is implemented locally through pasteable tenancy codes, result cards and Show Cards ("The Post", §16); there is no server, so comparisons rely on exchanging cards and claims are trust-based rather than cryptographically signed. Co-op, Rival Cards and a global board remain design options in `MULTIPLAYER_OPTIONS.md`.

---

## 16. The Post — async multiplayer

Desktop/mobile tab added to the main navigation. Everything is client-side and pure-codec driven (`src/share.js`); `config.json → share` holds `weeklySalt`, `maxCards` (8), `maxBoard` (32) and `maxCodeLength` (5000).

### Tenancy code

`GLH1-<fp7>-<seed7>-<check2>` in base36 uppercase. `fp` is the first 7 base36 digits of a 32-bit FNV-1a hash of the canonical (key-sorted) `config.json`; `seed` is the unsigned 32-bit starting seed; `check` is the low 2 base36 digits of FNV-1a(`tenancy:fp:seed`). Parsing is case-insensitive, ignores surrounding whitespace, and finds the code inside a full invitation link. A wrong checksum says "typo"; a valid code with a different rules fingerprint is refused as grown under different rules. On migration `state.share.code` is recomputed from `state.share.seed` and the current config, so a save keeps its seed across a config update. New games call `newGame(config, { seed, weekly, challengeFrom })`; the seed is recorded before any random draw, and `rngState` still drives all randomness deterministically.

Invitation links are `<origin><path>#tenancy=<code>`. Opening one with no save starts the tenancy at once. With an existing save the boot (or `hashchange`) opens a confirmation modal; declining clears the hash and changes nothing; accepting calls `app.newGame({ seed, weekly, challengeFrom })`, which replaces the save and clears the hash. Manual entry on The Post does the same after a modal confirmation.

### Weekly Tenancy

`weeklyInfo(config, date)` computes the ISO-8601 week in UTC (Monday–Sunday) and `seed = fnv1a(weeklySalt + ":" + weekId)`. Example: 1 January 2027 falls in 2026-W53 (Mon 28 Dec 2026 – Sun 3 Jan 2027); the next Monday is 2027-W01. The Post always shows the current week; starting it uses the same tenancy path as any code, tagged `share.weekly = {id, monday, sunday}`. The code resets by clock; no file is regenerated and there is no hand-curated bulletin.

### Result card and comparison board

Payload `{v:1,k:"r",c:code,w:who,d:day,i:insight,r:reknown,s:showsEntered,b:bestPlacement}` → JSON → base64url → `GLH1R.` + body + `.` + 7-char FNV-1a checksum of `prefix:body`. Decoding ignores whitespace, checks the checksum, parses the embedded tenancy code against the current rules, and clamps numbers. Board entries sort by Insight descending, then Day ascending (reached it sooner), then Reknown descending. Rows show the locally computed rank name. The player's row is generated live; imported rows are stored in `share.board`, upserted by case-insensitive pen name, capped at `maxBoard`. A card from another tenancy or signed with the player's own pen name is refused. `bestPlacement` is the best (lowest) placement across non-scandal shows, updated in `enterShow`.

Pen names: every new grower is given a random friendly pen name once on first render (`Brass Foxglove 42` style) so players on one tenancy do not all sign identically; it is stored in `share.displayName`, carried over when a new tenancy begins, and editable on The Post. If cleared, cards fall back to `Grower <seed tail>`. Nothing personal is required.

### Show Cards

Payload `{v:1,k:"c",f:fingerprint,sp,n,cv,t:{…species traits},r,l,x:[extra tags],from,note}`; the envelope is `GLH1C.` + base64url JSON + `.` + 7-char checksum. Built only from a living plant at the `bloom` stage (`growth ≥ 100`). On both build and decode: species must exist; numeric traits are clamped 0–100 and strings 20 chars; rarity is clamped 1–5; extra tags are lowercased, restricted to `[a-z0-9_-]{1,16}`, deduplicated, max 8; `from` ≤ 24 chars, `note` ≤ 80. The card deliberately omits the sender's score, vigour, coins or inventory. `scoreShowCard(config, card, theme)` constructs a perfect-condition plant from the claimed traits and the current theme and calls the ordinary `scorePlant`; condition is therefore always full (100 vigour, 0 severity) and rank is buyer's rules. In `enterShow`, each rack card is appended to the standings as `{id: "card:<checksum>", name: "<from> — <plant>", species, score, correspondence: true}`; built-in rival generation, rival-win arcs, scandal and entry fees are untouched, and `lastResult.cardsEntered` records how many cards competed. A card can change placement and purse by beating the player, as any rival can. Rack capped at `maxCards` (8), de-duplicated by checksum; rack and board belong to the current tenancy and are cleared when a new tenancy begins. Show view lists rack cards with their current-theme scores and links to The Post.

### Tuning summary

| What | Where | Shipped value |
| --- | --- | --- |
| Weekly seed salt | `share.weeklySalt` | `glasshouse-weekly-v1` |
| Max rack cards | `share.maxCards` | 8 |
| Max board cards | `share.maxBoard` | 32 |
| Max pasted card length | `share.maxCodeLength` | 5000 |
| Pen-name adjectives/nouns | `src/share.js` `PEN_ADJECTIVES`, `PEN_NOUNS` | 14 each |

The UI always offers The Post; there is no remote feature to gate.

---

## 17. The 3D plant close-up

**Goal and constraint.** A single-plant close-up in 3D that does exactly what the existing Specimen panel already does, with no new mechanics and no new state that affects rules. The close-up is a presentation layer over the same procedural species models in `src/closeup3d.js`, with the overlay in `src/ui.js`. It reads `state` and `config` only. Every action hotspot calls the same exported function in `src/rules.js` with the same arguments as the corresponding panel button.

**Rendering choice (updated after review).** The first version projected faces manually on Canvas 2D. It was replaced by **Three.js r188 WebGL** in `src/closeup-three.js`, vendored under `vendor/three/` so there is no build step, CDN or runtime network call. The close-up now uses `MeshStandardMaterial` PBR shading from vertex-coloured merged meshes, a generated `RoomEnvironment` reflection map, warm directional key light with 2048px soft shadows, cool fill and amber rim lights, ACES filmic tone mapping and an `EffectComposer` pipeline with `UnrealBloomPass` and `OutputPass`. Emissive faces become additive meshes and scene glows become additive sprites. The old Canvas 2D renderer (`CloseupRenderer`) is kept as an automatic fallback when WebGL cannot start (the canvas is replaced with a fresh one and rendering continues). Both renderers expose the same `ensure / hotspots / projectedHotspots / pick / triggerFx / startClosing / draw` interface. Drag, zoom, hotspot placement and particles are described below and apply to the Three renderer; the fallback follows the same rules.


**Tool desk and floating hand (latest pass).** The Three.js close-up is now tool-first. A world-fixed walnut workbench (procedural wood-plank texture, dark green leather blotter with a thin brass edge) carries the tools. Core tools are always laid out: copper watering can, green-glass mister, brass shears, a pest net, and a husk trowel when the plant is dead. A seed pouch appears once propagation is unlocked; cabinet items (usable tonic/serum/poultice/lure bottles and a tarred sticky-trap card) appear as their stock exists. Tools that are temporarily unusable stay on the desk dimmed with the rule reason (shears before `cuttingGrowthMin`, seed pouch before full bloom, net with no pests, sticky trap with no pests, everything unavailable when the day is spent). `src/tool-logic.js` is the pure, Node-tested availability and target-mapping logic; `src/closeup-tools.js` builds the Three.js models and desk. No new mechanics were added: a tool is only another way to invoke the existing Specimen-panel calls.

**Floating hand.** In tool-desk mode the native mouse cursor is hidden over the stage and an SVG gloved hand (open pose, holding pose, pressing and grabbing states, brass cuff, soft shadow) follows the pointer exactly via `translate3d`. When a tool is picked up, its desk model disappears and a camera-space copy floats in the hand at the pointer, lit by a small warm hand-light; `triggerHeld(kind)` animates pours, sprays, snips, seed tips, net sweeps and trowel scrapes. A top-centre "In hand" chip names the tool and action; the right-hand list highlights it as "In hand"; clicking empty air returns it. The hand and held tool are visual only; pointer events still go to the canvas.

**Aged desk, cleanable clutter and tool-use animation (latest pass).** The workbench texture (`deskTexture` in `src/closeup-tools.js`) was darkened and weathered with cup rings, water and ink stains, scorch patches, fine light and dark scratches, and a mix of aged plank tones; the blotter and tool placement are unchanged. Six small procedural clutter pieces lie along the front of the desk (`DESK_JUNK`: dried leaves, a ball of twine, broken clay shards, spilled soil with pebbles, a crumpled seed packet, and a bent rusty nail with two dead leaves). Each is a clickable `junk:<index>` hotspot in `_buildHotspots` and `projectedHotspots`, available with or without a tool in hand; clicking one sets `state.room.desks[bedIndex][index] = true`, clears its 3D mesh, plays a small dust burst and reports “<item> tidied away.” Tidying costs no intervention and is persisted with the save, so it is remembered across reloads. The panel instruction mentions the clutter while any remains. Held-tool animation now runs longer and per tool with articulated parts that `createToolModel` marks via `userData.role`: the watering can makes a full pour tilt while its rose (`rose`) nods and the water stream arcs to the pot over 1.5s; the mister squeezes its bulb (`bulb`) in three pulses while lifting and recoiling as mist drifts (1.9s); the brass shears rock forward and hammer open and shut three times on each arm (`arm`, `sgn`); the seed pouch tilts and hops to scatter seeds; the pest net sweeps wide; bottles tip; the trowel scrapes side to side. The pest-net sweep plays for about 340ms before the net returns to the desk and the existing capture bar opens. The pure tool logic and rules are unchanged.

**Models.** The pot is a lathe: saucer, terracotta body with weathered patches, a brass band with rivets, rolled rim and a soil mound. Soil colour darkens with `plant.moisture` (pale and dry to dark and damp), with scattered pebbles and occasional moss when wet. Twelve species are built procedurally by `species[*].bloomStyle` and palette, with species-specific geometry:

| bloomStyle | Species | Model |
| --- | --- | --- |
| `orchid` | Glass Orchid | Rosette of broad arching leaves; one or two flower spikes with pale five-petalled blooms and a lower lip. |
| `fractured` | Broken Orchid | The orchid builder with splintered leaf halves, asymmetric four-petal blooms and floating glassy shards with blue glows. |
| `fern` | Emberfern | Arching fronds with paired pinnae and glowing ember tips. |
| `lantern` | Lantern Bloom | Leafy stems with arched pedicels and hanging lantern flowers. They are bright and haloed only when an adjacent living plant has the `glow` tag (the same neighbour check as `hasGlowNeighbour`); otherwise dim. |
| `mushroom` | Rustcap | Cluster of stems and lathed caps with spots and a visible gill underside. |
| `vine` | Mimic Vine | Twining stems around a small brass trellis, heart-like leaves and small five-petalled blooms. |
| `lily` | Sopor Lily | Tall stems, lance leaves and recurved trumpet blooms with protruding stamens, plus a soft halo. |
| `trap` | Snaresnap | Rosette of broad leaves ending in hinged two-lobed traps with teeth; traps open wider at bloom. |
| `poppy` | Whisperleaf, Emberdust Poppy | Several slender stems, basal leaves, nodding buds and cup-shaped five-petal flowers. Emberdust is coloured by its palette and adds floating ember glows; Whisperleaf stays pale lavender-grey. |
| `pods` | Gravid Pod | Thick stem, broad leaves, side branches with ridged hanging pods; at bloom the pods split to show glowing seeds; curling tendrils at the crown. |
| `bell` | Nightshade Bloom | Leafy shrub with hanging bell flowers, dark centres and toxic berry glows at bloom. |

**State shown.** `size` scales with growth (0.62 at a cutting/seedling base to 1.10 at full bloom); leaf count grows with it. Buds appear at `growth >= 60` (budding) and open flowers only at `R.isBloom` (`growth >= 100`). `dead` switches to a dry brown husk and dark dry soil with only the clear hotspot. Health tints leaves and flowers from `vigour` and `severity` (toward dry brown/ochre); low vigour and high severity increase leaf/flower droop. Dry soil is pale; watered soil is dark and sometimes mossy. Pest clusters appear for each pest with `count > 0`, styled per pest (`soot_moth`, `brass_aphid`, `glass_midge`, `bell_wasp`, `cinder_beetle`). There is no hidden new state.

**Opening and closing.** Clicking a bed with a living or dead plant on the room canvas now selects that bay and calls `openCloseup` (the canvas `bedAt` hit test is wired in `_onClick`; before this change the canvas was not interactive). `View in 3D` on the Specimen panel calls the same function. The overlay is inserted in `#closeup-root` (not `#modal-root`, so re-renders during play do not destroy the canvas). The shell starts translated toward the click point and scaled to 0.34, then transitions (`transform 0.66s cubic-bezier(0.16,0.84,0.24,1)`) to full size while the renderer pulls the camera from distance 10.8 to its fitted distance (ease-out, 650ms). Back or Escape calls `closeCloseup`: the shell transitions back toward the click point over 0.4s, the camera pulls out over 390ms, and `_finishCloseup` removes the overlay after 440ms and commits. `prefers-reduced-motion` shortens transitions. The overlay is a labelled dialog; Back receives initial focus through normal button semantics and the canvas is focusable with an aria-label.

**Pointer model, orbit and zoom (updated).** Drag threshold is 4px. Horizontal drag now turns the turntable almost all the way round: `targetYaw` is clamped to ±π (`yawLimit`, 0.0078 rad per px, about 805px for a full turn); vertical drag changes `targetPitch` in −0.05..0.68 rad (0.0042 per px), default 0.18 rad. Only `this.root` (plant, pot, pests) rotates; the desk, tools and contact shadow stay world-fixed. Releasing a flick coasts the turntable briefly (`impulseOrbit` from the measured pointer velocity, decaying at `exp(-dt*4.4)`, reset by `resetView`). Zoom is a camera dolly: `targetZoom` 0.65..1.6 (default 1) divides the fitted distance (`finalDist = fitDist / zoom`, `fitDist = (5.45 + clamp01((topY - 1.3) * 0.45) * 1.55) * 1.36`), eased at 0.16 per frame; the close-up still opens from 14.2. Ways to drive it: the on-stage **+/−/⟲** pill (`closeup-viewctl`, readout as a percentage, + disabled at 160%, − at 65%), the **scroll wheel** over the stage (`_onCloseupWheel`, `zoomBy(exp(delta*0.72))`, prevented only on the canvas), **two-finger pinch** (second touch starts `_closeupPinch`, distance ratio calls `setZoom`, neither finger orbits until both lift), and the keyboard while the close-up is open: **+ / −** zoom, **0** resets view (orbit, pitch and zoom), **arrow keys** nudge orbit (±0.22 rad yaw, ±0.11 rad pitch). The Canvas 2D fallback has no zoom camera, so `_syncCloseupViewUi` hides the pill there. A click without drag picks a hotspot via nearest projected anchor distance normalized by projected radius, with a small priority bias. Empty-space click with a tool in hand returns it to the desk. **Watering-can pour corrected:** the held can now tilts clockwise so the spout and rose (the model's +x side) swing *down* toward the pot (`rz -= pour*1.3`, slight lift and inward lean, rose nod `-0.12`), instead of waving the spout upward.

**Tool-first hotspots (Three.js close-up).** `buildScene(..., { noProps: true })` supplies pot, plant and pests only; `_buildHotspots` replaces its hotspots with:

- **Tool hotspots** (frame `world`, priority 12), one per available tool anchored to its desk position. Hover reads "On the desk - click to pick up". Clicking an enabled tool sets `app.closeup.tool`, hides its desk model and shows the held copy; clicking a disabled tool shows its rule reason without changing anything.
- **Target hotspots** (frame `model`, so they turn with the plant): `target:pot` (priority 2), `target:plant` leaves (3), `target:bloom` or growing tips (4), one `target:pest:<id>` per pest cluster (8), or `target:husk` when dead (10). With no tool selected they are neutral, the ring is off and the tooltip says "Pick up a tool from the desk first".
- **With a tool selected**, every target is labelled and enabled by `toolActionFor(tool, target, state, config, bedIndex)` from `src/tool-logic.js`. A compatible pair shows its action label (for example "Water to the root") and enables the target; an incompatible pair turns the ring off and explains why in the tooltip (for example "The watering can will not help with a pest. Pick up the net.").

| Tool on desk | Where it appears | Works on | Calls the same rules function as the panel |
| --- | --- | --- | --- |
| Watering can | Always, left of the pot | Pot, plant or blooms | `R.applyAction(state, config, "water", bed)` |
| Mister | Always, left front | Pot, plant or blooms | `R.applyAction(state, config, "mist", bed)` |
| Brass shears | Always; dim until `growth >= cuttingGrowthMin` | Pot, plant or blooms | `R.takeCutting(state, config, bed)` |
| Seed pouch | Once propagation is unlocked; dim until full bloom | Pot, plant or blooms | `R.takeSeed(state, config, bed)` |
| Pest net | Always; dim with no pests | A pest cluster, or the plant (catches the largest cluster) | opens the existing capture bar with the same `app.capture` payload; net returns to the desk as the bar opens |
| Cabinet bottle or trap card | One per usable item in stock (tonics, serum, nutrient feed, poultice, show lure, sticky trap) | Pot, plant or blooms; sticky trap also on a pest cluster; other bottles refuse pests | `R.useItem(state, config, bed, itemId)` |
| Husk trowel | Only when the plant is dead | The dead husk only | `R.clearBed(state, config, bed)` |

Every successful normal action calls `performToolAction`, then shows the stage flash, plays the existing particle effect plus the held-tool animation, and commits. A tool stays in hand after a normal use until clicked away, switched for another desk tool, or removed by the state (the last bottle used, an empty pest list, a cleared husk). Failed calls show the rules message in the flash strip and change nothing. The Canvas 2D fallback close-up keeps the previous direct-click hotspots (water on the pot, etc.) because it has no desk or hand. The pure tool logic is covered by four tests in `tests/tools.test.mjs`.

**Info card.** The right-hand card still mirrors the existing Specimen panel without buttons: Bay and bed type, name, stage/dead chip, implanted chip, Latin or cultivar parentage, cultivar line, existing glance text, Growth and Condition meters, Rarity/Bloom form/Scent/Variegation/Hardiness chips, Show lure/Warded chips, implant chips, species mechanic (and illegal note) and pests with counts. In tool-desk mode its actions section is titled "Tools on the desk" or "In your hand - <name>", lists every available tool with its action, greys disabled tools with their rule reason and marks the held tool "In hand". The pest row says "Pick up the net, then click its cluster". A held-tool chip at the top of the stage and the hover ring/tooltip give immediate feedback. The header still shows Day, weather label and interventions left of capacity from `R.actionsLeft` / `R.dayCapacity`; no new numbers are displayed.

**Persistence and performance.** Close-up state (`app.closeup`: bed index, origin, closing flag, flash, `busy`, and `tool`) is transient UI state and is never saved. The only new saved values for the close-up are the cosmetic `state.room.desks[bedIndex][junkIndex]` booleans recording which desk clutter has been tidied; they only hide meshes and never touch rules, economy or timings. The renderer caches its built procedural scene by visual signature (which now includes those desk flags); when it changes, the old Three.js group, tool models and junk layer are disposed and rebuilt: one merged PBR plant mesh, one merged additive glow mesh, glow sprites, one desk group built once per close-up, one desk model and one camera-space held copy per available tool, and the uncleaned junk pieces. DPR is capped at 1.75 for the close-up. Scenes range from roughly 2,700 to 4,200 plant triangles plus low-poly tool and junk models; held hand-light, environment map and bloom make them read clearly at cursor size. Action feedback uses one pooled `THREE.Points` system in model space. The opening transition is CSS on the overlay shell plus a camera pull-in from 14.2 to the fitted distance.

**Files for it:** `src/closeup3d.js` (procedural pot/plant builders, hotspots, scene signature and Canvas 2D fallback renderer), `src/tool-logic.js` (pure tool availability, tool-to-target mapping and `performToolAction`), `src/closeup-tools.js` (aged Three.js desk, cleanable desk junk models, articulated tool models, hand props and re-exports), `src/three-fx.js`, `src/closeup-three.js` (Three.js tool-desk close-up, floating-hand 3D held preview, junk layer and per-tool animations), `src/ui.js` (overlay, SVG floating hand, pointer handling, junk clicks, tool chip, info card, click actions), `src/rules.js` / `src/state.js` (cosmetic `state.room` defaults and migration), `index.html` (`#closeup-root`, import map), `style.css` (overlay, hand poses, held chip, hover ring, daily strength meter, responsive rules), `docs/closeup.png` and `docs/closeup-tools.png`, `tests/tools.test.mjs`. The tool desk itself added no rules or balance values; the later daily-strength change is a balance change (`day.interventionsPerDay` 6) documented in §3/§12.

---

## 18. The Three.js room renderer

**What it is.** `src/three-render.js` (`ThreeRoomRenderer`) replaces the painted 2D room as the primary view. It exposes the same interface as the old `ConservatoryRenderer`: `constructor(canvas, config)`, `draw(state, selectedBed, tSeconds)` and `bedAt(clientX, clientY)`, plus a `canvas` property. `src/ui.js` prefers it whenever WebGL is available; if construction or drawing throws, the canvas is swapped for a fresh one and `render.js` draws the room as before (`_threeRoomUnavailable` prevents retrying). The rules engine is untouched: the renderer reads `state` and `config` only.

**Scene composition.** Camera at `(0, 3.62, 8.8)` looking at `(0, 1.95, -0.5)`, FOV 39. The floor is a large tiled plane with a procedural diamond-tile canvas texture (dark slate, grout lines, faint gold edge highlights) and a PBR material (roughness 0.52, metalness 0.12, low environment intensity so the tile pattern stays visible under key light, with the gas-lamp reflection still reading). Behind it is a panelled apse wall (plinth at `z = -3.62`, brass rail, alternating pilasters and recessed panels) and an iron-and-glass tracery of five concentric/semicircular tubes, seven vertical mullions, three transoms, side columns with brass caps, a gilded crown sphere and a cone finial. A small glass cloche with a brass knob and a long low brass instrument rail decorate the plinth. Pendant gas lamps hang from the top on rods: green-gold cone shades, brass collars, emissive bulbs, additive glow sprites and warm `PointLight`s. A riveted boiler stands at `(4.95, 0, -1.85)`: dark steel cylinder and dome, brass bands and rivets, brass firebox frame with glowing grate bars, additive ember halo + orange point light, an ivory dial with tick marks and a rotating needle, brass pipes and a whistle, all riding on a plinth.

**Lighting and post.** The scene uses the same generated `RoomEnvironment` PMREM texture as the close-up, ACES Filmic tone mapping, and an `EffectComposer` chain: `RenderPass` → `UnrealBloomPass(strength 0.36, radius 0.55, threshold 0.88)` → `OutputPass`. Main lights: warm shadow-casting directional key from front-left/top (2048² PCF soft shadow map, frustum ±7.2 × −4.2..7.2), cool fill from front-right, amber rim from behind, hemisphere sky/ground light, plus per-lamp point lights and the boiler fire point light. Lamp intensities and flame brightness flicker slightly; the boiler needle tracks `state.boiler.pressure` and the fire colour/intensity tracks pressure and coal. Storm weather adds deterministic lightning flashes via the key/hemisphere lights.

**Ornament, old worktables, junk and growing ivy (latest pass).** `buildRoomEnvironment` now adds Victorian ornament to the apse: six iron sunburst ribs, a six-pane translucent stained-glass fan (amber, teal and wine panes between lead arcs, physical glass with low emissive), brass cresting beads and spikes along the outer arch, two spring-point rosette bosses with teal glass jewels, six wrought-iron scrollwork spirals in the spandrels, and five small gilded arcade arches with knobs along the wall top. Behind the growing bays, `BG_TABLES` places **eight spare old worktables** in two rising rows (four at `z ≈ -1.5` with top heights 1.26–1.44, and four at `z ≈ -2.65` with top heights 2.02–2.18). Each is built by `createOldWorkTable` from a procedural four-plank wood texture (`oldWoodTexture`, four cached variants with grain, knots, cup rings, scratches, splitting and scorch), with legs, aprons, a drawer and a brass knob. On each spare table sits a different `createTableClutter` vignette: broken terracotta pots and soil, stacked books and a cup, old bottles, twine coils and a rusty blade, seed trays with dry stems, saucers and a tipped bowl, a burlap sack, or a lantern with hand tools. Clicking any of them clears that table’s junk (revealing the bare worn worktop) and sets `state.room.tables[i] = true`; it costs no intervention and persists.

Under the growing pots, `_ensureActiveTables` builds an aged workbench per bay at height `ACTIVE_TABLE_H` (0.6) with its width capped by `_tableDims` to 92% of the nearest same-row bay spacing, so the three- and four-bay layouts do not intersect; the pots (and bay layers) now sit on these tables. A pair of cleanable junk pieces (dried leaves and clay shards) sit at the front corners of every active bench. Tidying either side, in the room or in the close-up, sets the first six `state.room.desks[i]` flags; the bench clutter disappears once all its pieces are gone. In the room, `_computeClutterSpots` projects clickable centres for all dirty background tables and active-bench corners; `clutterAt(clientX, clientY)` hit-tests them before `bedAt`, and `_onClick` calls `_cleanRoomClutter` (which commits, saves and toasts) before selecting a bay or opening a close-up. Both flags live in the purely cosmetic `state.room = { tables: [bool × 8], desks: { [bay]: [bool × 6] } }`; `newGame` starts with eight uncleaned tables, `migrate` adds the field to old saves, and missing entries read as not yet cleaned. Normative rules, timings and economy are untouched.

**Living ivy.** `buildIvy` constructs five `CatmullRomCurve3` vines (three climbing the left and right apse ribs and meeting at the crown, two drooping down the sides and spandrels) with thin tube stems and 205 heart-shaped leaf placements in total. Placements are interleaved round-robin across the curves, then drawn by one `THREE.InstancedMesh` with per-instance position, rotation, scale, and one of seven ivy greens. `_updateIvy(state)` computes `progress = clamp01(0.24 + state.day * 0.03 + growthSum * 0.09)`, where `growthSum` is the sum of `growth/100` over living plants, and sets `mesh.count = floor(total * progress)`. A fresh tenancy therefore shows sparse leaves along every branch; by roughly day 25 with two grown plants the apse is fully clothed. The same deterministic leaf order is used every session, so growth is a steady unfurling. The ivy is scene decoration only; it does not affect rules or performance beyond one instanced draw call.

**Daily strength meter.** The Specimen panel card that was “Interventions” is now **Daily strength**: the same `R.dayCapacity` / `R.actionsLeft` values rendered as six wider, glowing brass pips plus a `left / max` count chip inside a `.strength-meter`; the pips respect the real capacity after Sopor Lily haze or a bandaged hand. The close-up header keeps using the same helpers. The default `day.interventionsPerDay` is **6**; `minInterventions` stays 1.

**Plants and bays.** Each bay's plant is built by `buildScene(state, config, i, { room: true })` from `closeup3d.js` — the same pot and species geometry that the close-up uses, including the 12 bloomStyles — then converted by the `faceSceneToGroup` helper into one merged PBR `MeshStandardMaterial` mesh (vertex colours, double-sided, flat faceted shading, casts/receives shadows) plus one additive glow mesh and glow sprites. In the room the plant is scaled 22% larger relative to its pot (`c.size *= 1.22`) so foliage reads from across the room; `opts.room` skips the care tray, tools, pests and hotspots, and an empty bay becomes a pot with soil. Bay layout by bed count:

| Beds | Positions (x, z; scale) |
| --- | --- |
| 1 | (-1.55, -0.1; 0.94) |
| 2 | (-2.35, -0.15; 0.88), (0.82, -0.15; 0.88) |
| 3 | (-3.05, -0.2; 0.78), (-0.85, -0.2; 0.78), (1.35, -0.2; 0.78) |
| 4 | (-3.35, -1.36, 0.62, 2.6 all z -0.25; 0.70) |
| 5–8 | back row of four at x -3.35, -1.38, 0.6, 2.58, z -0.7, scale 0.58; front row in front at z 1.08, scale 0.52, spread across the width |

Bays rebuild lazily: `roomBaySignature` hashes species, id, growth, vigour, severity, death, moisture, cultivar name/generation and glow-neighbour state plus layout; changed bays have their old Three group disposed (geometries, materials) and rebuilt. The selected bay gets a thin gilded ring, radial glow plane and gentle pulse in world space outside the rotating bay groups. `bedAt` projects each bay's bounding box corners through the camera into the legacy 1120×640 coordinate space and stores `bedRects`, so the existing room click and close-up opening code works unchanged. Front-row bays are pushed after back-row bays so they win overlapping hits.

**Weather and atmosphere.** `_applyWeather(weatherId, config)` caches a procedural 1024×512 sky texture per weather: vertical sky-top/sky-low gradient from `config.weather.types`, sun or moon with radial halo, layer-drawn soft clouds, a horizon veil for Fog/Smog, three ridges of distant hills with bare-tree silhouettes, and a frost-white ridge stroke under Frost. Current weather looks: Fair (warm balanced key, no fog), Heatwave (strong orange key, high exposure, warm fog), Frost (cool pale key, fog, snow), Storm (dim blue-grey key, dense dark fog, rain, lightning), Fog (soft flat warm fog, mist veil), Smog (brown dim fog, reduced lamp level), Gale (cool key, fast dust, light rain). `THREE.FogExp2` tints the 3D scene; background texture is un-fogged. Particle systems: 190 drifting gold dust motes (speed grows with weather `dust`), 650 additive rain streaks (fall + wind + wrap), 420 soft snowflakes (fall + sinusoidal drift + wrap). All are `THREE.Points` with `sizeAttenuation`, drawn from the glow texture so they bloom gently.

**Performance and limits.** Pixel ratio is capped at 1.6. Each bay contributes one PBR mesh (~2.7k–4.2k triangles) and a handful of glow sprites; with eight full beds the room is around 25k triangles plus the eight old worktables (background and active benches, each roughly a dozen low-poly meshes textured from one of four cached procedural wood canvases), one instanced ivy mesh (205 leaves, one draw call) and a few post-processing passes. Bays and active benches rebuild only when the bed count or bay visual signature changes, not per frame; static environment geometry, background tables and table clutter are built once. Background clutter visibility and ivy leaf count update per draw from state. The room is a composed diorama with a fixed camera, a shallow perspective and stylised low-poly models — it is not a free-roam environment and the models are intentionally faceted rather than sculpted. If WebGL is unavailable or fails, the automatic Canvas 2D fallback (`src/render.js`) is used; its look is the older painterly style, not this diorama, and the old-table/ivy layer is WebGL-only (the fallback simply keeps the two pots and painted room).

**Full-screen glasshouse and walk-to tables (latest pass).** The Glasshouse tab now renders `renderGlasshouseFull()` by default (`app.roomFull !== false`; transient, not saved). `document.body.room-full` hides the normal topbar/nav and removes the page padding/animation; `.gh-stage` is `position: fixed; inset: 0` with the room canvas filling the window. `renderRoomHud()` supplies the overlay HUD: brand, day/weather/forecast, resources (Sovereigns, Reknown, Insight, optional Favour/Heat), buttons for Arcade/Show/Post/Bench/Ladder, the Care panel toggle and the Dashboard exit. The bottom dock holds the *Old worktables* tray (eight numbered buttons with orange “cluttered” and teal “tidied” dots plus a legend at wide widths) and the bay chips in the overview, or a contextual focus card in a focused view. `Dashboard` sets `app.roomFull = false` and shows `renderGlasshouseClassic()` — the previous two-column layout, now with a `Full screen` button in the room frame. Classic keeps its old shortcut (clicking a plant opens the close-up at once) and clicking an old table jumps straight into the full-screen focused view. `app.roomDrawer` toggles a sticky-headed `.gh-drawer` over the right edge containing the same Specimen, Instruments, Daily strength and Journal cards plus panel-foot. On screens wider than 920px its 392px width shifts the bottom dock left (`data-drawer="open"` CSS) so the focus card’s buttons are never hidden under it; drawer scroll position is preserved across commits. The Care panel header names the selected bay; choosing a bay chip or stepping benches updates `selectedBed`.

**Walk-to-table camera.** `ThreeRoomRenderer` glides its camera rather than cutting. `setFocus(focus)` stores `{kind:'table'|'bay', index}`; `_camGoal(focus, aspect)` computes the overview, old-table or bay framing. Old-table framing looks steeply down onto the worktop (`look = (x*0.88, topY+0.02, z+0.02)`, offset `(±side, 3.0, 2.1)`) so foreground pots slide out of the lower frame and the table and its junk fill the view. Bay framing (`look = (x*0.92, 1.42, z-0.02)`, offset `(±side, 2.35, 5.05)`) shows the whole pot and plant with its bench. Tall or narrow aspect ratios multiply the offsets by `narrow = max(1, 1.55/aspect)` so the subject still fits on portrait displays. `_updateCamera(dt)` eases `camera.position` and `_camLook` with `k = 1 - exp(-dt*4.8)` (snapping on the first frame and under `prefers-reduced-motion`). A thin brass torus focus ring (`focusMark`) and a soft hover ring (`hoverMark`) outline the relevant worktop, and a warm `PointLight` (`focusLight`, about 2.2 intensity) lifts the framed table out of the gloom; both follow the table or bay target and fade on leaving. The overview camera (`(0, 3.62, 8.8)` looking at `(0, 1.95, -0.5)`) is unchanged.

**Depth-tested picking and hover.** For full-screen overview clicks and hovers the UI calls `pickTable(clientX, clientY)`: a `THREE.Raycaster` from the camera through the pointer intersects `bgTableLayer`, `activeTableLayer`, `bayLayer` and `clutterLayer`, skipping invisible ancestors. Each background table/clutter group, active table/clutter group and bay plant group carries `userData.roomHit = { kind:'table'|'bay', index }`, so the visible 3D surface in front wins — a foreground pot or plant takes precedence over a table behind it, while clicking any visible part of an old table (including its junk in the overview) walks over to it. Projected `tableAt` circles remain a fallback for the compact dashboard. Once standing at an old table, its junk becomes a click-to-tidy hotspot, and the focus card’s **Tidy table** button clears the whole table. Hovering the room canvas shows a fixed `.gh-hover` tip by the pointer with the action and name (“Old worktable VII / Junk-strewn · click to go to it”, “Glass Orchid / Click to go to this workbench”, “Loose junk on old worktable I / Click to tidy it away”, or “Click again to inspect it in 3D / Click to open its care panel” when already at that bench) and marks the table with the hover ring. In overview, clicking a workbench or plant selects it and walks there; clicking its plant again (or **Inspect in 3D**) opens the unchanged close-up. Clicking an empty bay’s plant, tray or **Care panel** button opens the drawer with its seed packets. Left/Right arrows step old tables or benches, Esc returns to overview then closes the drawer, and **Overview** returns to the whole room. Keyboard-initiated activations restore focus into the new card; mouse clicks do not force focus rings. `src/room-logic.js` holds pure helpers `OLD_TABLES` (eight entries with numeral, row and junk description), `stepIndex`, `oldTableTidied`, `tidyOldTable`, `tidyWorkbench` and `tidyDeskPiece`, tested by `tests/room.test.mjs`; all tidying remains cosmetic `state.room` flags.

**Canvas and renderer reuse.** `UI.render()` keeps the single `room-canvas` element and its `ThreeRoomRenderer` alive. Before replacing `#view` it remembers `this.renderer.canvas`, and after rendering the Glasshouse it swaps the new placeholder for the old canvas (`fresh.replaceWith(keepCanvas)`) and copies the latest aria-label. `_ensureRoomRenderer` therefore hits its early return: every UI commit (focus, tidy, Water, drawer toggle, close-up open/close) and every switch away from and back to the Glasshouse reuses the same WebGL context, scene, GPU buffers, camera and markers instead of constructing a new diorama. The canvas resizes to the full-window aspect via `_resize()` each frame. The Canvas 2D fallback still works: the HUD, cards, tray buttons and Tidy table operate without a camera glide, and room clicks fall back to `bedAt` direct plant clicks. `tests/room.test.mjs` adds three Node tests; the total is now 55.

**Engine provenance.** Three.js r188 (MIT) from `github.com/mrdoob/three.js`, vendored 1 January 2027 under `vendor/three/`: `three.module.js`, `three.core.js`, `LICENSE`, and the `postprocessing`, `shaders`, `environments` addons used by `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`, `ShaderPass`, `MaskPass`, `Pass` and `RoomEnvironment`. The GitHub repository page and API confirmed the current release r188, ~124k stars, MIT, and active pushes that day. No CDN is contacted at runtime; the import map in `index.html` resolves `three` and `three/addons/` locally.

**Files changed for the graphics upgrade:** `vendor/three/**` (new, vendored library), `index.html` (import map), `src/three-fx.js`, `src/three-render.js`, `src/closeup-three.js` (new), `src/closeup3d.js` (exports builders/signature and `opts.room` support), `src/ui.js` (choose Three renderers with Canvas 2D fallback), `style.css` (close-up hover ring), `docs/preview.png` / `docs/room-3d.png` / `docs/closeup.png`. No rules or save schema changed in that pass; the only balance change since is the daily-strength default (2 → 6 interventions, see §3).

**Previous-pass files (ornament, old tables, ivy, daily strength):** `src/three-render.js` (ornamental apse, `oldWoodTexture`, `createOldWorkTable`, `createTableClutter`, `buildIvy`, active benches, junk visibility and click spots, ivy growth), `src/closeup-tools.js` (aged desk texture, `DESK_JUNK`, `createDeskJunkModel`, articulated tool roles), `src/closeup-three.js` (junk layer, junk hotspots and projection, `triggerHeld` durations, articulated per-tool held animation, `triggerFx` tuning), `src/closeup3d.js` (desk flags in the visual signature), `src/ui.js` (room junk clicks via `clutterAt`, `_cleanRoomClutter`, close-up junk clicks, net sweep delay with `app.closeup.busy`, daily-strength meter, room caption), `src/rules.js` (`state.room` default; `config.json` `day.interventionsPerDay` 6), `src/state.js` (`migrate` fills `state.room`), `style.css` (strength meter), `tests/rules.test.mjs` (daily-strength and room-state test), `tests/mechanics.test.mjs` (hazard tests made independent of the 6-action default), `README.md`, `DESIGN.md`, `docs/room-3d.png`, `docs/closeup-tools.png`. The new saved fields are purely cosmetic.

**Full-screen pass files:** `src/room-logic.js` (new pure helpers: `OLD_TABLES`, `stepIndex`, `oldTableTidied`, `tidyOldTable`, `tidyWorkbench`, `tidyDeskPiece`), `src/three-render.js` (camera glide, `setFocus` / `setHover` / `_camGoal` / `_updateCamera`, focus and hover rings, focus light, depth-tested `pickTable`, `userData.roomHit` tags and table layers), `src/ui.js` (canvas reuse in `render()`, `renderGlasshouseFull` / classic split, HUD, tray, focus cards, Care drawer, room hover tip, raycast click handling, keyboard step/overview, focus restoration, `room-logic` integration), `style.css` (full-screen room HUD, dock, tray, focus card, drawer, hover tip, responsive breakpoints, drawer-aware dock shift, top-right toasts, classic Full screen button), `tests/room.test.mjs` (new), `package.json` (test script includes the new file), `README.md`, `DESIGN.md`, `docs/room-3d.png`, `docs/room-table.png`, `docs/preview.png`. No rules, balance values, saved schema or RNG changed in this pass: `app.roomFull`, `app.roomFocus`, `app.roomDrawer` and hover state are transient, and tidying still only sets cosmetic `state.room` flags.

---

## 19. The Arcade in 3D, the daily-strength monitor and the close-up camera

**Request.** Peter asked that the Arcade shops "all need to be interactive shops like the glass house" and for "a strength monitor to the top of my screen"; the immediately preceding request (close-up zoom and the watering can tipping the wrong way) was finished in the same pass.

**Strength monitor.** `UI.strengthMonitorHtml()` renders the existing `R.actionsLeft(state, config)` / `R.dayCapacity(state, config)` values as a `.res.strength` box: label **Strength**, six brass pips (lit for each intervention still in hand, amber and `.spent` at zero) and a `left / max` count chip, with a `role="status"` and aria-label. It is inserted into `renderTopbar()` (every classic page), `renderRoomHud()` (full-screen glasshouse HUD) and `renderShopHud()` (Arcade HUD). Because every action commits through `UI.render()`, the monitor updates after any intervention, including a tool use inside the 3D close-up (checked: 6/6 → 5/6 behind the overlay). In the ≤1360px media query the HUD pips shrink to 7×5px and the top bar is tightened so the extra box still fits one row at 1280px. No balance changed.

**Arcade state and flow.** `app.arcadeFull` (undefined = on) selects the new `renderArcadeFull()`; `body.shop-full` mirrors the `room-full` CSS (fixed `.shop-stage`, hidden topbar/nav, top-right toasts, positioned alerts). The plain `renderArcade()` page is kept as the fallback when WebGL fails (`_threeShopUnavailable`) and via the HUD's **Plain view** button (`toggle-arcade-full`); the plain page gains a **✦ Visit the shops in 3D** button. `renderArcade()`'s body was split into `_arcadeInner(tab)` so the same keeper heading, relationship meter, stock rows, trade rows and notes feed both the plain card and the slide-in **Ledger** drawer (`renderShopDrawer`, toggled by `shop-ledger`; Esc closes it; scroll position survives commits). `app.arcadeTab` is the chosen keeper (`_shopKeeper()` falls back to the stall if locked); **‹ / ›**, **Prev shop / Next shop** and the Left/Right arrow keys call `stepKeeper`, which walks only through `availableKeepers` and wraps. `app.shopDrawer`, `app.shopSel` and `_shopHover` are transient and never saved.

**One source of truth for what is clickable.** `src/shop-logic.js` (pure, no DOM/Three) exports `KEEPER_ORDER`, `SHOP_BLURB`, `keeperAvailable`, `availableKeepers`, `stepKeeper`, `itemDescription`, `stockModel`, `computeHotspots(state, config, keeperId)`, `shopSignature`, `slotLayout(n)`, `hotspotLabel` and `hotspotCta`. A hotspot is `{ id, kind, group, model, label, where, desc, price, priceText, left/stockText, enabled, reason, owned, act, say }`; `act` is the literal data-attribute payload of the matching ledger button (`{action:'buy', keeper, item}`, `{action:'sell-plant', bed, channel}`, `{action:'sell-part', part}`, `{action:'sell-cutting', index}`, `{action:'sell-curio', item}`, `{action:'spend-favour', reward}`, `{action:'deliver-commission', bed}`). `computeHotspots` builds them from existing rules values only: stock lines use `R.shopPrice`, `R.shopRankOk`, live stock, tool ownership and coins, with the same precedence of refusal reasons (rank → already owned → sold out → too dear) as the ledger; the stall lists every honest bloom in full flower priced by `R.marketValue(...,'stall')` (noting in its description when the Wardian case or auction would pay more, since those stay ledger-only choices) plus vanity curios; Mrs. Wicker's counter adds one jar per pest part in stock (`R.cuttingValue`/`apothecaryParts` total, whole lot); Old Pell adds one tray item per non-illegal cutting (`R.cuttingValue`); the Fence adds illegal blooms in flower (`marketValue(...,'fence')`), one token per `config.blackMarket.favourShop` reward gated by Favour, and the under-the-counter illegal seed packets; the Patron's Agent shows the commission as an **info** hotspot (`act:null`, `model:'card'`) and one deliverable pot per bloom satisfying `R.commissionMeets`. Locked keepers return `[]`. `shopSignature(hotspots)` (ids, labels, prices, enabled/reason/left/owner text) changes whenever anything visible or actionable changes, so the renderer rebuilds only on real change.

**The renderer.** `src/shops-three.js` exports `ThreeShopRenderer`: `constructor(canvas, config)`, `draw(state, keeperId, tSeconds)`, `pick(clientX, clientY)`, `ensure`, and public `hot` / `hitMeshes` / `hoverId` / `selectedId` / `pointerU,V`. One WebGLRenderer + EffectComposer (`RenderPass` → `UnrealBloomPass` → `OutputPass`), ACES tone mapping, PCF soft shadows, shared `RoomEnvironment` PMREM reflections, capped DPR 1.6. Camera `(0, 2.5, 6.75)` looking at `(0, 1.86, -0.2)`, FOV 38; a tiny pointer lean (≤0.06 world units) and a short dolly-in on arriving at a new keeper; deliberately almost fixed so goods never slip from under the cursor. Per-keeper `LOOKS` palette drives background colour, `FogExp2`, wall/floor/counter/trim colours and light colours/intensities, exposure and bloom. Each keeper has its own static world built once on first entry and disposed on switching: `addShell` (wall, wainscot, pilasters, floor, runner; `openSky` for the stall), `addCounter` (panelled solid counter or trestle table with runner), `addLamps` (pendant cones, emissive bulbs, glow sprites), `addSign` (brass-framed canvas-texture sign hanging at `z=-2.3`, in front of shelves), `buildKeeper` (low-poly figure per keeper: shawl and bun with glasses for Mrs. Wicker, cap and beard for Old Pell, leather apron for Mr. Tarr, copper coils and a glowing monocle for Madame Coil, top hat and cravat for Lady Vane's secretary, hooded silhouette with ember eyes behind the Fence's grille) and a themed backdrop: **stall** — procedural dusk bokeh backdrop, striped scalloped awning, bunting, flower crates, lantern glows; **apothecary** — three shelves of coloured glass bottles, copper alembic with swan-neck tube on a side cabinet, herb bundles flanking the sign, bubbles of green glow; **seedsman** — 8×4 drawer cabinet with brass knobs and paper labels, brass balance scales with pans, crate of paper packets; **blacksmith** — brick forge wall with glowing ember lumps, hood and chimney, flickering orange point light, tool rack with hammers and tongs, anvil on a stump, horseshoes; **graftworks** — bubbling glass nutrient tank with animated bubbles, brass pipework with flanges, slowly turning gear, shelf of domed prosthetics, teal glow; **patron** — procedural damask wallpaper, oval gold-framed mirror with drapes, three-branch candelabra with warm flames, urn with fern, wall sconces; **fence** — procedural dark brick, iron grille with recess and hooded figure, hanging lantern with amber light, crates and barrel, low additive fog. ~150 dust motes drift in the lamplight. Sign, tags, wallpaper, brick, awning, bokeh and board text are canvas textures.

**Goods, price tags and picking.** On each change, `_buildItems` lays out `computeHotspots` with `slotLayout(n)` — one row up to seven at `y=1.09, z=0.30–0.34`; beyond that six in front and the rest on a raised back shelf (`y=1.86, z=-0.70`, added as `this.riser`). Each hotspot gets (a) a procedural goods model from `_buildModel`: glass bottles / tonic / spirit / smelling-salts tin / glowing serum / feed sack, lamp with lit globe, sticky-trap card on an easel, coal scuttle full of lumps, net with brass hoop and gauze or brass tweezers on a stand, brass valve handwheel on a pedestal, gold implant orbs with lens/eye/stem/leaf/heart variants, silver curio under a glow, specimen jar of pest parts (coloured, some glowing), cutting in a glass, ribboned scroll, or the commission card in a frame; seed packets carry the species' palette colours and illegal seeds or the black-packet Favour are charcoal envelopes with a red wax seal; blooms reuse `buildScene(state, cfg, bed, {room:true})` + `faceSceneToGroup` scaled to fit; (b) a tent-card price tag (canvas texture 384×136: name up to two lines, price or Favour cost and `×n` suffix, dimmed when unavailable) placed in front or on the riser edge; (c) an invisible `BoxGeometry` hit volume tagged `userData.hotId`. `pick()` raycasts only those hit meshes from the live camera; the closest depth wins (front row naturally occludes the back). Hovering sets `hoverId`, lifts and scales the goods slightly, pulses a brass ring beneath (wine red when unavailable) and shows the focus card; clicking `_shopActivate(hs)` either selects an info hotspot or calls `_act({dataset: hs.act}, …)` — the same switch case as the ledger button — then flashes `hs.say` if a quick state fingerprint changed, and keeps the goods selected with freshly computed rule state. The focus card (`_shopFocusCard`) has the item's eyebrow, name, chip, description with price/stock, a real action button carrying the same `data-action` and `data-*` payload (disabled with the rule reason when not possible), and a Ledger button; this is also the keyboard-accessible path.

**UI wiring.** `UI._onShopPointerMove` sets `pointerU/V` and the hover, `_onShopCanvasClick` is called from `_onClick` for `#shop-canvas`, `_act()` was factored out of `_onClick` so 3D clicks and DOM buttons share every case; `arcade-tab` honours `data-locked`, `shop-step`, `shop-ledger` and `toggle-arcade-full` are new cases; `render()` keeps the shop canvas alive across commits exactly as it does the room canvas (`keepShopCanvas`), `_ensureShopRenderer` reuses the renderer and disposes an old context only when the canvas truly changed; the RAF loop draws the active keeper each frame, syncing `selectedId` and falling back to the plain Arcade page on any WebGL error. No rules, balance values, save schema, RNG or existing action behaviour changed: the new files are presentation and plumbing.

**Verification.** `npm test`: **64 passing** (the previous 55 plus 9 new tests in `tests/shops.test.mjs`; the test script in `package.json` lists the new file). Browser pass (local `http://localhost:8010`, built-in browser, 1280-wide window, no page errors): Strength monitor visible and correct in the full-screen glasshouse HUD (6/6 → 5/6 after a tool watering in the close-up) and classic top bar; all seven shop scenes rendered (locked tabs shown disabled until rank); hover focus card wording and prices; 3D click buy of Restorative Tonic (coins 20→11, stock 3→2, tonic +1, flash line, card refreshed to "2 left this cycle"); 3D click sell of the blooming Glass Orchid at the stall (coins 120→156, bay emptied); 3D click "A quiet word" at the Fence (Favour 8→2, Heat 12→0, button then disabled with "Needs 6 Favour (you have 2)"); 3D click delivery of a qualifying bloom to Lady Vane (+52 sovereigns, +10 Reknown, new brief drawn); ledger drawer opened, buy button inside it worked and left the drawer open; Left/Right arrow stepping between open shops; Esc closed the ledger; Plain view round-trip; close-up view pill at 100% → wheel 132% → + to 160% (+ disabled) → − to 65% (− disabled) → reset 100%; drag orbit to yaw 1.56 rad, pitch 0.39; arrow keys orbit; pinch 100%→130%; key `+` 118%, `0` reset; Esc closed the close-up. The fixed watering-can pour was inspected at the animation's peak (spout and rose swung down toward the pot). Previews saved in `docs/`: `preview.png`, `room-3d.png`, `closeup.png`, `closeup-zoom.png`, `shop-stall.png`, `shop-apothecary.png`, `shop-seedsman.png`, `shop-blacksmith.png`, `shop-graftworks.png`, `shop-patron.png`, `shop-fence.png`.

**Files for this pass.** New: `src/shop-logic.js`, `src/shops-three.js`, `tests/shops.test.mjs`, `docs/shop-*.png`, `docs/closeup-zoom.png`. Changed: `src/ui.js` (shop stage/HUD/tabs/focus card/ledger, `_arcadeInner` split, shop pointer/click/RAF/canvas reuse, `_act` extraction, keyboard, `strengthMonitorHtml` in three headers, close-up orbit/zoom/pinch/wheel/keys controls), `src/shops-three.js` (see above), `src/closeup-three.js` (pour tilt fix — the zoom/orbit API was already added in the interrupted preceding pass), `src/main.js` (reset transient shop selection on a new tenancy), `style.css` (strength monitor, top bar tightening, shop stage/tabs/flash/ledger drawer, close-up view pill), `package.json` (test list), `README.md`, `DESIGN.md` §17 and this section, `docs/preview.png`, `docs/room-3d.png`, `docs/closeup.png`.
