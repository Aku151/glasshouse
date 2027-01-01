// Tool-desk logic: which tools are available, what each does to each target,
// and that every action goes through the existing rules.js functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import { toolSpecs, toolActionFor, performToolAction, bottlePositions } from '../src/tool-logic.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(here, '..', 'config.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function stillCfg() {
  const c = clone(base);
  for (const [id, w] of Object.entries(c.weather.types)) w.weight = id === 'fair' ? 1 : 0;
  c.start.cause = 'drought'; c.pests.spawnBase = 0;
  return c;
}
function fresh(seed = 501) {
  const c = stillCfg(), s = R.newGame(c, { seed });
  const p = s.beds[0].plant, sp = c.species.glass_orchid;
  p.moisture = 50; p.humidity = 62; p.warmth = 54; p.severity = 0; p.cause = null; p.episodeActive = false; p.vigour = 88; p.pests = [];
  return { c, s, p };
}
const spec = (list, id) => list.find((t) => t.id === id);
const target = (over) => ({ kind: 'target', baseLabel: 'The pot and soil', ...over });

test('the desk lists only sensible tools: care tools always, seed pouch when unlocked, net dim without pests, bottles from stock', () => {
  const { c, s, p } = fresh();
  let tools = toolSpecs(s, c, 0);
  assert.deepEqual(tools.map((t) => t.id), ['water', 'mist', 'cutting', 'net'], 'locked seed pouch and empty cabinet are not shown');
  assert.equal(spec(tools, 'water').enabled, true); assert.equal(spec(tools, 'mist').enabled, true);
  assert.equal(spec(tools, 'cutting').enabled, true, 'growth 46 can spare a cutting');
  assert.equal(spec(tools, 'net').enabled, false); assert.match(spec(tools, 'net').reason, /no pests/i);
  for (const t of tools) { assert.ok(Array.isArray(t.anchor) && t.anchor.length === 3); assert.ok(t.r > 0); }

  p.pests = [{ pestId: 'glass_midge', count: 2 }];
  tools = toolSpecs(s, c, 0);
  assert.equal(spec(tools, 'net').enabled, true, 'pests make the net available');

  p.growth = 10; p.pests = [];
  assert.equal(spec(toolSpecs(s, c, 0), 'cutting').enabled, false, 'too young for a cutting');
  assert.match(spec(toolSpecs(s, c, 0), 'cutting').reason, /Too young/);
  p.growth = 46;

  s.actionsUsed = R.dayCapacity(s, c);
  tools = toolSpecs(s, c, 0);
  assert.equal(spec(tools, 'water').enabled, false); assert.match(spec(tools, 'water').reason, /strength is spent/);
  assert.equal(spec(tools, 'cutting').enabled, false);
  s.actionsUsed = 0;

  s.insight.total = 12600; // Master Cultivator: propagation unlocked
  p.growth = 72; p.bloomed = false;
  tools = toolSpecs(s, c, 0);
  assert.equal(spec(tools, 'seed').enabled, false, 'seed pouch is shown but dim before full bloom');
  assert.match(spec(tools, 'seed').reason, /in bloom/);
  p.growth = 100; p.bloomed = true;
  assert.equal(spec(toolSpecs(s, c, 0), 'seed').enabled, true);

  s.inventory.items = { tonic_restorative: 2, sticky_trap: 1, reagent_salts: 3, trinket: 1 };
  tools = toolSpecs(s, c, 0);
  assert.deepEqual(tools.map((t) => t.id).filter((id) => id.startsWith('item:')), ['item:tonic_restorative', 'item:sticky_trap'], 'reagents and trinkets are not plant tools');
  assert.equal(spec(tools, 'item:tonic_restorative').enabled, true);
  assert.equal(spec(tools, 'item:sticky_trap').enabled, false, 'sticky trap cannot be set without a pest');
  p.pests = [{ pestId: 'soot_moth', count: 1 }];
  assert.equal(spec(toolSpecs(s, c, 0), 'item:sticky_trap').enabled, true);
  const spots = bottlePositions(2);
  assert.equal(spots.length, 2); assert.notEqual(spots[0].x, spots[1].x);
  assert.deepEqual(bottlePositions(7).map((x) => x.x).length, 7);
});

test('tool-to-target logic: each tool only does its own existing action, and wrong tool/target pairs are explained', () => {
  const { c, s, p } = fresh(502);
  s.insight.total = 12600; p.growth = 100; p.bloomed = true; p.pests = [{ pestId: 'glass_midge', count: 2 }, { pestId: 'brass_aphid', count: 1 }];
  s.inventory.items = { tonic_restorative: 1, sticky_trap: 1, growth_serum: 1 };
  const tools = toolSpecs(s, c, 0);
  const pot = target({ target: 'pot' }), plant = target({ target: 'plant' }), bloom = target({ target: 'bloom' });
  const pest = target({ target: 'pest', pestId: 'glass_midge', baseLabel: 'Glass Midge cluster' });
  const husk = target({ target: 'husk', baseLabel: 'The dead husk' });

  assert.equal(toolActionFor(spec(tools, 'water'), pot, s, c, 0).kind, 'water');
  assert.equal(toolActionFor(spec(tools, 'mist'), plant, s, c, 0).kind, 'mist');
  assert.equal(toolActionFor(spec(tools, 'cutting'), bloom, s, c, 0).kind, 'cutting');
  assert.equal(toolActionFor(spec(tools, 'seed'), plant, s, c, 0).kind, 'seed');

  // pests: only the net, or a sticky trap, works on a pest cluster
  const netOnPest = toolActionFor(spec(tools, 'net'), pest, s, c, 0);
  assert.equal(netOnPest.ok, true); assert.equal(netOnPest.kind, 'net'); assert.equal(netOnPest.pestId, 'glass_midge');
  const netOnPlant = toolActionFor(spec(tools, 'net'), plant, s, c, 0);
  assert.equal(netOnPlant.ok, true); assert.equal(netOnPlant.pestId, 'glass_midge', 'netting the plant catches the largest cluster');
  assert.equal(toolActionFor(spec(tools, 'water'), pest, s, c, 0).ok, false);
  assert.match(toolActionFor(spec(tools, 'water'), pest, s, c, 0).reason, /pest/i);
  assert.equal(toolActionFor(spec(tools, 'item:tonic_restorative'), pest, s, c, 0).ok, false, 'a tonic is not for pests');
  assert.equal(toolActionFor(spec(tools, 'item:sticky_trap'), pest, s, c, 0).ok, true);

  // a dead husk only accepts the husk trowel
  const waterTool = spec(tools, 'water');
  assert.equal(toolActionFor(waterTool, husk, s, c, 0).ok, false); assert.match(toolActionFor(waterTool, husk, s, c, 0).reason, /dead husk/i);
  assert.equal(toolActionFor({ id: 'clear', kind: 'clear', name: 'Husk trowel', enabled: true }, husk, s, c, 0).kind, 'clear');
  assert.equal(toolActionFor({ id: 'clear', kind: 'clear', name: 'Husk trowel', enabled: true }, plant, s, c, 0).ok, false);

  // a spent day blocks every tool except clearing the dead
  s.actionsUsed = R.dayCapacity(s, c);
  const spent = toolActionFor(waterTool, pot, s, c, 0);
  assert.equal(spent.ok, false); assert.match(spent.reason, /strength is spent/);
  s.actionsUsed = 0;

  // seed before bloom and shears too young give the existing reasons
  const young = fresh(503); young.s.insight.total = 12600; young.p.growth = 50; young.p.bloomed = false;
  const yt = toolSpecs(young.s, young.c, 0);
  assert.equal(toolActionFor(spec(yt, 'seed'), pot, young.s, young.c, 0).ok, false);
  assert.match(toolActionFor(spec(yt, 'seed'), pot, young.s, young.c, 0).reason, /in bloom/);
  assert.equal(toolActionFor(spec(yt, 'cutting'), pot, young.s, young.c, 0).ok, true, 'growth 50 is old enough for a cutting');
  young.p.growth = 10;
  assert.equal(toolActionFor(spec(yt, 'cutting'), pot, young.s, young.c, 0).ok, false);

  // sticky trap is disabled with no pests and fails politely if somehow offered
  const noPest = fresh(504); const trapOnly = { id: 'item:sticky_trap', kind: 'item', itemId: 'sticky_trap', name: 'Sticky Trap', enabled: true };
  assert.equal(toolActionFor(trapOnly, plant, noPest.s, noPest.c, 0).ok, false); assert.match(toolActionFor(trapOnly, plant, noPest.s, noPest.c, 0).reason, /no pest/i);
});

test('picked-up tools call the same rules functions and produce the same results as the panel', () => {
  const { c, s, p } = fresh(505);
  s.insight.total = 12600; p.growth = 100; p.bloomed = true; p.vigour = 88; p.severity = 30; p.cause = 'drought'; p.episodeActive = true;
  s.inventory.items = { tonic_restorative: 1, growth_serum: 1, sticky_trap: 1 };
  p.pests = [{ pestId: 'bell_wasp', count: 2 }];
  const tools = toolSpecs(s, c, 0);

  // watering can -> applyAction water
  const beforeWater = p.moisture; s.actionsUsed = 0;
  assert.equal(performToolAction(toolActionFor(spec(tools, 'water'), target({ target: 'pot' }), s, c, 0), s, c, 0).ok, true);
  assert.ok(p.moisture > beforeWater); assert.equal(s.actionsUsed, 1);

  // mister -> applyAction mist
  const beforeHum = p.humidity; s.actionsUsed = 0;
  assert.equal(performToolAction(toolActionFor(spec(tools, 'mist'), target({ target: 'plant' }), s, c, 0), s, c, 0).ok, true);
  assert.ok(p.humidity > beforeHum); assert.equal(s.actionsUsed, 1);

  // shears -> takeCutting
  const cuts = s.cuttings.length; s.actionsUsed = 0;
  assert.equal(performToolAction(toolActionFor(spec(tools, 'cutting'), target({ target: 'plant' }), s, c, 0), s, c, 0).ok, true);
  assert.equal(s.cuttings.length, cuts + 1); assert.equal(s.actionsUsed, 1);

  // seed pouch -> takeSeed
  const seeds = s.seeds.length; s.actionsUsed = 0;
  assert.equal(performToolAction(toolActionFor(spec(tools, 'seed'), target({ target: 'bloom' }), s, c, 0), s, c, 0).ok, true);
  assert.equal(s.seeds.length, seeds + 1); assert.equal(s.actionsUsed, 1);

  // cabinet bottle -> useItem
  const sev = p.severity, vig = p.vigour; s.actionsUsed = 0;
  assert.equal(performToolAction(toolActionFor(spec(tools, 'item:tonic_restorative'), target({ target: 'plant' }), s, c, 0), s, c, 0).ok, true);
  assert.ok(p.severity < sev); assert.ok(p.vigour > vig); assert.equal(s.inventory.items.tonic_restorative, 0); assert.equal(s.actionsUsed, 1);
  assert.equal(toolSpecs(s, c, 0).some((t) => t.id === 'item:tonic_restorative'), false, 'empty bottle leaves the desk');

  // sticky trap set on a pest cluster -> useItem trap, one pest removed as scraps
  const scrapsBefore = s.parts.chitin_scrap || 0; s.actionsUsed = 0;
  const trapAct = toolActionFor(spec(tools, 'item:sticky_trap'), target({ target: 'pest', pestId: 'bell_wasp' }), s, c, 0);
  assert.equal(trapAct.ok, true);
  assert.equal(performToolAction(trapAct, s, c, 0).ok, true);
  assert.equal(R.pestCount(p), 1); assert.ok((s.parts.chitin_scrap || 0) > scrapsBefore); assert.equal(s.inventory.items.sticky_trap, 0);

  // net does not spend anything itself: it returns ok so the UI opens the existing capture bar
  s.actionsUsed = 0;
  const netAct = toolActionFor(spec(tools, 'net'), target({ target: 'pest', pestId: 'bell_wasp' }), s, c, 0);
  assert.equal(netAct.ok, true); assert.equal(netAct.pestId, 'bell_wasp');
  assert.equal(performToolAction(netAct, s, c, 0).ok, true); assert.equal(s.actionsUsed, 0, 'the capture attempt spends the intervention, not the pick-up');
});

test('a dead plant leaves only the husk trowel, which clears the bay through clearBed', () => {
  const { c, s, p } = fresh(506);
  p.dead = true; p.vigour = 0; p.pests = [];
  const tools = toolSpecs(s, c, 0);
  assert.deepEqual(tools.map((t) => t.id), ['clear']);
  assert.equal(tools[0].name, 'Husk trowel'); assert.equal(tools[0].enabled, true);
  const husk = target({ target: 'husk', baseLabel: 'The dead husk' });
  const act = toolActionFor(tools[0], husk, s, c, 0);
  assert.equal(act.ok, true); assert.equal(act.kind, 'clear');
  assert.equal(performToolAction(act, s, c, 0).ok, true);
  assert.equal(s.beds[0].plant, null);
  assert.deepEqual(toolSpecs(s, c, 0), [], 'no plant means no desk tools');
});
