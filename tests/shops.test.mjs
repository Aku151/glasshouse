// The interactive 3D Arcade shops: pure hotspot logic and its wiring to existing rules.
// Each hotspot must name the *existing* action it triggers, with the same price, stock
// limit and refusal reason as the stock row in the ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import * as SL from '../src/shop-logic.js';
const { slotLayout } = SL;

const here = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(here, '..', 'config.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const fresh = (seed = 11) => R.newGame(clone(base), { seed });
function unlockedAll(seed = 11) { const s = fresh(seed); s.insight.total = 999999; return s; }

test('every keeper in the Arcade has a shop: locked ones are empty until their rank, open ones offer hotspots', () => {
  const cfg = clone(base), s = fresh();
  assert.deepEqual(SL.KEEPER_ORDER, ['stall', 'apothecary', 'seedsman', 'blacksmith', 'graftworks', 'patron', 'fence']);
  for (const id of SL.KEEPER_ORDER) assert.ok(cfg.shops.list[id], `${id} exists in config`);
  assert.equal(SL.keeperAvailable(s, cfg, 'stall'), true);
  assert.equal(SL.keeperAvailable(s, cfg, 'apothecary'), true);
  assert.equal(SL.keeperAvailable(s, cfg, 'graftworks'), false, 'Graftworks is rank 3');
  assert.deepEqual(SL.computeHotspots(s, cfg, 'graftworks'), [], 'a locked shop has nothing on its counter');
  assert.ok(SL.computeHotspots(s, cfg, 'apothecary').length >= 6);
  const all = unlockedAll();
  for (const id of SL.KEEPER_ORDER) {
    assert.equal(SL.keeperAvailable(all, cfg, id), true, `${id} opens at the top rank`);
    assert.ok(Array.isArray(SL.computeHotspots(all, cfg, id)), `${id} computes hotspots`);
    assert.ok(SL.SHOP_BLURB[id] && SL.SHOP_BLURB[id].length > 20, `${id} has a counter blurb`);
  }
});

test('Apothecary bottles: clickable stock matches R.shopPrice, sells down stock, and refuses with the rule reason', () => {
  const cfg = clone(base), s = fresh();
  s.coins = 30;
  const keeper = cfg.shops.list.apothecary;
  let hots = SL.computeHotspots(s, cfg, 'apothecary');
  const stock = hots.filter((h) => h.kind === 'stock');
  assert.equal(stock.length, keeper.stock.length);
  for (const h of stock) {
    const item = keeper.stock.find((i) => i.id === h.itemId);
    assert.deepEqual(h.act, { action: 'buy', keeper: 'apothecary', item: item.id });
    assert.equal(h.price, R.shopPrice(s, cfg, 'apothecary', item));
    assert.equal(h.priceText.startsWith(`${h.price} sovereigns`), true);
  }
  const tonic = stock.find((h) => h.itemId === 'tonic_restorative');
  assert.ok(tonic.price < tonic.priceText.length + 20);
  assert.equal(tonic.price, 9); assert.equal(tonic.enabled, true);
  const leftBefore = tonic.left, coinsBefore = s.coins, itemsBefore = s.inventory.items.tonic_restorative || 0;
  const res = R.buyItem(s, cfg, tonic.act.keeper, tonic.act.item); // what the click calls
  assert.equal(res.ok, true);
  assert.equal(s.coins, coinsBefore - 9);
  assert.equal(s.inventory.items.tonic_restorative, itemsBefore + 1);
  hots = SL.computeHotspots(s, cfg, 'apothecary');
  const after = hots.find((h) => h.itemId === 'tonic_restorative');
  assert.equal(after.left, leftBefore - 1, 'the tag and card show the reduced stock');
  assert.equal(after.enabled, true);
  // too poor: disabled, with a reason that names the price
  s.coins = 0;
  const poor = SL.computeHotspots(s, cfg, 'apothecary').find((h) => h.itemId === 'reagent_spirit');
  assert.equal(poor.enabled, false); assert.match(poor.reason, /Not enough sovereigns — 5 needed/);
  // rank-locked line: Superior Tonic is held for rank 3
  s.coins = 500;
  const locked = SL.computeHotspots(s, cfg, 'apothecary').find((h) => h.itemId === 'tonic_superior');
  assert.equal(locked.enabled, false); assert.equal(locked.reason, 'Rank 3 required');
  // sold out
  s.coins = 500; s.insight.total = 999999;
  s.shop.stock.apothecary.growth_serum = 0;
  const out = SL.computeHotspots(s, cfg, 'apothecary').find((h) => h.itemId === 'growth_serum');
  assert.equal(out.enabled, false); assert.equal(out.reason, 'Sold out until the shop restocks');
});

test('Blacksmith tools become "Already owned" once bought, and clickable coal, lamp, trap and valve all work', () => {
  const cfg = clone(base), s = unlockedAll();
  s.coins = 200;
  let hots = SL.computeHotspots(s, cfg, 'blacksmith');
  const net = hots.find((h) => h.itemId === 'tool_net');
  assert.deepEqual(net.act, { action: 'buy', keeper: 'blacksmith', item: 'tool_net' });
  assert.equal(R.buyItem(s, cfg, 'blacksmith', 'tool_net').ok, true);
  assert.equal(s.tools.net, true);
  hots = SL.computeHotspots(s, cfg, 'blacksmith');
  const netAfter = hots.find((h) => h.itemId === 'tool_net');
  assert.equal(netAfter.owned, true); assert.equal(netAfter.enabled, false); assert.equal(netAfter.reason, 'Already owned');
  // coal scuttle adds lumps; the valve overhaul raises steam pressure
  const coal = hots.find((h) => h.itemId === 'coal_bundle'), pressure = hots.find((h) => h.itemId === 'overhaul');
  const coal0 = s.boiler.coal, pr0 = s.boiler.pressure;
  assert.equal(R.buyItem(s, cfg, coal.act.keeper, coal.act.item).ok, true);
  assert.equal(s.boiler.coal, coal0 + 5);
  assert.equal(R.buyItem(s, cfg, pressure.act.keeper, pressure.act.item).ok, true);
  assert.ok(s.boiler.pressure > pr0, 'the boiler gauge rose');
  for (const h of hots) assert.ok(['lamp', 'trap', 'valve', 'coal'].includes(h.model) || h.model.startsWith('tool:'), `${h.label} has a 3D model`);
});

test('Apothecary pest-part jars sell the whole lot for the configured price, and cuttings go to Old Pell', () => {
  const cfg = clone(base), s = fresh();
  s.parts = { chitin: 2, phosphorescent_dust: 1 };
  let hots = SL.computeHotspots(s, cfg, 'apothecary');
  const jar = hots.find((h) => h.id === 'part:chitin');
  assert.deepEqual(jar.act, { action: 'sell-part', part: 'chitin' });
  assert.equal(jar.price, (cfg.trade.apothecaryParts.chitin || 0) * 2);
  assert.equal(jar.model, 'jar');
  const coins0 = s.coins;
  assert.equal(R.sellPart(s, cfg, jar.act.part, 999).ok, true);
  assert.equal(s.coins, coins0 + jar.price);
  assert.equal(s.parts.chitin, 0);
  assert.equal(SL.computeHotspots(s, cfg, 'apothecary').some((h) => h.id === 'part:chitin'), false, 'emptied jars leave the counter');

  s.cuttings.push({ species: 'glass_orchid' }, { species: 'emberfern', cultivar: 'Pell’s Ember' });
  hots = SL.computeHotspots(s, cfg, 'seedsman');
  const cut = hots.find((h) => h.id === 'cutting:1');
  assert.deepEqual(cut.act, { action: 'sell-cutting', index: '1' });
  const want = R.cuttingValue(cfg, s.cuttings[1]);
  assert.equal(cut.price, want);
  const c1 = s.coins;
  assert.equal(R.sellCutting(s, cfg, 1).ok, true);
  assert.equal(s.coins, c1 + want);
  assert.equal(s.cuttings.length, 1);
  // after selling index 1, only index 0 remains on the counter
  assert.deepEqual(SL.computeHotspots(s, cfg, 'seedsman').filter((h) => h.kind === 'trade').map((h) => h.act.index), ['0']);
});

test('Market Stall: each honest bloom in full flower is a clickable pot that sells at the stall price; curios too', () => {
  const cfg = clone(base), s = fresh();
  const p = s.beds[0].plant;
  p.growth = 100; p.dead = false; p.vigour = 90; p.severity = 0;
  assert.equal(R.isBloom(cfg, p), true, 'the test orchid is in bloom');
  let hots = SL.computeHotspots(s, cfg, 'stall');
  const pot = hots.find((h) => h.id === 'bloom:0:stall');
  assert.ok(pot, 'a bloom hotspot exists');
  assert.equal(pot.model, 'plant'); assert.equal(pot.bedIndex, 0);
  assert.deepEqual(pot.act, { action: 'sell-plant', bed: '0', channel: 'stall' });
  assert.equal(pot.price, R.marketValue(s, cfg, p, 'stall'));
  const coins0 = s.coins, name = R.plantDisplay(p, cfg);
  assert.equal(R.sellPlant(s, cfg, 0, 'stall').ok, true);
  assert.equal(s.coins, coins0 + pot.price);
  assert.equal(s.beds[0].plant, null, 'the pot leaves the trestle');
  assert.equal(SL.computeHotspots(s, cfg, 'stall').some((h) => h.id.startsWith('bloom:0')), false);
  assert.match(pot.say, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // a curio is a sellable hotspot worth its configured value
  s.inventory.items.trinket = 2;
  const curio = SL.computeHotspots(s, cfg, 'stall').find((h) => h.id === 'curio:trinket');
  assert.ok(curio && curio.kind === 'curio');
  assert.deepEqual(curio.act, { action: 'sell-curio', item: 'trinket' });
  const c2 = s.coins;
  assert.equal(R.sellCurio(s, cfg, 'trinket').ok, true);
  assert.equal(s.coins, c2 + cfg.items.trinket.use.value);
  // an illegal species never appears on the honest stall
  s.beds[1].plant = R.makePlant(s, cfg, 'whisperleaf', { growth: 100, vigour: 90 });
  assert.equal(SL.computeHotspots(s, cfg, 'stall').some((h) => h.bedIndex === 1), false);
});

test('The Fence: illegal blooms, Favour tokens and black packets are on the counter, gated by favour and rank', () => {
  const cfg = clone(base), s = unlockedAll();
  assert.equal(SL.keeperAvailable(s, cfg, 'fence'), true);
  s.favour = 6; s.heat = 30;
  s.beds[1].plant = R.makePlant(s, cfg, 'whisperleaf', { growth: 100, vigour: 90 });
  let hots = SL.computeHotspots(s, cfg, 'fence');
  const bloom = hots.find((h) => h.id === 'illegalbloom:1');
  assert.ok(bloom, 'the illegal bloom is offered at the Fence, not the stall');
  assert.deepEqual(bloom.act, { action: 'sell-plant', bed: '1', channel: 'fence' });
  assert.equal(bloom.price, R.marketValue(s, cfg, s.beds[1].plant, 'fence'));
  const word = hots.find((h) => h.id === 'favour:quiet_word'), packet = hots.find((h) => h.id === 'favour:black_packet');
  assert.deepEqual(word.act, { action: 'spend-favour', reward: 'quiet_word' });
  assert.equal(word.enabled, true); assert.equal(word.priceText, '6 Favour');
  s.favour = 5;
  hots = SL.computeHotspots(s, cfg, 'fence');
  const w2 = hots.find((h) => h.id === 'favour:quiet_word');
  assert.equal(w2.enabled, false); assert.match(w2.reason, /Needs 6 Favour \(you have 5\)/);
  assert.equal(hots.find((h) => h.id === 'favour:black_packet').enabled, true);
  // calling in the black packet adds a seed and deducts the Favour through the existing rule
  const seeds0 = s.seeds.length;
  assert.equal(R.spendFavour(s, cfg, 'black_packet').ok, true);
  assert.equal(s.favour, 0); assert.equal(s.seeds.length, seeds0 + 1);
  // under-the-counter seeds are stock rows too
  const seeds = SL.computeHotspots(s, cfg, 'fence').filter((h) => h.kind === 'stock');
  assert.equal(seeds.length, cfg.shops.list.fence.stock.length);
  assert.ok(seeds.every((h) => h.model === 'black_packet'));
});

test('The Patron’s Agent: the brief is an info card and qualifying blooms are the clickable offer', () => {
  const cfg = clone(base), s = unlockedAll();
  const list = cfg.patron.commissions;
  const idx = list.findIndex((c) => !(c.requires && c.requires.tag));
  assert.ok(idx >= 0, 'config has a commission that needs no tag');
  s.patron = { commission: list[idx].id, index: idx, offeredDay: s.day, deadlineDay: s.day + 5 };
  const comm = list[idx];
  const p = s.beds[0].plant; p.growth = 100; p.dead = false; p.vigour = 95; p.severity = 0;
  p.traits.bloomSize = 100; p.traits.scent = 100; p.rarity = 9;
  assert.equal(R.commissionMeets(cfg, p, comm), true);
  let hots = SL.computeHotspots(s, cfg, 'patron');
  const card = hots.find((h) => h.id === 'commission');
  assert.ok(card && card.act === null && card.kind === 'info' && card.model === 'card');
  assert.equal(card.label, comm.title);
  const offer = hots.find((h) => h.id === 'deliver:0');
  assert.ok(offer); assert.deepEqual(offer.act, { action: 'deliver-commission', bed: '0' });
  assert.equal(offer.price, comm.coins);
  const coins0 = s.coins, rk0 = s.reknown;
  assert.equal(R.deliverCommission(s, cfg, 0).ok, true);
  assert.equal(s.coins, coins0 + comm.coins); assert.equal(s.reknown, rk0 + comm.reknown);
  hots = SL.computeHotspots(s, cfg, 'patron');
  assert.equal(hots.length, 1, 'only the brief remains after delivery');
});

test('stepKeeper walks only through open shops and wraps; slot layout stays on the counter', () => {
  const cfg = clone(base), s = fresh();
  assert.deepEqual(SL.availableKeepers(s, cfg), ['stall', 'apothecary', 'seedsman', 'blacksmith']);
  assert.equal(SL.stepKeeper(s, cfg, 'stall', 1), 'apothecary');
  assert.equal(SL.stepKeeper(s, cfg, 'stall', -1), 'blacksmith', 'wraps past the locked shops');
  assert.equal(SL.stepKeeper(s, cfg, 'blacksmith', 1), 'stall');
  assert.equal(SL.stepKeeper(s, cfg, 'graftworks', 1), 'stall', 'a locked current tab falls back to the first open shop');
  const all = unlockedAll();
  assert.equal(SL.stepKeeper(all, cfg, 'fence', 1), 'stall');
  assert.equal(SL.stepKeeper(all, cfg, 'stall', -1), 'fence');

  for (let n = 0; n <= 14; n++) {
    const slots = slotLayout(n);
    assert.equal(slots.length, n);
    for (const sl of slots) {
      assert.ok(Math.abs(sl.x) + (sl.tagW || 0.8) / 2 <= 3.42, `tag at slot stays inside the counter for n=${n}`);
      assert.ok(['front', 'back'].includes(sl.zone));
    }
    if (n >= 1 && n <= 7) assert.ok(slots.every((sl) => sl.zone === 'front'), `up to seven goods fit one row (n=${n})`);
    if (n > 7) assert.ok(slots.some((sl) => sl.zone === 'back') && slots.find((sl) => sl.zone === 'back').y > 1.7, 'busy counters use the raised back shelf');
  }
});

test('signatures change when anything visible changes; labels and calls-to-action read the same for every action', () => {
  const cfg = clone(base), s = fresh(); s.coins = 200;
  const hots = SL.computeHotspots(s, cfg, 'apothecary');
  const sig0 = SL.shopSignature(hots);
  assert.equal(SL.shopSignature(SL.computeHotspots(s, cfg, 'apothecary')), sig0, 'stable while nothing changes');
  assert.equal(R.buyItem(s, cfg, 'apothecary', 'reagent_spirit').ok, true);
  const sig1 = SL.shopSignature(SL.computeHotspots(s, cfg, 'apothecary'));
  assert.notEqual(sig1, sig0, 'buying changes the counter signature (stock fell)');
  s.coins = 0;
  const hots2 = SL.computeHotspots(s, cfg, 'apothecary');
  assert.notEqual(SL.shopSignature(hots2), sig1, 'becoming unable to afford changes it again');
  const byAction = {}, rich = unlockedAll();
  rich.coins = 500; rich.favour = 8; rich.parts = { chitin: 1 }; rich.cuttings.push({ species: 'glass_orchid' }); rich.inventory.items.trinket = 1;
  rich.beds[0].plant.growth = 100; rich.beds[0].plant.dead = false;
  rich.beds[1].plant = R.makePlant(rich, cfg, 'whisperleaf', { growth: 100, vigour: 90 });
  const idxP = cfg.patron.commissions.findIndex((c) => !(c.requires && c.requires.tag));
  rich.patron = { commission: cfg.patron.commissions[idxP].id, index: idxP, offeredDay: rich.day, deadlineDay: rich.day + 5 };
  Object.assign(rich.beds[0].plant, { growth: 100, dead: false, rarity: 9 }); rich.beds[0].plant.traits.bloomSize = 100; rich.beds[0].plant.traits.scent = 100;
  for (const id of SL.KEEPER_ORDER) for (const h of SL.computeHotspots(rich, cfg, id)) {
    if (!h.act) continue;
    if (!byAction[h.act.action] || (h.enabled && !byAction[h.act.action].enabled)) byAction[h.act.action] = h;
  }
  for (const act of ['buy', 'sell-plant', 'sell-part', 'sell-cutting', 'sell-curio', 'spend-favour', 'deliver-commission']) {
    assert.ok(byAction[act], `found a hotspot for ${act}`);
    const h = byAction[act];
    assert.equal(h.enabled, true, `${act} example is actionable`);
    assert.ok(SL.hotspotLabel(h).length > 3);
    assert.ok(SL.hotspotCta(h).startsWith('Click to '), `cta for ${act}: ${SL.hotspotCta(h)}`);
  }
  assert.match(SL.hotspotLabel(byAction['sell-plant']), /Sell at the stall · \d+ sovereigns/);
  assert.match(SL.hotspotLabel(byAction['spend-favour']), /Call it in · \d+ Favour/);
  const disabled = { ...byAction.buy, enabled: false, reason: 'Rank 3 required' };
  assert.equal(SL.hotspotCta(disabled), 'Rank 3 required');
  assert.equal(SL.hotspotCta({ act: null, enabled: true }), 'Brief only — nothing to hand over yet');
});
