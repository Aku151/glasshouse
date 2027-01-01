// The mechanics that used to be flavour-only: Sopor Lily haze, Snaresnap
// hazards, Gravid Pod self-sowing, Favour spending and keeper relationship tiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import { migrate } from '../src/state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(here, '..', 'config.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function stillCfg(cause = 'drought') {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'fair' ? 1 : 0;
  c.start.cause = cause;
  c.pests.spawnBase = 0;
  return c;
}
function settle(p, sp) {
  p.moisture = (sp.comfort.moisture[0] + sp.comfort.moisture[1]) / 2;
  p.humidity = (sp.comfort.humidity[0] + sp.comfort.humidity[1]) / 2;
  p.warmth = (sp.comfort.warmth[0] + sp.comfort.warmth[1]) / 2;
  p.severity = 0; p.cause = null; p.episodeActive = false; p.vigour = 92;
  return p;
}

test('Sopor Lily haze costs an intervention until Smelling Salts clears it, and never soft-locks the day', () => {
  const c = stillCfg(); c.day.interventionsPerDay = 2; // this scenario checks the haze against a short two-action day
  c.species.sopor_lily.sopor.chance = 1;
  const s = R.newGame(c, { seed: 301 });
  const orchid = settle(s.beds[0].plant, c.species.glass_orchid);
  s.beds[1].plant = settle(R.makePlant(s, c, 'sopor_lily', { growth: 30, vigour: 88 }), c.species.sopor_lily);

  R.endDay(s, c);
  assert.equal(s.day, 2);
  assert.equal(s.sopor && s.sopor.active, true, 'haze is active on the new day');
  assert.equal(s.sopor.sourceBed, 1);
  assert.equal(s.sopor.wakeItem, 'reagent_salts');
  assert.equal(R.dayCapacity(s, c), c.day.interventionsPerDay - 1);
  assert.equal(R.actionsLeft(s, c), 1);

  assert.equal(R.applyAction(s, c, 'water', 0).ok, true, 'one intervention still allowed');
  assert.equal(R.applyAction(s, c, 'mist', 0).ok, false, 'the haze has taken the second intervention');
  assert.equal(R.wakeFromSopor(s, c).ok, false, 'no Smelling Salts in the cabinet yet');

  s.inventory.items.reagent_salts = 1;
  const usedBefore = s.actionsUsed, saltsBefore = s.inventory.items.reagent_salts;
  const woke = R.wakeFromSopor(s, c);
  assert.equal(woke.ok, true, woke.message);
  assert.equal(s.actionsUsed, usedBefore, 'taking salts costs no intervention of its own');
  assert.equal(s.inventory.items.reagent_salts, saltsBefore - 1);
  assert.equal(s.sopor.active, false);
  assert.equal(R.dayCapacity(s, c), c.day.interventionsPerDay);
  assert.equal(R.applyAction(s, c, 'mist', 0).ok, true, 'the lost intervention is restored');
  assert.equal(R.wakeFromSopor(s, c).ok, false, 'already clear-headed');

  // The haze returns the next morning while the Lily still stands; chance 0 means no haze.
  const quiet = stillCfg();
  quiet.species.sopor_lily.sopor = { ...c.species.sopor_lily.sopor, chance: 0 };
  const s2 = R.newGame(quiet, { seed: 302 });
  settle(s2.beds[0].plant, quiet.species.glass_orchid);
  s2.beds[1].plant = settle(R.makePlant(s2, quiet, 'sopor_lily', { growth: 30, vigour: 88 }), quiet.species.sopor_lily);
  R.endDay(s2, quiet);
  assert.equal(s2.sopor, null, 'chance 0 never hazes');
  assert.equal(R.dayCapacity(s2, quiet), quiet.day.interventionsPerDay);
  // Below minGrowth the Lily is too young to smother anyone.
  quiet.species.sopor_lily.sopor.chance = 1;
  s2.beds[1].plant.growth = 5;
  R.endDay(s2, quiet);
  assert.equal(s2.sopor, null, 'young Lily has no perfume yet');
  // Both hazards at once still leave the configured minimum of one intervention.
  const both = R.newGame(c, { seed: 303 });
  both.sopor = { active: true, lost: 1, wakeItem: 'reagent_salts', wakeUses: 1 };
  both.snapBite = { days: 1, lost: 1 };
  assert.equal(R.dayCapacity(both, c), c.day.minInterventions);
  assert.equal(R.dayCapacity(both, c), 1);
});

test('Snaresnap takes a cutting, then bites the apprentice, then the grower; the bandage wears off', () => {
  const c = stillCfg();
  c.species.snaresnap.snap = { minGrowth: 60, cuttingChance: 1, apprenticeChance: 0, fingerChance: 0, apprenticeRestDays: 2, lost: 1 };
  const s = R.newGame(c, { seed: 310 });
  const orchid = settle(s.beds[0].plant, c.species.glass_orchid);
  const snap = settle(R.makePlant(s, c, 'snaresnap', { growth: 70, vigour: 88 }), c.species.snaresnap);
  s.beds[1].plant = snap;
  s.insight.total = 34000; s.insight.byChannel.cultivation = 34000; // Rank 9, apprentice hired
  s.cuttings.push({ species: 'emberfern', traits: { ...c.species.emberfern.traits } });

  // 1) A cutting left in reach is taken.
  let res = R.endDay(s, c);
  assert.equal(s.cuttings.length, 0, 'the cutting is gone');
  assert.ok(res.log.some((l) => /Snaresnap snaps shut on a cutting/.test(l)), 'journal says what happened');
  assert.equal(s.snapBite, null, 'the cutting took the attack instead of a hand');
  assert.equal(s.apprenticeRestDays, 0);

  // 2) With no cuttings, the apprentice is bitten and rests two nights.
  c.species.snaresnap.snap.cuttingChance = 0; c.species.snaresnap.snap.apprenticeChance = 1;
  res = R.endDay(s, c);
  assert.equal(s.apprenticeRestDays, 2, 'apprentice is away for two nights');
  assert.ok(res.log.some((l) => /apprentice reaches too near the Snaresnap/.test(l)));
  assert.equal(s.snapBite, null);

  // 3) While the apprentice rests, the grower's hand is bitten; routine watering is skipped.
  c.species.snaresnap.snap.apprenticeChance = 0; c.species.snaresnap.snap.fingerChance = 1;
  orchid.moisture = 10; // well below the watering threshold: only the apprentice would save it
  const beforeMoisture = orchid.moisture;
  res = R.endDay(s, c);
  assert.ok(orchid.moisture < beforeMoisture, 'no routine watering while the apprentice rests');
  assert.ok(res.log.some((l) => /bandaged hand out of the beds/.test(l)));
  assert.ok(res.log.some((l) => /bandage will cost you one intervention tomorrow/.test(l)));
  assert.equal(s.apprenticeRestDays, 1);
  assert.deepEqual(s.snapBite, { days: 1, lost: 1 });
  assert.equal(R.dayCapacity(s, c), c.day.interventionsPerDay - 1, 'bandaged hand costs one intervention today');
  assert.equal(R.actionsLeft(s, c), c.day.interventionsPerDay - 1, 'one fewer than a full day, none spent yet');

  // 4) A quiet night: the bandage heals, the last rest night is served, capacity returns.
  c.species.snaresnap.snap.fingerChance = 0;
  orchid.moisture = 10; const m2 = orchid.moisture;
  res = R.endDay(s, c);
  assert.equal(s.snapBite, null, 'bandage heals after one day');
  assert.equal(s.apprenticeRestDays, 0, 'two rest nights served');
  assert.equal(R.dayCapacity(s, c), c.day.interventionsPerDay);
  assert.ok(orchid.moisture < m2, 'no watering on the last rest night');

  // 5) The next night the apprentice is back and waters the thirstiest bay.
  orchid.moisture = 10;
  res = R.endDay(s, c);
  assert.ok(orchid.moisture > 20, 'apprentice waters again once rested');
  assert.ok(res.log.some((l) => /apprentice waters/.test(l)));
  assert.equal(s.apprenticeRestDays, 0);
});

test('Gravid Pod self-sows into an empty unwarded bay, capped per plant and in total', () => {
  const c = stillCfg();
  c.species.gravid_pod.selfSow = { minGrowth: 80, chance: 1, maxPerPlant: 2, maxPlants: 4 };
  const s = R.newGame(c, { seed: 320 });
  s.beds[0].plant = R.makePlant(s, c, 'gravid_pod', { growth: 85, vigour: 92 });
  const parent = settle(s.beds[0].plant, c.species.gravid_pod);

  let res = R.endDay(s, c);
  assert.ok(s.beds[1].plant, 'a seed has taken root in the empty bay');
  assert.equal(s.beds[1].plant.species, 'gravid_pod');
  assert.equal(s.beds[1].plant.selfSown, true);
  assert.ok(s.beds[1].plant.growth < c.species.gravid_pod.selfSow.minGrowth, 'child begins as a seed, not a copy');
  assert.equal(parent.selfSown, 1);
  assert.ok(res.log.some((l) => /splits in the night/.test(l)));

  // No empty bay: no further sowing, even though the parent has one left.
  res = R.endDay(s, c);
  assert.equal(parent.selfSown, 1);
  assert.equal(s.beds.filter((b) => b.plant && b.plant.selfSown === true).length, 1);

  // A new empty bay is taken on the next night; the per-plant cap of 2 then stops it.
  s.beds.push({ id: 'bay2', type: 'glass_bay', plant: null });
  res = R.endDay(s, c);
  assert.equal(s.beds[2].plant && s.beds[2].plant.species, 'gravid_pod');
  assert.equal(parent.selfSown, 2);
  s.beds.push({ id: 'bay3', type: 'glass_bay', plant: null });
  res = R.endDay(s, c);
  assert.equal(s.beds[3].plant, null, 'parent has sown all it will');
  assert.equal(parent.selfSown, 2);

  // Total cap holds even if a parent is given fresh capacity: three pods are
  // already rooted, so a maxPlants of 3 blocks any further sowing.
  c.species.gravid_pod.selfSow.maxPlants = 3;
  c.species.gravid_pod.selfSow.maxPerPlant = 9;
  parent.selfSown = 0;
  res = R.endDay(s, c);
  assert.equal(s.beds[3].plant, null, 'total Gravid Pod cap stops the spread');
  assert.equal(s.beds.filter((b) => b.plant && b.plant.species === 'gravid_pod').length, 3);
  assert.equal(parent.selfSown, 0, 'no pod was spent on the blocked attempt');

  // A Ward bed is sealed soil and is never chosen for a self-sown seed.
  const w = stillCfg();
  w.species.gravid_pod.selfSow = { minGrowth: 80, chance: 1, maxPerPlant: 2, maxPlants: 4 };
  const sw = R.newGame(w, { seed: 321 });
  sw.beds.push({ id: 'ward', type: 'ward_bed', plant: null });
  sw.beds[0].plant = settle(R.makePlant(sw, w, 'gravid_pod', { growth: 85, vigour: 92 }), w.species.gravid_pod);
  R.endDay(sw, w);
  assert.equal(sw.beds[2].plant, null, 'Ward bed stays clean');
  assert.ok(sw.beds[1].plant && sw.beds[1].plant.species === 'gravid_pod', 'the ordinary empty bay receives the seed instead');
});

test('Favour buys alley favours without touching Reknown or coins', () => {
  const c = clone(base);
  const s = R.newGame(c, { seed: 330 });
  s.favour = 10; s.heat = 20; s.reknown = 7;
  const seeds0 = s.seeds.length, coins0 = s.coins;
  const quiet = c.blackMarket.favourShop.find((r) => r.id === 'quiet_word');
  const packet = c.blackMarket.favourShop.find((r) => r.id === 'black_packet');

  const r1 = R.spendFavour(s, c, 'quiet_word');
  assert.equal(r1.ok, true, r1.message);
  assert.equal(s.favour, 10 - quiet.cost);
  assert.equal(s.heat, 20 - quiet.amount);
  assert.equal(s.reknown, 7, 'spending Favour never changes Reknown');
  assert.equal(s.coins, coins0);
  assert.equal(s.seeds.length, seeds0);

  const poor = R.spendFavour(s, c, 'quiet_word');
  assert.equal(poor.ok, false, 'not enough Favour left');
  assert.match(poor.message, /costs \d+ Favour/);
  assert.equal(R.spendFavour(s, c, 'no_such_favour').ok, false);

  s.favour = packet.cost;
  const heatBefore = s.heat;
  const r2 = R.spendFavour(s, c, 'black_packet');
  assert.equal(r2.ok, true, r2.message);
  assert.equal(s.favour, 0);
  assert.equal(s.seeds.length, seeds0 + 1);
  const got = s.seeds[s.seeds.length - 1];
  assert.equal(c.species[got.species].illegal, true, 'the black packet holds an illegal species');
  assert.equal(s.heat, heatBefore, 'no Heat attaches until the seed is grown or sold');
  assert.equal(s.coins, coins0, 'no coin changes hands');
  assert.equal(s.reknown, 7);
  assert.ok(s.journal.some((j) => /black paper/.test(j.text)));
});

test('keeper tiers pay 100 Insight each, discount purchases and add stock at restock', () => {
  const c = stillCfg();
  const s = R.newGame(c, { seed: 340 });
  s.coins = 500;
  const seed = (id) => c.shops.list.seedsman.stock.find((i) => i.id === id);

  // First dealings = the opening Cool tier.
  assert.equal(R.buyItem(s, c, 'seedsman', 'seed_glass_orchid').ok, true);
  assert.equal(s.shop.rel.seedsman, 1);
  assert.equal(s.flags.merchantTiers.seedsman, 0);
  assert.equal(s.insight.byChannel.workshop, 100, 'first dealings still pay 100');

  // Seven regard: still Cool, sticker price.
  s.shop.rel.seedsman = 7; s.flags.merchantTiers.seedsman = 0; s.insight.byChannel.workshop = 100;
  assert.equal(R.shopPrice(s, c, 'seedsman', seed('seed_glass_orchid')), 18, 'no discount before Known');
  const coins1 = s.coins;
  const r2 = R.buyItem(s, c, 'seedsman', 'seed_glass_orchid');
  assert.equal(r2.ok, true, r2.message);
  assert.equal(s.shop.rel.seedsman, 8, 'purchase raises regard');
  assert.equal(s.flags.merchantTiers.seedsman, 1, 'Known is tier index 1');
  assert.equal(s.coins, coins1 - 18, 'the purchase that earns Known is still at the old price');
  assert.equal(s.insight.byChannel.workshop, 200, 'new tier pays another 100 Workshop Insight');
  assert.ok(s.journal.some((j) => /counts you Known/.test(j.text)));
  assert.equal(R.shopPrice(s, c, 'seedsman', seed('seed_glass_orchid')), 17, 'Known discount now applies: 18 becomes 17');
  assert.equal(R.shopPrice(s, c, 'apothecary', c.shops.list.apothecary.stock[0]), c.shops.list.apothecary.stock[0].price, 'no discount for a keeper still at Cool');

  // Regard at restock adds the tier's stock bonus on top of each item's base stock.
  R.restock(s, c);
  assert.equal(s.shop.stock.seedsman.seed_glass_orchid, seed('seed_glass_orchid').stock + 1, 'Known adds one to every item');
  assert.equal(s.shop.stock.seedsman.seed_emberfern, seed('seed_emberfern').stock + 1);
  assert.equal(s.shop.stock.apothecary.tonic_restorative, c.shops.list.apothecary.stock[0].stock, 'Cool gets no bonus stock');
  const coinsKnown = s.coins;
  assert.equal(R.buyItem(s, c, 'seedsman', 'seed_glass_orchid').ok, true);
  assert.equal(s.coins, coinsKnown - 17, 'a later purchase actually pays the Known price');
  assert.equal(s.insight.byChannel.workshop, 200, 'no second award inside the same tier');

  // Part-exchange raises regard through the same helper and can unlock a tier.
  s.shop.rel.apothecary = 7; s.flags.merchantTiers.apothecary = 0; s.insight.byChannel.workshop = 200;
  s.parts.chitin = 1; const coins2 = s.coins;
  assert.equal(R.sellPart(s, c, 'chitin', 1).ok, true);
  assert.equal(s.shop.rel.apothecary, 8);
  assert.equal(s.flags.merchantTiers.apothecary, 1);
  assert.equal(s.insight.byChannel.workshop, 300);
  assert.equal(s.coins, coins2 + c.trade.apothecaryParts.chitin);
  assert.ok(s.journal.some((j) => /now counts you Known/.test(j.text)));

  // Old saves stored `true` for first dealings; that becomes tier 0, not tier 1.
  const s2 = R.newGame(c, { seed: 341 });
  s2.flags.merchantTiers.seedsman = true; s2.shop.rel.seedsman = 9; s2.coins = 100;
  const m = migrate(s2, c);
  assert.equal(m.flags.merchantTiers.seedsman, 0);
  const before = m.insight.byChannel.workshop;
  assert.equal(R.buyItem(m, c, 'seedsman', 'seed_glass_orchid').ok, true);
  assert.equal(m.flags.merchantTiers.seedsman, 1, 'next purchase promotes the migrated save to Known');
  assert.equal(m.insight.byChannel.workshop, before + 100);
});
