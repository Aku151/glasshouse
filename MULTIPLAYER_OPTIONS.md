# Async multiplayer — options and what shipped

*Status: **A (tenancy codes + result cards), B (Show Cards) and D (the Weekly Tenancy seed) are implemented** in the static game as "The Post". Nothing is sent anywhere by the game: there is still no backend, no account and no network call beyond fetching the site's own files. C, E, F, G and H remain design options only.*

"Async" means players never need to be online at the same time. The shipped features answer two questions: **how does data move without a server** (short text codes pasted through any chat) and **how much do we care about cheating** (friendly trust plus checksums and local re-scoring, not anti-cheat theatre).

---

## What is live now — "The Post" tab

### A. Seeded tenancy codes

Every new glasshouse has a seed. The seed determines the hidden starting cause, trait rolls, weather plan, pest draws, rival luck and graft jitter. A **tenancy code** packages that seed with a fingerprint of the current rules:

```
GLH1-<rules fingerprint, base36 7>-<seed, base36 7>-<checksum, base36 2>
```

- **Your tenancy:** The Post shows your code and an invitation link (`…#tenancy=GLH1-…`). Copy either to a friend. Pasting a code or link into "Join a friend's tenancy" checks it and asks before replacing your current glasshouse; opening an invitation link with no save begins that tenancy straight away, while an existing save is asked first.
- **Same start, own branch:** Everyone entering the code starts from Day 1 with the same seed. From there each grower makes their own choices; the random stream is shared but the branch is personal.
- **Version guard:** The code carries a fingerprint of `config.json`. A code from different rules is refused with a plain reason instead of silently producing a different game. After a config update, an existing save keeps its seed and gets a fresh code for the new rules.
- **Old saves:** Saves made before The Post existed are given a code seeded from the point in their random stream where they were saved. New games carry their true starting seed.

### A. Result cards and the comparison board

The Post generates a **result card** for your current tenancy — a compact line beginning `GLH1R.` carrying your tenancy code, pen name, day, Insight, Reknown, shows entered and best placing.

- Paste a friend's result card into the board on the same tenancy code. Your own row is always live.
- Ranking: **higher Insight first; on a tie, the grower who reached it on an earlier Day; then Reknown.** The rank shown is computed locally from the Insight on the card.
- Cards from another tenancy code are refused. Cards signed with your own name are refused. Re-importing the same name updates that grower's row. The board holds up to `share.maxBoard` cards (32) and is stored only in your browser.
- Result cards have a checksum to catch a cut-off or a changed letter, and include the tenancy code so they cannot be replayed on another tenancy. **They are not cryptographically signed.** A determined player can edit a save and generate any result card; treat the board as friendly comparison, not proof.

### B. Correspondence Show Cards

A **Show Card** begins `GLH1C.` and is painted from a specimen in **full bloom**. It carries the plant's display name, species, cultivar name, bloom traits (clamped to 0–100), rarity, lure flag, extra tags, your pen name and an optional line up to 80 characters. It carries the rules fingerprint and has no score inside: the receiver's game **re-scores the claimed bloom locally** under the current show's theme and rules.

- Send it by any text channel. The receiver pastes it into The Post; it goes on their correspondence rack (default 8 cards, `share.maxCards`).
- Every imported card enters the next show as an **extra rival**, alongside the four regular rivals. The Show view lists them under "Correspondence rivals" with their score for the current theme. With three cards a show has eight entrants instead of five.
- A card can only claim a plant's bloom form. It cannot grant coins, items, Insight, cuttings or unlock progress; built-in rival arcs only count the four regular rivals. Winning or losing against a card can of course change your placing and purse — that is the point of a rival.
- Imports are de-duplicated by checksum. A card grown under different rules is declined politely. Cards live with the current tenancy: beginning a new tenancy clears the rack.
- Claims are sanitised on both build and import: unknown species refused, numbers clamped, text lengths capped, tags restricted to simple lowercase words and limited to eight.

### D. The Weekly Tenancy

A fresh shared seed every ISO week (UTC), derived on the fly from `share.weeklySalt` and the week id, so no file needs republishing each Monday:

```
seed = fnv1a(weeklySalt + ":" + "2027-W01")
```

The Post shows the current week, its dates (Monday to Sunday) and the weekly code. "Begin this week" asks once, then starts that tenancy from Day 1; it resets automatically when the week rolls over. Since that seed fixes the starting cause, weather, rivals and show theme sequence, everyone on the weekly code is comparing like with like. This is the shared metagame part of D; there is no separate `bulletin.json` with hand-picked themes or keeper wants.

### What cards and codes look like

| Item | Prefix | Typical length | Carries | Protection |
| --- | --- | --- | --- | --- |
| Tenancy code | `GLH1-` | 23 chars | rules fingerprint, 32-bit seed, checksum | checksum + rules fingerprint |
| Invitation link | URL `#tenancy=` | ~75 chars | the same code | same |
| Result card | `GLH1R.` | ~150–180 chars | tenancy code, pen name, day, Insight, Reknown, shows, best placing | checksum + tenancy/rules code |
| Show Card | `GLH1C.` | ~330–450 chars | rules fingerprint, species, name, cultivar, traits, rarity, tags, from, note | checksum + rules fingerprint; local re-score; clamped claims |

All card payloads are compact JSON → base64url → a 7-character base36 FNV-1a checksum. Whitespace and line wraps are ignored when pasting. Encoding and decoding live in `src/share.js` and are covered by `tests/share.test.mjs`.

---

## What was considered and deliberately left out

| # | Option | What players would do | Infrastructure | Why not built now |
| --- | --- | --- | --- | --- |
| C | **Rival Cards ("The Rivals Write Back")** | Send a card choosing a rival, a chill/pest for a bay, or a theme push, with a taunt. | None, but new "plot" effect rules and UI. | Adds effects beyond the brief and beyond friendly competition; needs its own design and balance pass. The codec from B could carry it later. |
| E | **Async co-op conservatory** | Two growers share one glasshouse, one taking each day's interventions and leaving notes. | Phase 1 export/import save; Phase 2 a sync service. | Whole saves are tens of KB and co-op needs conflict handling and an identity model. A backend would break the no-account, no-backend simplicity. |
| F | **Ghost races / daily challenge** | One fixed puzzle seed per day, one attempt, personal best. | None. | Largely covered by the Weekly Tenancy; a daily variant is only a different clock rule if wanted later. |
| G | **Realtime or live shared rooms** | WebSockets/WebRTC showrooms, chat, simultaneous play. | Server or signalling service. | The game's tempo is days and fortnights. Realtime adds cost, moderation and failure modes for little thematic gain. |
| H | **Federation / ActivityPub / bot rivals** | Other servers or bots publish rivals and results. | Federation servers. | Over-engineered for a static personal game. |

### If a true global layer is wanted later

A central leaderboard, automatic result submission, accounts, cloud saves or live co-op all need a backend the static site does not have. The cheapest credible route would be a tiny service (for example Supabase, Cloudflare D1/Workers or PartyKit) with: a submit endpoint that holds the source of truth for scores; a `GET /tenancies/:code/board`; rate limiting; and optional replay-action logs for verification. That needs an owner decision, a host, a privacy notice and ongoing maintenance, so it was not smuggled in under "explore options".

---

## Honest risks and limits

- **Forgery:** checksums catch damage, not deliberate edits. A determined player can forge a result card or inflate a Show Card's bloom traits within the clamps. Cards are friendly correspondence, not ranked competition.
- **No central board:** two friends compare by exchanging cards; there is no automatic submission, no notifications and no worldwide rankings. The weekly tenancy only shares a seed until people exchange cards.
- **Version drift:** both card families and tenancy codes carry a rules fingerprint; a mismatch is refused with an explanation. Updating `config.json` changes that fingerprint, so old shared codes/cards may be declined — they were grown under other rules.
- **Power in a strong card:** a Show Card with a strong cultivar, lure and theme-matching tag can beat the built-in rivals easily. That is intended bragging rights, but a host who wants a gentler show can remove the card from the rack before entering.
- **Fairness of branches:** same seed and same actions give the same world; different choices fork each grower's own branch. Players on the same tenancy can compare Insight on a given day, not identical events.
- **Browser-local state:** the board, rack and save live in `localStorage` for one origin. Another device starts fresh unless a tenancy code is entered; your board entries do not travel automatically with it.
- **ISO week timezone:** the Weekly Tenancy changes at Monday 00:00 UTC. In the UK that is Monday midnight (00:00 GMT in winter, 01:00 BST in summer).

---

## Files that implement it

- `src/share.js` — pure codecs: rules fingerprint, tenancy codes, ISO-week seed, result cards, Show Cards, sanitising, board sorting and pen names.
- `src/rules.js` — `newGame({ seed, weekly })` records the seed/code in `state.share`; `showCardPlant` / `scoreShowCard` re-score a foreign bloom; `enterShow` adds imported cards as extra rivals; best placing tracked in `state.stats.bestPlacement`.
- `src/state.js` — migrates old saves and gives them a tenancy code.
- `src/main.js` — invitation links on boot and on `hashchange`; new-game options.
- `src/ui.js` — "The Post" view, the invitation/tenancy modals, copy/import handlers, and the Show view's correspondence section.
- `tests/share.test.mjs` — codec round-trips, tamper/mismatch refusal, weekly determinism, replay determinism, board ordering, Show Card clamping and a card competing in a show.

Tunables live in `config.json` under `share`: `weeklySalt`, `maxCards`, `maxBoard`, `maxCodeLength`.
