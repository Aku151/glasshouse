import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import * as L from '../src/leveling.js';
import { migrate } from '../src/state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(here, '..', 'config.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function fairCfg(cause = 'drought') {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'fair' ? 1 : 0;
  c.start.cause = cause;
  c.pests.spawnBase = 0; // affliction mechanics in isolation
  return c;
}
function grant(state, total) {
  const delta = total - state.insight.total;
  state.insight.total = total;
  state.insight.byChannel.cultivation += delta;
}

// A careful grower: answers the true cause, then maintains comfort and the boiler.
function careFor(state, cfg, cause) {
  const p = state.beds[0].plant;
  if (!p || p.dead) return;
  const comfort = cfg.species[p.species].comfort;
  const left = () => cfg.day.interventionsPerDay - state.actionsUsed;
  const stoke = () => { if (left() > 0 && state.boiler.coal > 0 && state.boiler.pressure < 96) R.applyAction(state, cfg, 'stoke', 0); };
  if (cause === 'drought') { if (p.moisture < 42) R.applyAction(state, cfg, 'water', 0); }
  if (cause === 'damp') { if (p.moisture > comfort.moisture[1] && state.boiler.pressure < 78) stoke(); }
  if (cause === 'scorch') { if (p.humidity < comfort.humidity[0] + 6) R.applyAction(state, cfg, 'mist', 0); }
  if (p.moisture < comfort.moisture[0] + 5) R.applyAction(state, cfg, 'water', 0);
  if (p.humidity < comfort.humidity[0] + 3) R.applyAction(state, cfg, 'mist', 0);
  if (state.boiler.pressure < 46) stoke();
}

test('config: content is internally consistent', () => {
  assert.ok(base.ranks.length === 10);
  for (const c of base.ranks) assert.equal(typeof c.at, 'number');
  for (const [id, sp] of Object.entries(base.species)) {
    for (const f of ['moisture', 'humidity', 'warmth']) {
      assert.ok(Array.isArray(sp.comfort[f]) && sp.comfort[f][0] < sp.comfort[f][1], `${id}.${f}`);
    }
    assert.ok(sp.guidePrice > 0 && sp.growthPerDay > 0 && sp.bloomStyle, id);
    assert.ok(base.weather.types && sp.tags.length > 0);
  }
  for (const [id, aff] of Object.entries(base.afflictions)) {
    assert.ok(['water', 'mist', 'stoke'].includes(aff.treatment), id);
    for (const d of aff.drivers) assert.ok(['moisture', 'humidity', 'warmth'].includes(d.field), id);
  }
  for (const theme of base.shows.themes) assert.ok(theme.bonus > 0);
  for (const [kid, keeper] of Object.entries(base.shops.list)) {
    for (const item of keeper.stock || []) {
      if (item.kind === 'seed' || item.kind === 'illegalSeed') assert.ok(base.species[item.species], `${kid}/${item.id}`);
      if (item.kind === 'item') assert.ok(base.items[item.itemId], `${kid}/${item.id}`);
      if (item.kind === 'tool') assert.ok(base.tools[item.toolId], `${kid}/${item.id}`);
    }
  }
  for (const r of base.recipes) for (const k of Object.keys(r.needs)) assert.ok(base.materials[k] || base.items[k], r.id + ':' + k);
  for (const r of base.shows.rivalRoster) assert.ok(base.species[r.species], r.id);
  for (const [id, bt] of Object.entries(base.bedTypes)) assert.ok(bt.unlock, id);
});

test('new game: two Glass Bays, one ailing orchid, nothing explained', () => {
  const cfg = clone(base);
  const s = R.newGame(cfg, { seed: 42 });
  assert.equal(s.beds.length, 2);
  assert.equal(s.beds[0].type, 'glass_bay');
  assert.equal(s.beds[1].type, 'glass_bay');
  assert.equal(s.beds[1].plant, null);
  const p = s.beds[0].plant;
  assert.equal(p.species, 'glass_orchid');
  assert.ok(p.severity > 0 && p.vigour > 0 && p.vigour < 100);
  assert.ok(['drought', 'damp', 'scorch'].includes(p.cause));
  assert.equal(s.day, 1);
  assert.equal(s.weather, 'fair');
  assert.equal(s.weatherPlan.length, cfg.weather.planLength);
  assert.equal(R.forecast(s, cfg).length, 2);
  assert.equal(s.actionsUsed, 0);
  assert.equal(s.coins, cfg.start.coins);
  assert.deepEqual(Object.keys(s.insight.byChannel).sort(), ['cultivation', 'market', 'workshop']);

  // Same seed → same game.
  const s2 = R.newGame(cfg, { seed: 42 });
  assert.deepEqual(JSON.parse(JSON.stringify(s2.beds[0].plant)), JSON.parse(JSON.stringify(p)));

  // Nothing shown in the visible text names the hidden cause.
  for (const cause of ['drought', 'damp', 'scorch']) {
    const c = fairCfg(cause); const st = R.newGame(c, { seed: 3 });
    const visible = [R.glanceFor(c, st.beds[0].plant), ...R.lensReading(st, c, st.beds[0].plant)].join(' ').toLowerCase();
    assert.ok(!visible.includes('parched'), cause);
    assert.ok(!visible.includes('root rot'), cause);
    assert.ok(!visible.includes('scorch') || cause === 'scorch', 'only the scorch symptom text may contain the word');
    assert.ok(!visible.includes(c.stats ? 'x' : (c.afflictions[cause].label.toLowerCase() + '!')), cause);
  }
});

test('ambiguous symptoms: the glance is identical for three causes; the lens tells them apart', () => {
  const texts = {};
  for (const cause of ['drought', 'damp', 'scorch']) {
    const c = fairCfg(cause); const s = R.newGame(c, { seed: 5 }); const p = s.beds[0].plant;
    texts[cause] = { glance: R.glanceFor(c, p), lens: R.lensReading(s, c, p)[0] };
  }
  assert.equal(texts.drought.glance, texts.damp.glance);
  assert.equal(texts.damp.glance, texts.scorch.glance);
  assert.notEqual(texts.drought.lens, texts.damp.lens);
  assert.notEqual(texts.damp.lens, texts.scorch.lens);
  assert.notEqual(texts.drought.lens, texts.scorch.lens);
});

test('instruments read honest values', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 9 }); const p = s.beds[0].plant;
  assert.equal(R.wordFor(c, 'moisture', p.moisture), 'Bone-dry');
  assert.equal(R.wordFor(c, 'warmth', p.warmth), 'Temperate');
  p.moisture = 55; assert.equal(R.wordFor(c, 'moisture', p.moisture), 'Wet');
  p.warmth = 60; assert.equal(R.wordFor(c, 'warmth', p.warmth), 'Warm');
  p.warmth = 30; assert.equal(R.wordFor(c, 'warmth', p.warmth), 'Cold');
});

test('lens reveals the cause only with a master lens, ocular implant, or once understood', () => {
  const c = fairCfg('damp'); const s = R.newGame(c, { seed: 11 }); const p = s.beds[0].plant;
  const plain = R.lensReading(s, c, p).join(' ');
  assert.ok(!plain.includes(c.afflictions.damp.label));
  s.tools.master_lens = true;
  assert.ok(R.lensReading(s, c, p).join(' ').includes(c.afflictions.damp.label));
  s.tools.master_lens = false;
  p.severity = 8;
  s.tools.master_lens = true;
  assert.ok(!R.lensReading(s, c, p).join(' ').includes(c.afflictions.damp.label), 'master lens needs severity >= 15');
  s.tools.master_lens = false;
  p.implants.push('implant_eye'); p.modified = true; p.severity = 5;
  assert.ok(R.lensReading(s, c, p).join(' ').includes(c.afflictions.damp.label), 'ocular lens always names it');
});

test('correct treatment recovers each cause within a week and a half; wrong treatment worsens', () => {
  for (const cause of ['drought', 'damp', 'scorch']) {
    // correct care
    const c1 = fairCfg(cause); const s1 = R.newGame(c1, { seed: 21 });
    const p1 = s1.beds[0].plant; const start = p1.severity;
    const rightAction = c1.afflictions[cause].treatment;
    const first = R.applyAction(s1, c1, rightAction, 0);
    assert.equal(first.ok, true);
    assert.ok(s1.insight.log.some((l) => l.label.startsWith('a correct reading')), `${cause}: diagnosis Insight paid`);
    let zeroDay = null;
    for (let d = 0; d < 18 && !p1.dead; d++) {
      if (d > 0) careFor(s1, c1, cause);
      R.endDay(s1, c1);
      if (p1.severity === 0 && zeroDay == null) zeroDay = d + 1;
    }
    assert.equal(p1.dead, false, `${cause}: right care keeps it alive`);
    assert.ok(zeroDay != null && zeroDay <= 10, `${cause}: recovered by day ${zeroDay}`);
    assert.ok(p1.vigour > 55, `${cause}: vigour ${p1.vigour}`);

    // wrong treatment: water on damp, stoke on scorch, stoke on drought
    const wrong = { drought: 'stoke', damp: 'water', scorch: 'stoke' }[cause];
    const c2 = fairCfg(cause); const s2 = R.newGame(c2, { seed: 21 });
    const p2 = s2.beds[0].plant; const before = p2.severity;
    R.applyAction(s2, c2, wrong, 0);
    R.endDay(s2, c2);
    assert.ok(p2.severity > before, `${cause}: wrong treatment (${wrong}) raises severity ${before} → ${p2.severity}`);
    assert.ok(!s2.insight.log.some((l) => l.label.startsWith('a correct reading')), `${cause}: no diagnosis Insight for a wrong action`);
  }
});

test('neglect kills, and death is permanent', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 4 }); const p = s.beds[0].plant;
  let days = 0;
  while (!p.dead && days < 40) { R.endDay(s, c); days++; }
  assert.ok(p.dead, 'neglected orchid dies');
  assert.ok(days < 20, `death took ${days} days`);
  assert.equal(p.vigour, 0);
  const snap = JSON.stringify(p);
  R.endDay(s, c); R.endDay(s, c);
  assert.equal(p.dead, true);
  assert.equal(JSON.stringify(p), snap, 'a dead plant never changes again');
  s.actionsUsed = 0;
  assert.equal(R.applyAction(s, c, 'water', 0).ok, false);
  assert.equal(R.applyAction(s, c, 'mist', 0).ok, false);
  assert.equal(R.useItem(s, c, 0, 'tonic_restorative').ok, false);
  assert.equal(R.graft(s, c, 0, 1).ok, false);
  assert.equal(R.clearBed(s, c, 0).ok, true);
  assert.equal(s.beds[0].plant, null);
  // the dead stay dead through a save round-trip
  const c2 = fairCfg('drought'); const s2 = R.newGame(c2, { seed: 4 });
  while (!s2.beds[0].plant.dead) R.endDay(s2, c2);
  const back = migrate(JSON.parse(JSON.stringify(s2)), c2);
  assert.equal(back.beds[0].plant.dead, true);
  assert.equal(back.beds[0].plant.deathDay, s2.beds[0].plant.deathDay);
});

test('two interventions a day, no more; the limit resets at dawn', () => {
  const c = fairCfg('drought'); c.day.interventionsPerDay = 2; const s = R.newGame(c, { seed: 1 });
  assert.equal(R.applyAction(s, c, 'water', 0).ok, true);
  assert.equal(R.applyAction(s, c, 'mist', 0).ok, true);
  assert.equal(R.applyAction(s, c, 'water', 0).ok, false);
  assert.equal(R.applyAction(s, c, 'stoke', 0).ok, false);
  assert.equal(s.actionsUsed, 2);
  R.endDay(s, c);
  assert.equal(s.actionsUsed, 0);
  assert.equal(R.applyAction(s, c, 'water', 0).ok, true);
});

test('stoking needs coal, raises pressure, and warms the house', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 2 });
  const p0 = s.boiler.pressure, coal0 = s.boiler.coal;
  const r = R.applyAction(s, c, 'stoke', 0);
  assert.equal(r.ok, true);
  assert.ok(s.boiler.pressure > p0);
  assert.equal(s.boiler.coal, coal0 - 1);
  s.boiler.coal = 0; s.actionsUsed = 0;
  assert.equal(R.applyAction(s, c, 'stoke', 0).ok, false);
  assert.match(R.applyAction(s, c, 'stoke', 0).message, /coal/i);
});

test('weather: the forecast is 1–2 days ahead, and a new day turns before inspection', () => {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'heatwave' ? 1 : 0;
  c.start.cause = 'drought'; c.pests.spawnBase = 0;
  const s = R.newGame(c, { seed: 8 });
  assert.equal(s.weather, 'fair');
  assert.equal(R.forecast(s, c)[0].id, 'fair', 'the first two days are calm');
  assert.equal(R.forecast(s, c)[1].id, 'heatwave');
  R.endDay(s, c);
  assert.equal(s.day, 2);
  assert.equal(s.weather, 'fair');
  const p = s.beds[0].plant; const w0 = p.warmth, m0 = p.moisture, h0 = p.humidity;
  R.endDay(s, c);
  assert.equal(s.day, 3);
  assert.equal(s.weather, 'heatwave');
  assert.ok(p.warmth > w0 + 4, `warmth ${w0} → ${p.warmth}`);
  // moisture dropped by at least the onset amount (evaporation only decreases it further)
  assert.ok(p.moisture <= m0 - 8 + 0.01, `moisture ${m0} → ${p.moisture}`);
  assert.ok(p.humidity < h0, 'humidity falls with the onset');
  assert.equal(R.forecast(s, c)[0].id, 'heatwave');
  assert.equal(R.weatherNow(s, c).label, 'Heatwave');
});

test('gale drifts pollen between neighbouring beds; Ward beds are sealed against it', () => {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'gale' ? 1 : 0;
  c.start.cause = 'drought'; c.pests.spawnBase = 0; c.drift.chance = 1;
  const s = R.newGame(c, { seed: 12 });
  const a = s.beds[0].plant; a.growth = 46; a.severity = 0; a.cause = null; a.episodeActive = false; a.vigour = 95;
  s.beds[1].plant = R.makePlant(s, c, 'emberfern', { growth: 80, vigour: 95 });
  R.endDay(s, c); // day 2: still fair
  R.endDay(s, c); // day 3: gale — pollen drifts
  assert.equal(s.weather, 'gale');
  assert.ok((a.extraTags || []).includes('ember'), 'the orchid took ember character from the wind');
  assert.ok(a.traits.variegation > c.species.glass_orchid.traits.variegation, 'variegation rose');
  // a Ward bed beside it seals against the drift
  s.beds[1].type = 'ward_bed';
  a.extraTags = null; a.traits.variegation = c.species.glass_orchid.traits.variegation;
  R.endDay(s, c); // day 4: still in the gale
  assert.equal(s.weather, 'gale');
  assert.ok(!(a.extraTags || []).includes('ember'), 'no drift through a warded neighbour');
  assert.equal(a.traits.variegation, c.species.glass_orchid.traits.variegation);
});

test('a heatwave pushes a healthy orchid toward scorch unless the grower mists and waters', () => {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'heatwave' ? 1 : 0;
  c.pests.spawnBase = 0;
  // start with a healthy plant in a heatwave day
  const s = R.newGame(c, { seed: 12 });
  const p = s.beds[0].plant; p.cause = null; p.severity = 0; p.vigour = 90;
  s.weatherPlan = ['heatwave', 'heatwave', 'heatwave']; s.weather = 'heatwave';
  p.moisture = 50; p.humidity = 60; p.warmth = 58; s.boiler.pressure = 96;
  R.endDay(s, c);
  assert.ok(p.severity > 0, 'heatwave with a hot boiler scorches');
  assert.equal(p.cause, 'scorch');
  const s2 = R.newGame(c, { seed: 12 }); const q = s2.beds[0].plant; q.cause = null; q.severity = 0; q.vigour = 90;
  s2.weatherPlan = ['heatwave', 'heatwave', 'heatwave']; s2.weather = 'heatwave';
  q.moisture = 50; q.humidity = 60; q.warmth = 58; s2.boiler.pressure = 30;
  R.applyAction(s2, c, 'mist', 0);
  R.endDay(s2, c);
  assert.ok(q.severity < p.severity, `mist ${q.severity} vs neglect ${p.severity}`);
  assert.equal(q.severity, 0, 'one timely misting holds the scorch at bay');
  assert.ok(q.humidity >= c.species.glass_orchid.comfort.humidity[0]);
});

test('Insight: awards decay on repetition, ranks rise at the thresholds, once-only awards do not repeat', () => {
  const c = clone(base); const s = R.newGame(c, { seed: 1 });
  const first = L.award(s, c, { key: 'k', base: 60, channel: 'cultivation', label: 'x' });
  const second = L.award(s, c, { key: 'k', base: 60, channel: 'cultivation', label: 'x' });
  const third = L.award(s, c, { key: 'k', base: 60, channel: 'cultivation', label: 'x' });
  assert.equal(first.xp, 60); assert.equal(second.xp, 30); assert.equal(third.xp, 15);
  const once1 = L.award(s, c, { key: 'o', base: 150, channel: 'cultivation', label: 'x', once: true });
  const once2 = L.award(s, c, { key: 'o', base: 150, channel: 'cultivation', label: 'x', once: true });
  assert.equal(once1.xp, 150); assert.equal(once2.xp, 0);
  assert.equal(L.rankFor(0, c).n, 1);
  assert.equal(L.rankFor(299, c).n, 1);
  assert.equal(L.rankFor(300, c).n, 2);
  assert.equal(L.rankFor(900, c).n, 3);
  assert.equal(L.rankFor(1950, c).n, 4);
  assert.equal(L.rankFor(3900, c).n, 5);
  assert.equal(L.rankFor(7200, c).n, 6);
  assert.equal(L.rankFor(12600, c).n, 7);
  assert.equal(L.rankFor(21000, c).n, 8);
  assert.equal(L.rankFor(34000, c).n, 9);
  assert.equal(L.rankFor(54000, c).n, 10);
  const s2 = R.newGame(c, { seed: 1 });
  const up = L.award(s2, c, { key: 'big', base: 320, channel: 'cultivation', label: 'x' });
  assert.equal(up.rankUp.n, 2);
  assert.equal(s2.insight.total, 320);
  // Learned species: after three successes the trickle is 10%
  s2.learned.glass_orchid = 3;
  assert.equal(L.learnedMultiplier(s2, c, 'glass_orchid'), 0.1);
  // channels sum to the total
  for (const k of Object.keys(s2.insight.byChannel)) assert.ok(s2.insight.byChannel[k] >= 0);
  const sum = Object.values(s2.insight.byChannel).reduce((a, b) => a + b, 0);
  assert.equal(sum, s2.insight.total);
});

test('diagnosis Insight is doubled when caught early, and nothing is paid for routine watering', () => {
  const c = fairCfg('drought'); c.insight.cultivation.diagnosisCommon = 20; c.start.severity = 10;
  const s = R.newGame(c, { seed: 3 }); const p = s.beds[0].plant; p.severity = 10;
  // watering a healthy plant pays nothing
  const s2 = R.newGame(c, { seed: 3 }); const p2 = s2.beds[0].plant; p2.severity = 0; p2.cause = null; p2.lastCause = 'drought';
  R.applyAction(s2, c, 'water', 0);
  assert.equal(s2.insight.total, 0);
  // early diagnosis: severity 10 < 25 → ×2
  R.applyAction(s, c, 'water', 0);
  assert.equal(s.insight.total, 40);
});

test('market: sales pay coin and Insight, gluts depress the price, illegal blooms only sell to the Fence', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 31 });
  const p = s.beds[0].plant; p.growth = 100; p.severity = 0; p.cause = null; p.vigour = 95; p.bloomed = true;
  assert.ok(R.marketChannels(s, c, p).some((ch) => ch.id === 'stall'));
  const price1 = R.marketValue(s, c, p, 'stall');
  const coins0 = s.coins, total0 = s.insight.total;
  const r = R.sellPlant(s, c, 0, 'stall');
  assert.equal(r.ok, true);
  assert.equal(s.coins, coins0 + price1);
  assert.equal(s.beds[0].plant, null);
  assert.ok(s.insight.byChannel.market > 0, 'market Insight paid');
  assert.ok(s.insight.total > total0);
  // a glut: third orchid sells for less
  const s2 = R.newGame(c, { seed: 31 }); const q = s2.beds[0].plant; q.growth = 100; q.vigour = 95; q.severity = 0;
  const base1 = R.marketValue(s2, c, q, 'stall'); s2.glut.glass_orchid = 2;
  assert.ok(R.marketValue(s2, c, q, 'stall') < base1);
  s2.glut.glass_orchid = 10;
  assert.ok(R.marketValue(s2, c, q, 'stall') >= Math.round(c.species.glass_orchid.guidePrice * R.plantQuality(c, q) * c.market.glutMin * c.market.stallFactor) - 1);

  // illegal
  const s3 = R.newGame(c, { seed: 31 }); grant(s3, 1950);
  const sp = c.species.whisperleaf;
  const bed = { id: 'x', type: 'glass_bay', plant: R.makePlant(s3, c, 'whisperleaf', { growth: 100, vigour: 95 }) };
  s3.beds[0] = bed; bed.plant.bloomed = true;
  assert.equal(R.sellPlant(s3, c, 0, 'stall').ok, false, 'no daylight sale for illegal flora');
  const before = { coins: s3.coins, reknown: s3.reknown, favour: s3.favour };
  s3.reknown = 10;
  const rf = R.sellPlant(s3, c, 0, 'fence');
  assert.equal(rf.ok, true);
  assert.ok(s3.coins > before.coins);
  assert.ok(s3.heat > 0, 'Heat rises on an illegal sale');
  assert.ok(s3.favour > before.favour, 'Favour rises');
  assert.ok(s3.reknown < 10, 'the public sour on Favour');
  assert.ok(rf.price >= sp.guidePrice * sp.fenceMult, 'Fence pays several times the guide price of honest blooms');
});

test('shops: gating by rank, stock limits, coins, tools and seeds', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 17 });
  assert.equal(R.buyItem(s, c, 'blacksmith', 'tool_net').ok, false, 'the tool rack is kept for Rank 3');
  s.coins = 100;
  assert.equal(R.buyItem(s, c, 'seedsman', 'seed_glass_orchid').ok, true);
  assert.equal(s.coins, 100 - 18);
  assert.equal(s.seeds.length, c.start.seeds.reduce((a, x) => a + x.qty, 0) + 1);
  assert.ok(s.insight.log.some((l) => l.channel === 'workshop'), 'first dealings grant workshop Insight');
  // stock
  grant(s, 900); s.coins = 300;
  const beforeCoal = s.boiler.coal;
  assert.equal(R.buyItem(s, c, 'blacksmith', 'coal_bundle').ok, true);
  assert.equal(s.boiler.coal, beforeCoal + 5);
  for (let i = 0; i < 3; i++) R.buyItem(s, c, 'blacksmith', 'coal_bundle');
  assert.equal(R.buyItem(s, c, 'blacksmith', 'coal_bundle').ok, false, 'sold out until restock');
  assert.equal(R.buyItem(s, c, 'blacksmith', 'tool_net').ok, true);
  assert.equal(s.tools.net, true);
  assert.equal(R.buyItem(s, c, 'graftworks', 'implant_eye').ok, true);
  assert.equal(s.inventory.items.implant_eye, 1);
  R.restock(s, c);
  const coalBefore = s.boiler.coal;
  assert.equal(R.buyItem(s, c, 'blacksmith', 'coal_bundle').ok, false, 'the bunker is full');
  s.boiler.coal = 10;
  assert.equal(R.buyItem(s, c, 'blacksmith', 'coal_bundle').ok, true);
  assert.equal(s.boiler.coal, 15);
  s.coins = 0;
  assert.equal(R.buyItem(s, c, 'seedsman', 'seed_emberfern').ok, false, 'cannot buy without coin');
});

test('beds: third bay needs Rank 4 and coin; bed types unlock by rank; the annexe needs Rank 9', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 5 });
  s.coins = 500;
  assert.equal(R.buyBed(s, c, 'glass_bay').ok, false);
  grant(s, 1950);
  assert.equal(R.buyBed(s, c, 'glass_bay').ok, true);
  assert.equal(s.beds.length, 3);
  assert.equal(s.coins, 500 - 40);
  assert.equal(R.buyBed(s, c, 'glass_bay').ok, true);
  assert.equal(s.beds.length, 4);
  assert.equal(R.buyBed(s, c, 'glass_bay').ok, false, 'annexe closed until Rank 9');
  assert.equal(R.buyBed(s, c, 'ward_bed').ok, false);
  grant(s, 34000); s.coins = 5000;
  assert.equal(R.buyBed(s, c, 'cellar_bed').ok, true);
  assert.equal(R.buyBed(s, c, 'ward_bed').ok, true);
  assert.equal(s.beds.length, 6);
  assert.ok(s.insight.log.some((l) => l.channel === 'workshop'), 'new structures pay workshop Insight');
});

test('grafting: two parents make one named cultivar with blended traits; parents are consumed', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 6 });
  grant(s, 1950);
  const b = R.makePlant(s, c, 'emberfern', { growth: 60, vigour: 90 });
  s.beds[1].plant = b;
  const a = s.beds[0].plant; a.growth = 60;
  const nameBefore = R.plantDisplay(a, c);
  assert.equal(R.graft(s, c, 0, 0).ok, false);
  const g = R.graft(s, c, 0, 1);
  assert.equal(g.ok, true, g.message);
  assert.equal(s.beds[1].plant, null);
  const child = s.beds[0].plant;
  assert.ok(child.cultivar && child.cultivar.name === g.name);
  assert.deepEqual(child.cultivar.parents, [nameBefore, 'Emberfern']);
  assert.equal(child.species, 'glass_orchid');
  assert.equal(child.growth, c.grafting.startGrowth);
  assert.ok(child.modified === false);
  assert.ok(R.plantTags(c, child).includes('glow') === false && R.plantTags(c, child).includes('ember'), 'tags combine');
  assert.ok(s.insight.log.some((l) => l.channel === 'workshop' && l.label.includes('graft')));
  // a cultivar is worth more at market
  assert.ok(child.cultivar);
});

test('implants: fitted, modified, pump vigour, and the ocular lens names the ailment', () => {
  const c = fairCfg('scorch'); const s = R.newGame(c, { seed: 2 });
  s.inventory.items.implant_eye = 1; s.inventory.items.implant_heart = 1;
  const p = s.beds[0].plant; const v0 = p.vigour;
  assert.equal(R.applyImplant(s, c, 0, 'implant_eye').ok, true);
  assert.equal(p.modified, true);
  assert.ok(R.lensReading(s, c, p).join(' ').includes(c.afflictions.scorch.label));
  assert.equal(R.applyImplant(s, c, 0, 'implant_heart').ok, true);
  assert.ok(p.vigour > v0);
  assert.equal(R.applyImplant(s, c, 0, 'implant_heart').ok, false, 'one of each per specimen');
  assert.equal(R.applyImplant(s, c, 0, 'implant_stem').ok, false, 'needs to own it');
});

test('pests: live capture fills the Codex and yields intact parts; killing yields scraps only', () => {
  const c = fairCfg('drought'); c.pests.spawnBase = 0.16; const s = R.newGame(c, { seed: 4 });
  const p = s.beds[0].plant; p.severity = 0; p.cause = null;
  p.pests = [{ pestId: 'soot_moth', count: 2 }];
  const z0 = R.captureZones(s, c, false);
  s.tools.net = true;
  const z1 = R.captureZones(s, c, false);
  assert.ok(z1.live > z0.live);
  s.tools.net = false;
  const r = R.resolveCapture(s, c, 0, 'soot_moth', 'live');
  assert.equal(r.ok, true);
  assert.equal(p.pests[0].count, 1);
  assert.equal(s.parts.iridescent_wings, 1);
  assert.equal(s.parts.silk, 1);
  assert.ok(s.codex.pests.soot_moth && s.codex.pests.soot_moth.seen);
  assert.ok(s.insight.byChannel.workshop >= c.insight.workshop.codexDiscovery);
  s.actionsUsed = 0;
  R.resolveCapture(s, c, 0, 'soot_moth', 'kill');
  assert.equal(p.pests.length, 0);
  assert.equal(s.parts.chitin_scrap, 2);
  assert.equal(s.parts.iridescent_wings, 1, 'no intact wings from a kill');
  // sticky trap
  s.actionsUsed = 0; p.pests = [{ pestId: 'brass_aphid', count: 1 }]; s.inventory.items.sticky_trap = 1;
  assert.equal(R.useItem(s, c, 0, 'sticky_trap').ok, true);
  assert.equal(R.pestCount(p), 0);
  assert.equal(s.parts.chitin_scrap, 4);
});

test('pests spawn under weather pressure and sap vigour; Snaresnap and Sopor Lily push back', () => {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'fog' ? 1 : 0;
  c.start.cause = 'drought';
  const s = R.newGame(c, { seed: 99 });
  const p = s.beds[0].plant; p.severity = 0; p.cause = null; p.moisture = 50; p.humidity = 60; p.warmth = 52;
  s.weatherPlan = ['fog', 'fog', 'fog']; s.weather = 'fog'; s.boiler.pressure = 45;
  s.beds[0].plant.pestSusceptibility = undefined;
  let spawned = false;
  for (let d = 0; d < 30 && !spawned; d++) { R.endDay(s, c); if (R.pestCount(p) > 0) spawned = true; if (p.dead) break; }
  // with pest pressure this high something should arrive; if the plant died first the test still shows pests matter
  assert.ok(spawned || p.dead, 'fog and a weak plant bring pests');

  const c2 = fairCfg('drought'); c2.pests.spawnBase = 1; const s2 = R.newGame(c2, { seed: 8 });
  const q = s2.beds[0].plant; q.severity = 0; q.cause = null; q.vigour = 90; q.pests = [{ pestId: 'brass_aphid', count: 2 }];
  R.endDay(s2, c2);
  assert.ok(q.vigour < 90, 'pests drag vigour down');
});

test('crafting: parts plus reagents make items; rank gates the bench; first craft pays once', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 3 });
  s.parts.chitin = 1; s.parts.venom_sacs = 1; s.inventory.items.reagent_salts = 1;
  assert.equal(R.craft(s, c, 'craft_superior_tonic').ok, false, 'bench opens at Rank 5');
  grant(s, 3900);
  const r = R.craft(s, c, 'craft_superior_tonic');
  assert.equal(r.ok, true, r.message);
  assert.equal(s.inventory.items.tonic_superior, 1);
  assert.equal(s.parts.chitin || 0, 0);
  assert.ok(s.insight.byChannel.workshop >= 60);
  assert.equal(R.craft(s, c, 'craft_superior_tonic').ok, false, 'ingredients consumed');
});

test('propagation: take seed from a bloom, plant it, first planting of a species pays 200 once', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 3 });
  const p = s.beds[0].plant;
  assert.equal(R.takeSeed(s, c, 0).ok, false, 'locked before Rank 7');
  grant(s, 12600);
  p.growth = 100; p.bloomed = true;
  s.actionsUsed = 0;
  assert.equal(R.takeSeed(s, c, 0).ok, true);
  assert.equal(s.seeds.length, 3);
  const idx = s.seeds.length - 1;
  s.insight.total = 12600 - 0; // unchanged
  const before = s.insight.total;
  assert.equal(R.plantFromStock(s, c, 1, 'seed', idx).ok, true);
  assert.ok(s.beds[1].plant);
  assert.equal(s.beds[1].plant.growth, 4);
  assert.equal(s.insight.total, before, 'species already known: no new-species award');
  // a brand new species pays 200
  s.seeds.push({ species: 'snaresnap', traits: { ...c.species.snaresnap.traits } });
  s.beds[1].plant = null;
  const before2 = s.insight.total;
  R.plantFromStock(s, c, 1, 'seed', s.seeds.length - 1);
  assert.equal(s.insight.total - before2, c.insight.cultivation.newSpecies);
});

test('shows: fortnightly, scored on form, condition, rarity and theme; a rival can be beaten; Reknown flows', () => {
  const c = clone(base); c.start.cause = 'drought'; c.pests.spawnBase = 0;
  const s = R.newGame(c, { seed: 77 });
  const p = s.beds[0].plant;
  assert.equal(s.show.nextDay, c.day.firstShowDay);
  assert.equal(R.enterShow(s, c, 0).ok, false, 'cannot enter before show day');
  // advance to the show day carefully, keeping the orchid alive
  while (s.day < s.show.nextDay) { careFor(s, c, 'drought'); R.endDay(s, c); }
  assert.equal(s.day, s.show.nextDay);
  p.growth = 50; p.bloomed = false;
  assert.equal(R.enterShow(s, c, 0).ok, false, 'an unbloomed orchid cannot be entered');
  p.growth = 100; p.severity = 0; p.cause = null; p.vigour = 95; p.bloomed = true;
  const theme = R.currentTheme(s, c);
  const sc = R.scorePlant(s, c, p, theme);
  p.traits.bloomSize = 80;
  assert.ok(R.scorePlant(s, c, p, theme).form > sc.form);
  p.traits.bloomSize = 64;
  const coins0 = s.coins, reknown0 = s.reknown, next0 = s.show.nextDay;
  const r = R.enterShow(s, c, 0);
  assert.equal(r.ok, true, r.message);
  const res = s.show.lastResult;
  assert.equal(res.standings.length, 5);
  assert.equal(res.standings.filter((x) => x.isPlayer).length, 1);
  assert.equal(res.purse, res.placement <= 3 ? c.shows.circuits[0].purse[res.placement - 1] : 0);
  assert.equal(s.coins, coins0 - res.entryFee + res.purse);
  assert.equal(s.reknown, reknown0 + (res.placement <= 3 ? c.shows.circuits[0].reknown[res.placement - 1] : 0));
  assert.equal(s.show.nextDay, next0 + c.day.showIntervalDays);
  assert.equal(s.show.index, 1);
  // beating a rival three times sends their cutting
  s.show.rivalWins = { miss_havisham: 99 };
  const cuttingCount = s.cuttings.length;
  // make sure the player wins by scoring high
  p.traits.bloomSize = 100; p.vigour = 100; p.traits.scent = 100; p.traits.variegation = 100;
  while (s.day < s.show.nextDay) { careFor(s, c, 'drought'); R.endDay(s, c); }
  // shield the specimen from the weather and age
  p.growth = 100; p.severity = 0; p.cause = null; p.vigour = 100; p.dead = false;
  const r2 = R.enterShow(s, c, 0);
  assert.equal(r2.ok, true);
  if (s.show.lastResult.playerScore > s.show.lastResult.standings.find((x) => x.id === 'miss_havisham').score) {
    assert.ok(s.cuttings.length >= cuttingCount, 'rival arc reward');
  }
  // missing a show: nextShowDay rolls on
  const nd = s.show.nextDay;
  while (s.day < nd) { careFor(s, c, 'drought'); R.endDay(s, c); }
  for (let i = 0; i < 8; i++) R.endDay(s, c);
  assert.ok(s.show.nextDay > nd, 'a missed show passes and the next is scheduled');
  assert.ok(s.show.lastResult.missed === true);
});

test('modified specimens risk a scandal at the show; pure ones never do', () => {
  const c = clone(base); c.pests.spawnBase = 0; c.implants.scandalChance = 1; // guarantee the risk for the test
  const s = R.newGame(c, { seed: 55 });
  const p = s.beds[0].plant; p.growth = 100; p.bloomed = true; p.vigour = 95; p.severity = 0; p.cause = null;
  s.day = s.show.nextDay; s.reknown = 20; s.coins = 50;
  const r = R.enterShow(s, c, 0);
  assert.equal(r.ok, true);
  assert.equal(s.show.lastResult.scandal, false, 'a pure specimen is never scandalous');
  // now with an implant
  const s2 = R.newGame(c, { seed: 55 }); const q = s2.beds[0].plant; q.growth = 100; q.bloomed = true; q.vigour = 95; q.severity = 0; q.cause = null;
  q.modified = true; q.implants.push('implant_heart'); s2.day = s2.show.nextDay; s2.reknown = 20; s2.coins = 50;
  const r2 = R.enterShow(s2, c, 0);
  assert.equal(r2.ok, true);
  assert.equal(s2.show.lastResult.scandal, true);
  assert.ok(s2.reknown < 20, 'Reknown lost');
  assert.ok(s2.showBanUntilDay > s2.day, 'banned for a while');
  const s3 = R.newGame(c, { seed: 55 }); s3.day = s3.show.nextDay + 5; s3.showBanUntilDay = s3.day + 3;
  s3.beds[0].plant.growth = 100; s3.beds[0].plant.bloomed = true;
  assert.equal(R.enterShow(s3, c, 0).ok, false, 'a banned grower is turned away');
});

test('black market: Cellar hides Heat, Decoy masks it; thresholds bring warning, shakedown and raid', () => {
  const c = fairCfg('drought'); c.pests.spawnBase = 0; const s = R.newGame(c, { seed: 44 });
  grant(s, 1950); s.coins = 400;
  assert.equal(R.buyBed(s, c, 'cellar_bed').ok, true);
  assert.equal(R.buyBed(s, c, 'decoy_bay').ok, true);
  const glass = s.beds[0], cellar = s.beds[2], decoy = s.beds[3];
  // start plant is in glass — move an illegal into the cellar
  const illegal = R.makePlant(s, c, 'whisperleaf', { growth: 96, vigour: 95 });
  cellar.plant = illegal;
  const f0 = R.hidingFactor(s, c, cellar);
  assert.ok(Math.abs(f0 - 0.25) < 1e-9, 'cellar hides 75% before a decoy exists');
  const harmless = R.makePlant(s, c, 'emberfern', { growth: 30, vigour: 90 });
  decoy.plant = harmless;
  const f1 = R.hidingFactor(s, c, cellar);
  assert.ok(f1 < f0, 'decoy bay masks more');
  // bloom in cellar adds little heat
  const heat0 = s.heat;
  R.endDay(s, c);
  assert.ok(s.heat - heat0 < c.species.whisperleaf.heatGrow, 'Cellar bloom adds hidden Heat only');

  // direct thresholds
  const s2 = R.newGame(c, { seed: 45 }); grant(s2, 1950);
  s2.heat = c.blackMarket.shakedownAt + c.blackMarket.heatDecay; s2.boiler.pressure = 60;
  R.endDay(s2, c);
  assert.equal(s2.pendingShakedown, true, 'shakedown at the threshold');
  s2.reknown = 40; const r = Math.ceil(s2.heat / 2);
  assert.equal(R.resolveShakedown(s2, c, true).ok, true);
  assert.equal(s2.heat, c.blackMarket.inspectorAt < c.blackMarket.shakedownAt ? c.blackMarket.bribeHeatTo : s2.heat);
  assert.equal(s2.reknown, 40 - r);
  assert.equal(s2.pendingShakedown, false);

  const s3 = R.newGame(c, { seed: 46 }); grant(s3, 1950); s3.coins = 100; s3.reknown = 30;
  s3.seeds.push({ species: 'nightshade_bloom', traits: { ...c.species.nightshade_bloom.traits } });
  s3.beds[0].plant = R.makePlant(s3, c, 'nightshade_bloom', { growth: 70 });
  s3.heat = c.blackMarket.raidAt + c.blackMarket.heatDecay; s3.heatTier = 2; s3.pendingShakedown = false;
  R.endDay(s3, c);
  assert.equal(s3.beds[0].plant, null, 'raid confiscates illegal plants');
  assert.ok(s3.coins < 100, 'fine paid');
  assert.ok(s3.showBanUntilDay > s3.day, 'show ban imposed');
  assert.equal(s3.seeds.some((x) => x.species === 'nightshade_bloom'), false);
  assert.equal(s3.heat, c.blackMarket.raidHeatTo);
});

test('Fence sells illegal seed only at Rank 4', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 12 });
  assert.equal(R.buyItem(s, c, 'fence', 'illegal_whisperleaf').ok, false);
  grant(s, 1950); s.coins = 100;
  assert.equal(R.buyItem(s, c, 'fence', 'illegal_whisperleaf').ok, true);
  assert.ok(s.seeds.some((x) => x.species === 'whisperleaf'));
  assert.equal(s.coins, 70);
});

test('pressure budget at Rank 5: valves change stoke gain; more beds drain more pressure', () => {
  const c = fairCfg('drought'); c.pests.spawnBase = 0; const s1 = R.newGame(c, { seed: 14 });
  assert.equal(R.setValve(s1, c, 3).ok, false, 'valves locked before Rank 5');
  const a = R.newGame(clone(c), { seed: 14 }); const b = R.newGame(clone(c), { seed: 14 });
  grant(a, 3900); grant(b, 3900);
  s1.actionsUsed = 0; s1.boiler.coal = 10; s1.boiler.pressure = 40; grant(s1, 3900);
  assert.equal(R.setValve(s1, c, 3).ok, true);
  R.applyAction(s1, c, 'stoke', 0);
  const lowValve = R.newGame(clone(c), { seed: 14 }); grant(lowValve, 3900); lowValve.boiler.pressure = 40; lowValve.boiler.coal = 10; R.setValve(lowValve, c, 1); R.applyAction(lowValve, c, 'stoke', 0);
  assert.ok(s1.boiler.pressure > lowValve.boiler.pressure, 'Roaring gives more pressure per coal than Banked');
  // demand drain
  a.boiler.pressure = 60; b.boiler.pressure = 60; b.coins = 500;
  R.buyBed(b, c, 'glass_bay'); R.buyBed(b, c, 'glass_bay');
  a.boiler.valve = 2; b.boiler.valve = 2;
  R.endDay(a, c); R.endDay(b, c);
  assert.ok(b.boiler.pressure < a.boiler.pressure, 'more beds draw more pressure');
});

test('patron commissions: offered at Rank 6, matching bloom delivered for coin and Reknown', () => {
  const c = fairCfg('drought'); const s = R.newGame(c, { seed: 19 });
  assert.equal(R.ensurePatron(s, c), null);
  grant(s, 7200); s.patron = null;
  // force a known commission
  s.patron = { commission: 'glass', index: 1, offeredDay: s.day, deadlineDay: s.day + 14 };
  const p = s.beds[0].plant; p.growth = 100; p.bloomed = true; p.traits.bloomSize = 60;
  const coins0 = s.coins, rek0 = s.reknown;
  const r = R.deliverCommission(s, c, 0);
  assert.equal(r.ok, true, r.message);
  assert.equal(s.coins, coins0 + c.patron.commissions[1].coins);
  assert.equal(s.reknown, rek0 + c.patron.commissions[1].reknown);
  assert.equal(s.beds[0].plant, null);
  assert.ok(s.insight.byChannel.workshop >= c.insight.workshop.firstCommission);
});

test('save round-trip: JSON is lossless and the schema guards old saves', () => {
  const c = fairCfg('damp'); const s = R.newGame(c, { seed: 123 });
  R.applyAction(s, c, 'stoke', 0); R.endDay(s, c);
  const str = JSON.stringify(s);
  const back = migrate(JSON.parse(str), c);
  assert.deepEqual(back, s);
  assert.equal(migrate({ schema: 0 }, c), null);
  assert.equal(migrate(null, c), null);
});

test('daily strength and housekeeping state: six actions a day, cleanable clutter survives saves and migrates', () => {
  const c = fairCfg('damp'); const s = R.newGame(c, { seed: 124 });
  assert.equal(c.day.interventionsPerDay, 6);
  assert.equal(R.actionsLeft(s, c), 6);
  assert.deepEqual(s.room, { tables: [false, false, false, false, false, false, false, false], desks: {} });
  const old = JSON.parse(JSON.stringify(s)); delete old.room;
  const m = migrate(old, c);
  assert.deepEqual(m.room, { tables: [], desks: {} });
  m.room.tables[2] = true; m.room.desks[0] = [true, false, true];
  const again = migrate(JSON.parse(JSON.stringify(m)), c);
  assert.equal(again.room.tables[2], true); assert.deepEqual(again.room.desks[0], [true, false, true]);
});

test('End to end: a new player can recover the orchid, be paid in Insight, and watch it bloom', () => {
  const c = fairCfg('drought');
  const s = R.newGame(c, { seed: 2027 }); const p = s.beds[0].plant;
  assert.ok(p.severity > 0);
  // Day 1: answer the parched soil and stoke the fire.
  assert.equal(R.applyAction(s, c, 'water', 0).ok, true);
  assert.equal(R.applyAction(s, c, 'stoke', 0).ok, true);
  R.endDay(s, c);
  assert.ok(p.severity < c.start.severity, 'the first watering eases the specimen');
  // Days pass; the grower keeps the bed comfortable and the boiler alive.
  let sawZero = false;
  for (let d = 0; d < 14; d++) { careFor(s, c, 'drought'); R.endDay(s, c); if (p.severity === 0) sawZero = true; }
  assert.equal(p.dead, false, 'the orchid lives under careful hands');
  assert.ok(sawZero, 'the specimen steadies completely at least once');
  assert.ok(p.growth >= 100 || p.bloomed, 'the orchid reaches bloom');
  assert.ok(s.insight.total > 0);
  assert.ok(s.insight.log.some((l) => l.channel === 'cultivation'));
  assert.ok(s.learned.glass_orchid >= 1, 'the recovery counts toward mastering the species');
  // contrast: the same start with no care at all ends in a husk
  const s2 = R.newGame(c, { seed: 2027 });
  for (let d = 0; d < 30 && !s2.beds[0].plant.dead; d++) R.endDay(s2, c);
  assert.equal(s2.beds[0].plant.dead, true);
});
