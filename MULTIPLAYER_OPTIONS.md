# Async multiplayer — options explored

*Status: exploration only. Nothing in this document is implemented in the shipped game, and no accounts, backend or network calls were added.*

The shipped Glasshouse is a static site with a local save. Any multiplayer therefore has to answer two questions first: **how does data move between players without a server** (share codes, pasted text, URL fragments, or a static file published with the game), and **how much do we care about cheating**. A localStorage save is editable by its owner; for friendly, asynchronous play the right posture is trust plus lightweight checks rather than anti-cheat theatre.

"Async" here means players never need to be online at the same time.

---

## Comparison

| # | Option | What players do | Data path | Infrastructure | Effort | Cheat risk | Fit with The Glasshouse |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | **Seeded Tenancy Challenge** | Everyone plays the same week's seed (same hidden starting cause, same weather stream, same rival luck) and compares Insight, rank and show record. | Weekly seed published as a small static JSON file with the site (or simply a shared seed string). Results are screenshots or a pasted result code. | None (static file; can be produced by hand or by an OpenMausBot routine). | Low — 0.5–1 day | High if results are just text; Medium if a replayable action log is shared | Very high: the game is already seeded and deterministic. |
| B | **Show Cards / Correspondence Fêtes** | Export a bloom as a compact "show card" and send it to a friend. The friend imports it; that specimen appears as an extra rival in their next show, with a short line from you. | Share code or URL fragment (base64url JSON + checksum), pasted into a modal or opened as a link. | None. | Low–Medium — 1–2 days | Trust-based; a checksum stops typos, not forgery. A card can only claim a plant, never grant items. | Very high: the show/rival structure already produces a compact scoring summary; rivals are the heart of the game. |
| C | **Friend-chosen Rival Cards ("The Rivals Write Back")** | Before a show week, a friend fills in a small card: which rival turns up, which of your bays gets a chill or a pest, which theme they will push, and a taunting line. You import it; the card resolves over the following days. | Same share-code / URL-fragment mechanism as B. | None, but new effect rules and config. | Medium — 2–3 days (design + effects + UI) | Low harm: accepted by the host, so it is consent-by-import. | High: turns the rival cast into real asynchronous opponents. Needs design sign-off because it adds effects (new “plot” system) not in the brief. |
| D | **Weekly Arcade Bulletin (shared metagame)** | Everyone plays the same week's "bulletin": one fixed seed, a featured show theme, rotating keeper wants/prices and fixed rival scores. The bulletin is a static JSON published with the site; the game loads it if present. | Static file in the repo (or fetched only when the player opts in). | None beyond publishing; ideally produced by a routine. | Low–Medium — 1–2 days | None needed: it is shared context, not player-versus-player. | High: gives a weekly rhythm, ties Arcade restock to real weeks, and needs no new netcode. |
| E | **Asynchronous Co-op Conservatory** | Two growers share one glasshouse: each morning one of them takes the two interventions, then hands over. Notes are left in the journal. | Phase 1: export/import the save as a code (clunky but zero infrastructure). Phase 2: small sync service with room codes. | Phase 2 needs a backend (Supabase, Firebase, PartyKit/Durable Objects, or similar) and some notion of identity. | High — 3–7 days | Depends on backend. | Medium–High: lovely tonally (a pair of obsessives sharing a boiler), but conflicts with the no-backend/no-accounts brief and introduces conflict handling, cost and privacy questions. |
| F | **Ghost Races / daily tenancy** | A daily or weekly "Tenancy of the Morning": fixed seed and fixed affliction, one attempt per day, personal best table. | Local only unless results are shared; otherwise same as A/D. | None–Low. | Low, overlaps A. | — | Medium: more of a puzzle mode; the fortnightly show already supplies rhythm. |
| G | **Real-time / turn-based online (WebSocket or WebRTC)** | Live shared conservatories, live showrooms, chat. | Server or peer-to-peer with a signalling service. | Required. | Very high. | High. | Low for now: the game's tempo is days and fortnights, not seconds. Realtime adds cost and scope for little thematic gain. |
| H | **Federated / ActivityPub, bots as rival players** | Bots or other servers publish rival results your game could read. | Federation servers. | High. | Very high. | — | Over-engineered for this brief. |

---

## Recommended sequence (when the user asks for multiplayer)

1. **A — Seeded Tenancy Challenge**, because almost all of it exists:
   - `newGame(config, {seed})` already makes cause, weather plan, pest draws, rival scores and graft jitter reproducible from `state.rngState`.
   - Add a "Tenancy Code" (e.g. `GLH1-7F3K-92QA`) that encodes the seed + a rules fingerprint (`meta.version` + a hash of `config.json`). Players enter a friend's code to start the same tenancy.
   - Comparison is simply: what rank, what Insight, what show record did you reach by Day N? Optional *replay code*: the action list (one small token per day, e.g. `W,S` = Water, Stoke) can be re-simulated by `rules.js` under Node, so a shared result can be verified cheaply. That keeps the "trust but verify" cost near zero and needs no server.
   - Caveat: gale drift, pest arrivals and randoms consume the shared stream, so identical choices produce identical worlds, but different action counts do not desynchronise anything that matters for fairness — each player lives in their own branch of the same seed.
2. **B — Show Cards**, for direct player-to-player colour:
   - Card payload sketch: `{ v: 1, code: "GLH1-…", name: "Solwrithe", species: "glass_orchid", cultivar: "Solwrithe", traits: {…}, rarity: 4, tags: […], score: 94.2, breakdown: {…}, day: 26, from: "Peter", note: "Mind the frost." }` → JSON → base64url → short checksum. Typical length 300–450 characters, comfortably paste-able.
   - Import: the card is stored in `state.post.cards` and added to the next show's standings as a fifth/sixth rival using the score on the card (or re-scored locally from traits). No state-changing effects beyond rivalry and a line in the journal.
   - Show a "Post" section on the Show view: “Copy my champion's card” / “Paste a card”.
3. **D — Weekly Bulletin**, if a regular shared rhythm is wanted: a static `bulletin.json` (seed, theme, featured rivals, one Arcade special) published alongside the game, optionally produced by an OpenMausBot routine. Purely additive to options; no accounts.
4. **C — Rival Cards**, only after agreeing the added "plot" effects (a chill, a pest, a theme push); this is new system design and should be confirmed before building, per the brief's rule.
5. **E/G** are deliberately not recommended unless the user decides to relax "no backend, no accounts, no network calls" for a separate online mode. If that day comes: a tiny service with room codes (e.g. Supabase or PartyKit) would suit asynchronous hand-off better than realtime WebSockets.

## What would need to change in the codebase (for A and B)

- `src/share.js` (new): base64url encode/decode, checksum, seed-code formatting, card schema validation, rules fingerprint. Pure and Node-testable.
- `src/rules.js`: accept an explicit seed from the UI (already supported); a helper to score a foreign show card for standings; no rule changes for A.
- `src/ui.js`: “The Post” modal on the Show view; “Enter a tenancy code” on the new-game screen; a toast on rank-up (exists).
- `src/main.js`: start with `newGame(config, { seed })` when a tenancy code is present.
- `tests/`: codec round-trip and checksum rejection; replay determinism for the same seed and the same action sequence.
- `config.json`: `"share": { "enabled": true, "checksumSalt": "…", "bulletin": "bulletin.json" }`, card length limits, and (for C only) plot definitions.
- Privacy: share codes contain only game data and an optional display name typed by the player; nothing is transmitted by the game itself.

## Honest risks

- **Edited saves and forged cards.** With no server, any shared score or card can be fabricated by a determined user. Treat these as friendly comparisons. Replay codes (A) raise the bar for results at negligible cost; cards (B) are not worth cryptographically protecting.
- **Version drift.** Codes and cards must carry `meta.version` and a rules fingerprint; a mismatch should be politely refused with “this card was grown under different rules”.
- **Code length.** Plant cards are small; whole saves are not (tens of KB) and would need compression before paste-based co-op (E) is tolerable.
- **Duplicated config knowledge.** A bulletin or weekly seed published outside the repo must be kept in step with `config.json`; a fingerprint check protects players from silent mismatches.
- **No notifications.** Async play means “check back later”; OpenMausBot could carry the social layer (weekly prompts, chasing a friend's score) without the game itself touching the network.
