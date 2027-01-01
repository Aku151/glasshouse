// The Glasshouse — rules engine. Pure state + config in, new state + messages out.
// No DOM, no storage, no network: everything here is testable under Node.

import { rand, randRange, randInt, chance, weightedPick, pick as rngPick } from './rng.js';
import { award, unlocked, learnedMultiplier, rankFor, nextRank } from './leveling.js';
import { tenancyCode } from './share.js';

export const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
export const round1 = (v) => Math.round(v * 10) / 10;

// How many interventions the grower can actually make today. A Sopor Lily haze
// or a bandaged Snaresnap bite each cost one; the day never drops below
// day.minInterventions, so no combination of hazards can soft-lock a day.
export function dayCapacity(state, config) {
  let cap = config.day.interventionsPerDay;
  if (state.sopor && state.sopor.active) cap -= state.sopor.lost || 1;
  if (state.snapBite && state.snapBite.days > 0) cap -= state.snapBite.lost || 1;
  return Math.max(config.day.minInterventions == null ? 1 : config.day.minInterventions, cap);
}

export function actionsLeft(state, config) {
  return Math.max(0, dayCapacity(state, config) - state.actionsUsed);
}

export function addJournal(state, text, kind = 'note') {
  state.journal.push({ day: state.day, text, kind });
  if (state.journal.length > 80) state.journal.splice(0, state.journal.length - 80);
}

export function speciesOf(config, plant) { return config.species[plant.species]; }
export function bedTypeOf(config, bed) { return config.bedTypes[bed.type] || config.bedTypes.glass_bay; }
export function plantDisplay(plant, config) {
  if (!plant) return '';
  if (plant.cultivar && plant.cultivar.name) return plant.cultivar.name;
  return speciesOf(config, plant).name;
}
export function plantTags(config, plant) {
  const tags = new Set(speciesOf(config, plant).tags);
  if (plant.extraTags) for (const t of plant.extraTags) tags.add(t);
  return [...tags];
}
export function stageFor(config, growth) {
  let s = config.stages[0];
  for (const st of config.stages) if (growth + 1e-9 >= st.min) s = st;
  return s;
}
export function isBloom(config, plant) { return stageFor(config, plant.growth).id === 'bloom'; }
export function livingPlant(bed) { return bed && bed.plant && !bed.plant.dead ? bed.plant : null; }
export function pestCount(plant) { return (plant.pests || []).reduce((a, p) => a + p.count, 0); }

export function wordFor(config, field, value) {
  const bands = config.instrumentWords[field];
  if (!bands) return String(Math.round(value));
  for (const b of bands) if (value <= b.max) return b.word;
  return bands[bands.length - 1].word;
}
export function glanceFor(config, plant) {
  if (!plant) return '';
  if (plant.dead) return 'A dry husk in the pot. Whatever answered the lens once has gone.';
  const band = config.glanceBands.find((b) => plant.severity <= b.max) || config.glanceBands[config.glanceBands.length - 1];
  return band.text;
}

export function comfortOf(config, plant) { return speciesOf(config, plant).comfort; }

// ---------- new game ----------

function drawWeather(state, config, prev) {
  const entries = Object.entries(config.weather.types).map(([id, t]) => ({ id, weight: t.weight }));
  let id; let tries = 0;
  do { id = weightedPick(state, entries).id; tries++; } while (id !== 'fair' && id === prev && tries < 4);
  return id;
}

export function rollTraits(state, config, sp) {
  const out = {};
  const v = config.grafting.seedVigourVariance;
  for (const [k, val] of Object.entries(sp.traits)) {
    out[k] = typeof val === 'number' ? clamp(Math.round(val + randRange(state, -v, v)), 1, 100) : val;
  }
  return out;
}

export function makePlant(state, config, speciesId, opts = {}) {
  const sp = config.species[speciesId];
  const traits = opts.traits ? { ...opts.traits } : rollTraits(state, config, sp);
  const mid = (f) => (sp.comfort[f][0] + sp.comfort[f][1]) / 2;
  const plant = {
    id: state.nextPlantId++,
    species: speciesId,
    traits,
    moisture: mid('moisture'), humidity: mid('humidity'), warmth: mid('warmth'),
    severity: 0, cause: null, lastCause: null, mimicCause: null,
    vigour: opts.vigour == null ? 80 : opts.vigour,
    growth: opts.growth == null ? 4 : opts.growth,
    bloomed: false, dead: false, deathDay: null,
    riskDays: 0, diagnosedEpisode: false, episodeActive: false,
    pests: [], implants: [], modified: false, lure: false, wardDays: 0,
    cultivar: opts.cultivar || null, extraTags: opts.extraTags || null,
    plantedDay: state.day,
  };
  return plant;
}

export function newGame(config, opts = {}) {
  const seed = (opts.seed == null ? (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) : opts.seed) >>> 0;
  const state = {
    schema: config.save.schema,
    rngState: seed,
    // Async multiplayer: the seed is the tenancy's identity. The code is a
    // portable way to say "play this exact glasshouse". Cards and the local
    // comparison board live with this tenancy.
    share: {
      seed,
      code: tenancyCode(config, seed),
      displayName: '',
      weekly: opts.weekly || null,
      challengeFrom: opts.challengeFrom || null,
      cards: [],
      board: [],
    },
    // Cosmetic housekeeping: the eight spare old tables behind the growing
    // table, plus per-bench desk clutter that has been tidied away with a click.
    room: { tables: [false, false, false, false, false, false, false, false], desks: {} },
    day: 1,
    weatherPlan: ['fair'],
    actionsUsed: 0,
    sopor: null, snapBite: null, apprenticeRestDays: 0,
    coins: config.start.coins, reknown: config.start.reknown,
    heat: 0, favour: 0, heatTier: 0, pendingShakedown: false,
    boiler: { pressure: config.start.pressure, coal: config.start.coal, valve: config.start.valve },
    beds: [],
    nextPlantId: 1,
    insight: { total: 0, byChannel: { cultivation: 0, market: 0, workshop: 0 }, log: [] },
    awards: {}, learned: {},
    flags: { once: {}, merchantTiers: {}, structures: {}, recipes: {} },
    cuttings: [], seeds: [], inventory: { items: {} }, parts: {},
    tools: { net: false, tweezers: false, master_lens: false },
    codex: { pests: {} },
    shop: { rel: {}, stock: {}, restockDay: config.day.firstShowDay },
    show: { nextDay: config.day.firstShowDay, index: 0, themeIndex: 0, lastResult: null, rivalWins: {} },
    showBanUntilDay: 0,
    patron: null,
    glut: {},
    journal: [],
    pendingRankUp: null,
    stats: { raised: 0, sold: 0, showsEntered: 0, crafts: 0, pestsCaught: 0, bestPlacement: 0 },
  };
  // the glasshouse opens under two calm days; after that the weather is drawn by weight.
  state.weatherPlan = [config.weather.types.fair ? 'fair' : Object.keys(config.weather.types)[0]];
  if ((config.weather.planLength || 3) >= 2) state.weatherPlan.push('fair');
  for (let i = state.weatherPlan.length; i < (config.weather.planLength || 3); i++) {
    state.weatherPlan.push(drawWeather(state, config, state.weatherPlan[state.weatherPlan.length - 1]));
  }
  state.weather = state.weatherPlan[0];

  // shops
  for (const [kid, keeper] of Object.entries(config.shops.list)) {
    state.shop.rel[kid] = 0;
    state.shop.stock[kid] = {};
    for (const item of keeper.stock || []) state.shop.stock[kid][item.id] = shopStockFor(config, 0, item);
  }

  // starting stock
  for (const s of config.start.seeds || []) {
    const sp = config.species[s.species];
    for (let i = 0; i < s.qty; i++) state.seeds.push({ species: s.species, traits: rollTraits(state, config, sp) });
  }
  for (const c of config.start.cuttings || []) {
    const sp = config.species[c.species];
    for (let i = 0; i < c.qty; i++) state.cuttings.push({ species: c.species, traits: rollTraits(state, config, sp), cultivar: null, from: null });
  }

  // the given plant, already ailing
  const speciesId = config.start.species;
  const sp = config.species[speciesId];
  const startPlant = makePlant(state, config, speciesId, { traits: { ...sp.traits }, growth: config.start.growth, vigour: config.start.vigour });
  let cause = config.start.cause;
  if (!cause || cause === 'any') {
    const choices = config.start.causes || Object.keys(config.afflictions);
    cause = choices[Math.floor(rand(state) * choices.length)];
  }
  const aff = config.afflictions[cause];
  startPlant.cause = cause; startPlant.lastCause = cause;
  startPlant.severity = config.start.severity;
  startPlant.episodeActive = true;
  startPlant.diagnosedEpisode = false;
  if (aff.onset) for (const [k, v] of Object.entries(aff.onset)) startPlant[k] = v;

  state.beds.push({ id: 'bay0', type: 'glass_bay', plant: startPlant });
  state.beds.push({ id: 'bay1', type: 'glass_bay', plant: null });
  // The given plant is not a "new species" discovery.
  state.flags.once[`species:${speciesId}`] = true;

  addJournal(state, `Day 1. The glasshouse is yours: two glass bays, a cantankerous boiler, and one ${sp.name} that does not look well.`, 'day');
  addJournal(state, config.weather.types.fair.prose, 'weather');
  return state;
}

// ---------- weather, forecast, boiler helpers ----------

export function weatherNow(state, config) { return config.weather.types[state.weather]; }
export function forecast(state, config) {
  return (state.weatherPlan || []).slice(1).map((id) => ({ id, ...config.weather.types[id] }));
}
export function currentCircuit(state, config) {
  const rank = rankFor(state.insight.total, config).n;
  let idx = 0;
  config.shows.circuits.forEach((c, i) => { if (rank >= c.rankReq) idx = i; });
  return { circuit: config.shows.circuits[idx], index: idx };
}
export function currentTheme(state, config) {
  const themes = config.shows.themes;
  return themes[((state.show.themeIndex % themes.length) + themes.length) % themes.length];
}
export function totalSteamDemand(state, config) {
  let d = 0;
  for (const bed of state.beds) {
    d += bedTypeOf(config, bed).demand || 0;
    const p = livingPlant(bed);
    if (p) d += (p.implants ? p.implants.length : 0) * config.implants.steamDemandEach;
  }
  return d;
}

// ---------- stress & diagnosis (internal truth, never shown raw) ----------

export function computeStress(config, plant) {
  const sp = speciesOf(config, plant);
  const byCause = {}; let total = 0; let dominant = null; let dominantStress = 0;
  for (const [id, aff] of Object.entries(config.afflictions)) {
    let s = 0;
    for (const d of aff.drivers) {
      const range = sp.comfort[d.field];
      const threshold = d.from === 'min' ? range[0] : range[1];
      const v = plant[d.field];
      const deficit = d.dir === 'below' ? Math.max(0, threshold - v) : Math.max(0, v - threshold);
      s += deficit * d.weight;
    }
    byCause[id] = s; total += s;
    if (s > dominantStress) { dominantStress = s; dominant = id; }
  }
  return { total, byCause, dominant: dominantStress > 0 ? dominant : null, dominantStress };
}

function pickMimicCause(state, config, trueCause) {
  const others = Object.keys(config.afflictions).filter((c) => c !== trueCause);
  return rngPick(state, others);
}

export function lensReading(state, config, plant) {
  if (!plant) return ['Empty soil; the lens finds nothing to read.'];
  const sp = speciesOf(config, plant);
  if (plant.dead) return ['A dry husk in the pot. Nothing answers the lens.'];
  const lines = [];
  if (plant.severity > 0 && plant.cause) {
    const shown = sp.mimicLens && plant.mimicCause ? plant.mimicCause : plant.cause;
    const aff = config.afflictions[shown];
    lines.push(plant.severity >= 15 ? aff.lens.sick : aff.lens.mending);
  } else {
    const last = plant.lastCause ? config.afflictions[plant.lastCause] : null;
    lines.push(last ? last.lens.gone : 'Leaves whole and glassy; the lens finds no blemish.');
  }
  const revealsAlways = plant.implants && plant.implants.includes('implant_eye');
  const master = state.tools.master_lens && plant.severity >= 15;
  if (plant.severity > 0 && plant.cause && (revealsAlways || master)) {
    lines.push(`The ${revealsAlways ? 'ocular lens' : 'master lens'} resolves it at last: ${config.afflictions[plant.cause].label}.`);
  }
  return lines;
}

// ---------- actions ----------

function fail(message) { return { ok: false, message }; }

function noteAward(state, config, res, text) {
  if (res.xp > 0) addJournal(state, `${text} Insight +${res.xp} (${res.channel}).`, 'insight');
  if (res.rankUp) state.pendingRankUp = res.rankUp.n;
}

export function applyAction(state, config, actionId, bedIndex) {
  if (!['water', 'mist', 'stoke'].includes(actionId)) return fail('Unknown action.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");
  if (actionId === 'stoke') return stokeBoiler(state, config);
  const bed = state.beds[bedIndex];
  if (!bed || !bed.plant) return fail('There is nothing planted in that bay.');
  const plant = bed.plant;
  if (plant.dead) return fail('The bay holds only a dry husk. Nothing you pour will answer.');
  const a = config.actions[actionId];
  for (const f of ['moisture', 'humidity', 'warmth']) if (a[f]) plant[f] = clamp(plant[f] + a[f]);
  state.actionsUsed++;
  addJournal(state, a.verb, 'act');
  return { ok: true, message: a.verb, diagnosis: diagnoseAward(state, config, plant, actionId) };
}

export function stokeBoiler(state, config) {
  const st = config.boiler.stoke;
  if (state.boiler.coal < st.coal) return fail('The coal scuttle is empty. The Blacksmith sells coal.');
  if (state.boiler.pressure >= 100) return fail('The gauge is hard against the pin; the boiler will take no more.');
  const valve = config.boiler.valves[String(state.boiler.valve)] || { gain: 1 };
  state.boiler.coal -= st.coal;
  state.boiler.pressure = clamp(state.boiler.pressure + st.pressureGain * (valve.gain || 1));
  for (const bed of state.beds) {
    const p = livingPlant(bed); if (!p) continue;
    p.warmth = clamp(p.warmth + st.warmth);
    p.humidity = clamp(p.humidity + st.humidity);
  }
  state.actionsUsed++;
  addJournal(state, config.actions.stoke.verb, 'act');
  let diagnosis = null;
  for (let i = 0; i < state.beds.length; i++) {
    const p = livingPlant(state.beds[i]);
    if (p && p.severity > 0 && config.afflictions[p.cause] && config.afflictions[p.cause].treatment === 'stoke' && !p.diagnosedEpisode) {
      diagnoseAward(state, config, p, 'stoke');
      diagnosis = i;
    }
  }
  return { ok: true, message: config.actions.stoke.verb, diagnosis };
}

// A correct treatment is the player's diagnosis made manifest. The cause itself is never named.
function diagnoseAward(state, config, plant, actionId) {
  const aff = plant.cause ? config.afflictions[plant.cause] : null;
  if (!aff || plant.severity <= 0 || aff.treatment !== actionId || plant.diagnosedEpisode) return null;
  plant.diagnosedEpisode = true;
  const c = config.insight.cultivation;
  const base = aff.obscurity === 'obscure' ? c.diagnosisObscure : c.diagnosisCommon;
  const early = plant.severity < c.earlySeverityMax ? c.earlyMultiplier : 1;
  const learned = learnedMultiplier(state, config, plant.species);
  const res = award(state, config, { key: `dx:${plant.species}:${plant.cause}`, base, channel: 'cultivation', label: `a correct reading — ${speciesOf(config, plant).name}${early > 1 ? ', caught early' : ''}`, multiplier: early * learned });
  noteAward(state, config, res, 'Something in the specimen answers.');
  return res;
}

function grow(state, config, plant, bed, amount) {
  if (plant.dead || amount <= 0) return;
  plant.growth = clamp(plant.growth + amount);
  if (!plant.bloomed && isBloom(config, plant)) {
    plant.bloomed = true;
    const sp = speciesOf(config, plant);
    const c = config.insight.cultivation;
    const res = award(state, config, { key: `bloom:${plant.species}`, base: c.firstBloom, channel: 'cultivation', label: `first bloom — ${sp.name}`, once: true });
    if (res.xp > 0) {
      addJournal(state, `The ${plantDisplay(plant, config)} opens its first bloom. Insight +${res.xp} (${res.channel}).`, 'insight');
      if (res.rankUp) state.pendingRankUp = res.rankUp.n;
    }
    if (sp.illegal) {
      const heat = sp.heatGrow * hidingFactor(state, config, bed);
      state.heat = round1(state.heat + heat);
      addJournal(state, `The ${sp.name} has come into bloom. Somewhere, a ledger is being kept.`, 'dark');
    }
  }
}

// ---------- items, implants, cuttings, seeds ----------

// Smelling Salts are a bench reagent, but a grower caught in Sopor Lily haze
// can take them to clear their head. This costs no intervention; it only ends
// the haze and gives back the intervention it was costing.
export function wakeFromSopor(state, config) {
  if (!state.sopor || !state.sopor.active) return fail('You are not drowsy.');
  const itemId = state.sopor.wakeItem || 'reagent_salts';
  const uses = state.sopor.wakeUses || 1;
  const item = config.items[itemId];
  if (!item) return fail('There is nothing to clear your head.');
  if ((state.inventory.items[itemId] || 0) < uses) return fail(`You need ${item.name} to clear the haze. The Apothecary sells it.`);
  state.inventory.items[itemId] -= uses;
  state.sopor.active = false;
  addJournal(state, `You take ${item.name}. The glasshouse stops swimming and your full strength returns.`, 'act');
  return { ok: true, message: `The haze lifts. ${item.name} used.` };
}

export function useItem(state, config, bedIndex, itemId) {
  const count = state.inventory.items[itemId] || 0;
  if (count <= 0) return fail('None left.');
  const item = config.items[itemId];
  if (!item) return fail('Unknown item.');
  const use = item.use || {};
  if (use.type === 'reagent') return fail('That is a reagent for the workshop bench, not for a specimen.');
  if (use.type === 'implant') return fail('Implants are fitted from the Bench.');
  if (use.type === 'vanity') return fail('Sell that at the stall.');
  if (use.type === 'lamp') return fail('Light the lamp at the moment of capture.');
  const bed = state.beds[bedIndex];
  const plant = bed && bed.plant;
  if (!plant) return fail('There is nothing in that bay.');
  if (plant.dead) return fail('The dead keep no remedies.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");

  if (use.type === 'heal') {
    plant.severity = clamp(plant.severity + (use.severity || 0));
    plant.vigour = clamp(plant.vigour + (use.vigour || 0));
    if (use.wardDays) plant.wardDays = Math.max(plant.wardDays || 0, use.wardDays);
    if (plant.severity <= 0) {
      if (plant.cause) plant.lastCause = plant.cause;
      plant.cause = null; plant.mimicCause = null; plant.episodeActive = false; plant.diagnosedEpisode = false;
    }
    state.inventory.items[itemId]--;
  } else if (use.type === 'growth') {
    grow(state, config, plant, bed, use.growth || 0);
    state.inventory.items[itemId]--;
  } else if (use.type === 'trap') {
    if (pestCount(plant) <= 0) return fail('There is no pest here for the trap to take.');
    const pests = plant.pests.filter((p) => p.count > 0).sort((a, b) => b.count - a.count);
    const pest = pests[0]; const def = config.pests.list[pest.pestId];
    pest.count -= 1;
    plant.pests = plant.pests.filter((p) => p.count > 0);
    addParts(state, def.scraps);
    state.inventory.items[itemId]--;
    addJournal(state, `The sticky trap takes a ${def.name}, or what is left of it.`, 'act');
  } else if (use.type === 'lure') {
    plant.lure = true;
    state.inventory.items[itemId]--;
    addJournal(state, `You dab the show lure behind the petals of the ${plantDisplay(plant, config)}.`, 'act');
  } else return fail('That cannot be used here.');
  state.actionsUsed++;
  return { ok: true, message: `${item.name} used.` };
}

export function applyImplant(state, config, bedIndex, itemId) {
  if (!config.implants.list[itemId]) return fail('Unknown implant.');
  if ((state.inventory.items[itemId] || 0) <= 0) return fail('You do not own that implant.');
  const plant = livingPlant(state.beds[bedIndex]);
  if (!plant) return fail('Choose a living specimen.');
  if (plant.implants.includes(itemId)) return fail('That specimen already carries one.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");
  const def = config.implants.list[itemId];
  if (def.vigour) plant.vigour = clamp(plant.vigour + def.vigour);
  if (def.hardiness) plant.traits.hardiness = clamp((plant.traits.hardiness || 0) + def.hardiness);
  plant.implants.push(itemId);
  plant.modified = true;
  state.inventory.items[itemId]--;
  state.actionsUsed++;
  addJournal(state, `The ${config.items[itemId].name} is fitted to the ${plantDisplay(plant, config)}. It will need steam, and it will not like the damp.`, 'act');
  return { ok: true, message: 'Implant fitted.' };
}

export function takeCutting(state, config, bedIndex) {
  const bed = state.beds[bedIndex];
  const plant = livingPlant(bed);
  if (!plant) return fail('There is nothing living in that bay.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");
  if (plant.growth < config.grafting.cuttingGrowthMin) return fail('Too young to spare a cutting.');
  plant.vigour = clamp(plant.vigour - config.grafting.cuttingVigourCost, 1, 100);
  state.cuttings.push({ species: plant.species, traits: { ...plant.traits }, cultivar: plant.cultivar ? plant.cultivar.name : null, from: plantDisplay(plant, config), extraTags: plant.extraTags || null });
  state.actionsUsed++;
  addJournal(state, `You take a cutting from the ${plantDisplay(plant, config)}. The parent sulks a little.`, 'act');
  return { ok: true, message: 'Cutting taken.' };
}

export function takeSeed(state, config, bedIndex) {
  if (!unlocked(state, config, 'propagation')) return fail('Propagation is unlocked at Rank 7 (Master Cultivator).');
  const plant = livingPlant(state.beds[bedIndex]);
  if (!plant) return fail('There is nothing living in that bay.');
  if (!isBloom(config, plant)) return fail('The specimen must be in bloom before it will set seed.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");
  const v = 4;
  const traits = {};
  for (const [k, val] of Object.entries(plant.traits)) traits[k] = typeof val === 'number' ? clamp(Math.round(val + randRange(state, -v, v)), 1, 100) : val;
  state.seeds.push({ species: plant.species, traits, cultivar: plant.cultivar ? plant.cultivar.name : null, extraTags: plant.extraTags || null });
  state.actionsUsed++;
  addJournal(state, `You shake a little seed from the ${plantDisplay(plant, config)} into a paper packet.`, 'act');
  return { ok: true, message: 'Seed collected.' };
}

export function plantFromStock(state, config, bedIndex, kind, stockIndex) {
  const bed = state.beds[bedIndex];
  if (!bed) return fail('No such bay.');
  if (bed.plant) return fail('That bay is already occupied.');
  const arr = kind === 'seed' ? state.seeds : state.cuttings;
  const entry = arr[stockIndex];
  if (!entry) return fail('No such packet.');
  const sp = config.species[entry.species];
  const base = entry.traits || sp.traits;
  const traits = { ...sp.traits, ...base };
  const opts = { traits, growth: kind === 'seed' ? 4 : 20, vigour: kind === 'seed' ? 70 : 76, extraTags: entry.extraTags || null };
  if (entry.cultivar) opts.cultivar = { name: entry.cultivar, parents: null, generation: 1 };
  const plant = makePlant(state, config, entry.species, opts);
  arr.splice(stockIndex, 1);
  bed.plant = plant;
  const c = config.insight.cultivation;
  const res = award(state, config, { key: `species:${entry.species}`, base: c.newSpecies, channel: 'cultivation', label: `new species — ${sp.name}`, once: true });
  if (res.xp > 0) {
    addJournal(state, `A new species enters the glasshouse: ${sp.name}. Insight +${res.xp} (${res.channel}).`, 'insight');
    if (res.rankUp) state.pendingRankUp = res.rankUp.n;
  }
  addJournal(state, `${kind === 'seed' ? 'You press seeds into' : 'You settle the cutting into'} the soil of ${bedName(state, bedIndex)}.`, 'act');
  return { ok: true, message: 'Planted.' };
}

export function clearBed(state, config, bedIndex) {
  const bed = state.beds[bedIndex];
  if (!bed || !bed.plant) return fail('The bay is already empty.');
  if (!bed.plant.dead) return fail('Only a dead husk may be cleared. Sell or graft living specimens.');
  bed.plant = null;
  addJournal(state, 'You clear the husk from the pot and scrape the soil clean.', 'act');
  return { ok: true, message: 'Cleared.' };
}

export function bedName(state, index) {
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
  return `Bay ${romans[index] || index + 1}`;
}

// ---------- the night: end of day resolution ----------

export function endDay(state, config) {
  const log = [];
  const say = (text, kind = 'note') => { addJournal(state, text, kind); log.push(text); };
  let rankUps = [];
  let snapBiteTonight = null;
  let apprenticeRestingTonight = false;
  // A bandaged hand from yesterday heals after one day; a fresh bite is set below.
  if (state.snapBite && state.snapBite.days > 0) state.snapBite.days -= 1;
  if (state.snapBite && state.snapBite.days <= 0) state.snapBite = null;

  const rankNow = rankFor(state.insight.total, config).n;
  const cfg = config;
  const w = weatherNow(state, cfg);
  const valve = cfg.boiler.valves[String(state.boiler.valve)] || { gain: 1, decay: 1, warmth: 1 };
  const budget = unlocked(state, cfg, 'pressureBudget');

  // Apprentice: routine watering of the thirstiest beds (Rank 9). A Snaresnap
  // bite keeps the apprentice away from the beds for a few nights.
  if (unlocked(state, cfg, 'apprentice')) {
    if ((state.apprenticeRestDays || 0) > 0) {
      apprenticeRestingTonight = true;
      say(`The apprentice keeps a bandaged hand out of the beds; no routine watering tonight (${state.apprenticeRestDays} more night${state.apprenticeRestDays === 1 ? '' : 's'} of rest).`, 'act');
    } else {
      let tended = 0;
      for (const bed of state.beds) {
        const p = livingPlant(bed); if (!p) continue;
        const sp = speciesOf(cfg, p);
        if (p.moisture < sp.comfort.moisture[0] - 10) { p.moisture = clamp(p.moisture + 16); tended++; }
      }
      if (tended > 0) say(`The apprentice waters ${tended === 1 ? 'the thirstiest bay' : `${tended} thirsty bays`} before dawn.`, 'act');
    }
  }

  // Boiler: pressure decays with weather, valve and (once unlocked) total bed demand.
  let rustcaps = 0, demand = 0;
  state.beds.forEach((bed) => {
    demand += bedTypeOf(cfg, bed).demand || 0;
    const p = livingPlant(bed);
    if (p) {
      demand += (p.implants ? p.implants.length : 0) * cfg.implants.steamDemandEach;
      if (speciesOf(cfg, p).rustsBoiler) rustcaps++;
    }
  });
  let decay = cfg.boiler.pressureDecay + w.boilerDrain;
  if (budget) decay += demand * cfg.boiler.budgetDemandDrain;
  decay *= valve.decay || 1;
  decay += rustcaps * cfg.boiler.rustcapDrain;
  state.boiler.pressure = clamp(state.boiler.pressure - decay);

  // Environment and affliction progression per bay.
  const progress = [];
  for (let i = 0; i < state.beds.length; i++) {
    const bed = state.beds[i];
    const plant = bed.plant;
    if (!plant) continue;
    if (plant.dead) { plant.pests = []; continue; }
    const sp = speciesOf(cfg, plant);
    const bt = bedTypeOf(cfg, bed);

    // temperature follows the pipes, the weather and the bed's own character
    const valveWarm = budget ? (valve.warmth || 1) : 1;
    const target = cfg.boiler.baseWarmth + (state.boiler.pressure - cfg.boiler.neutralPressure) * cfg.boiler.warmthPerPressurePoint * valveWarm + w.warmthHold + (bt.warmthMod || 0);
    plant.warmth = clamp(plant.warmth + (target - plant.warmth) * cfg.boiler.warmthRelax);
    // soil moisture evaporates faster in warmth
    let evap = (w.evaporation + Math.max(0, plant.warmth - sp.drift.warmThreshold) * sp.drift.warmEvaporation) * (bt.evapMul == null ? 1 : bt.evapMul);
    plant.moisture = clamp(plant.moisture - evap);
    // air humidity drifts towards the weather (and the bed's character)
    const ambient = clamp(w.ambientHumidity + (bt.humidityMod || 0));
    plant.humidity = clamp(plant.humidity + (ambient - plant.humidity) * sp.drift.humidityRelax);

    const stressInfo = computeStress(cfg, plant);
    const hardinessMul = 1 - Math.min(1, (plant.traits.hardiness || 0) / 100) * 0.25;
    let stress = stressInfo.total * hardinessMul;
    const implantDamp = plant.modified && plant.moisture > sp.comfort.moisture[1] ? plant.implants.length * cfg.implants.dampExtraStress * 0.5 : 0;
    stress += implantDamp;
    const pests = pestCount(plant);
    const pestSev = cfg.pests.damage.severity;
    const wasActive = plant.episodeActive;
    const learnedMul = learnedMultiplier(state, cfg, plant.species);

    if (stress > 0.5 && stressInfo.dominant) {
      if (plant.cause !== stressInfo.dominant) {
        plant.cause = stressInfo.dominant;
        plant.diagnosedEpisode = false;
        plant.mimicCause = sp.mimicLens ? pickMimicCause(state, cfg, stressInfo.dominant) : null;
      }
      plant.lastCause = plant.cause;
      const prog = cfg.afflictions[plant.cause].progression;
      plant.severity = clamp(plant.severity + stress * prog + pests * pestSev);
      plant.episodeActive = true;
    } else if (pests > 0) {
      plant.severity = clamp(plant.severity + pests * pestSev);
      if (plant.severity > 0) { plant.episodeActive = true; if (!plant.cause) plant.cause = plant.lastCause; }
    } else {
      const rec = plant.cause ? cfg.afflictions[plant.cause].recovery : 0;
      plant.severity = clamp(plant.severity - rec);
      if (plant.severity <= 0) {
        if (plant.cause) plant.lastCause = plant.cause;
        plant.cause = null; plant.mimicCause = null;
        if (plant.episodeActive) {
          plant.episodeActive = false; plant.diagnosedEpisode = false;
          state.learned[plant.species] = (state.learned[plant.species] || 0) + 1;
          const res = award(state, cfg, { key: `rx:${plant.species}`, base: cfg.insight.cultivation.treatmentSuccess, channel: 'cultivation', label: `treatment carried through — ${sp.name}`, multiplier: learnedMul });
          if (res.xp > 0) {
            say(`The ${plantDisplay(plant, cfg)} steadies. Insight +${res.xp} (${res.channel}).`, 'insight');
            if (res.rankUp) rankUps.push(res.rankUp);
          }
        }
      }
    }
    const episodeNowActive = plant.episodeActive;

    // growth
    if (!plant.dead) {
      let rate = sp.growthPerDay * (w.growthMul == null ? 1 : w.growthMul) * (bt.growthMul == null ? 1 : bt.growthMul);
      if (sp.tags.includes('climber') && bt.climberBonus) rate *= bt.climberBonus;
      if (plant.severity > 0) rate *= Math.max(0.2, 1 - plant.severity / 120);
      if (sp.needsGlow && !hasGlowNeighbour(state, cfg, i)) rate *= sp.noGlowPenalty || 0.7;
      for (const imp of plant.implants || []) {
        const def = cfg.implants.list[imp];
        if (def && def.growthMul) rate *= def.growthMul;
      }
      rate *= 1 + (plant.warmth - 55) * 0.003;
      grow(state, cfg, plant, bed, Math.max(0, rate));
    }

    // vigour (condition)
    if (stress > 0.5 || pests > 0) {
      const drain = cfg.damage.unwellDrain + Math.max(0, plant.severity - cfg.damage.wearThreshold) * cfg.damage.wearRate + pests * cfg.pests.damage.vigour;
      plant.vigour = clamp(plant.vigour - drain);
    } else {
      plant.vigour = clamp(plant.vigour + (plant.severity === 0 ? cfg.damage.vigourRecovery : 0.4));
    }

    // rescue award: a specimen brought back from the brink
    const cu = cfg.insight.cultivation;
    if (plant.vigour < cu.riskVigour) plant.riskDays = (plant.riskDays || 0) + 1;
    if (plant.riskDays > 0 && plant.vigour >= cu.recoveryVigour && !plant.dead) {
      const base = cu.rescueBase + cu.rescuePerRiskDay * plant.riskDays;
      const days = plant.riskDays; plant.riskDays = 0;
      const res = award(state, cfg, { key: `rescue:${plant.species}`, base, channel: 'cultivation', label: `a rescue — ${sp.name}, ${days} day${days === 1 ? '' : 's'} at risk` });
      if (res.xp > 0) { say(`Against every expectation, the ${plantDisplay(plant, cfg)} pulls through. Insight +${res.xp} (${res.channel}).`, 'insight'); if (res.rankUp) rankUps.push(res.rankUp); }
    }

    // death is permanent
    if (plant.vigour <= 0 && !plant.dead) {
      plant.vigour = 0; plant.dead = true; plant.deathDay = state.day; plant.pests = []; plant.riskDays = 0;
      plant.episodeActive = false;
      say(`The ${plantDisplay(plant, cfg)} is dead. Nothing in the glasshouse will bring it back.`, 'death');
    }

    progress.push({ bed: i, plant, stress, pests, wasActive, episodeNowActive: episodeNowActive && !plant.dead });
  }

  // Neighbourly effects: Emberfern sheds scorch, Broken Orchid corrupts.
  for (let i = 0; i < state.beds.length; i++) {
    const p = livingPlant(state.beds[i]); if (!p) continue;
    const sp = speciesOf(cfg, p);
    if (sp.shedsScorch && p.warmth > sp.comfort.warmth[1] + 2) {
      for (const j of [i - 1, i + 1]) {
        if (state.beds[j] && bedTypeOf(cfg, state.beds[j]).ward) continue;
        const n = livingPlant(state.beds[j]);
        if (n) n.warmth = clamp(n.warmth + 2.5 * (1 - Math.min(1, (n.traits.hardiness || 0) / 100) * 0.25));
      }
    }
    if (sp.corruption) {
      for (const j of [i - 1, i + 1]) {
        if (state.beds[j] && bedTypeOf(cfg, state.beds[j]).ward) continue;
        const n = livingPlant(state.beds[j]);
        if (n && !n.dead) { n.severity = clamp(n.severity + sp.corruption); if (n.severity > 0 && !n.cause) { n.cause = 'damp'; n.lastCause = 'damp'; n.episodeActive = true; } }
      }
    }
  }

  // Pests: Snaresnap feeds first, then new pests arrive.
  for (let i = 0; i < state.beds.length; i++) {
    const bed = state.beds[i];
    const plant = livingPlant(bed);
    if (!plant) continue;
    const sp = speciesOf(cfg, plant);
    const bt = bedTypeOf(cfg, bed);
    if (plant.wardDays > 0) plant.wardDays--;

    if (sp.eatsPests && pestCount(plant) > 0) {
      const pests = plant.pests.filter((p) => p.count > 0).sort((a, b) => b.count - a.count);
      const target = pests[0];
      target.count -= 1;
      plant.pests = plant.pests.filter((p) => p.count > 0);
      grow(state, cfg, plant, bed, 3);
      say(`The Snaresnap takes a ${cfg.pests.list[target.pestId].name} and snaps shut with a sound you choose not to think about.`, 'act');
    }

    // A mature Snaresnap is a hazard as well as pest control. One thing a night:
    // it goes for a cutting in reach; failing that, the apprentice or your hand.
    if (sp.snap && plant.growth + 1e-9 >= (sp.snap.minGrowth || 60) && !bt.ward) {
      const snap = sp.snap;
      if (state.cuttings.length > 0) {
        if (chance(state, snap.cuttingChance || 0)) {
          const lost = state.cuttings.splice(randInt(state, state.cuttings.length), 1)[0];
          const lsp = cfg.species[lost.species];
          say(`The Snaresnap snaps shut on a cutting left within reach. A ${lsp ? lsp.name : 'cutting'} is gone, paper packet and all.`, 'act');
        }
      } else {
        let took = false;
        if (unlocked(state, cfg, 'apprentice') && (state.apprenticeRestDays || 0) <= 0 && chance(state, snap.apprenticeChance || 0)) {
          state.apprenticeRestDays = snap.apprenticeRestDays || 2;
          say(`The apprentice reaches too near the Snaresnap and snatches back a bitten hand. They will keep away from the beds for ${state.apprenticeRestDays} nights.`, 'act');
          took = true;
        }
        if (!took && chance(state, snap.fingerChance || 0)) {
          snapBiteTonight = snap.lost || 1;
          say('A Snaresnap snaps at your hand while you reach past it. The bandage will cost you one intervention tomorrow.', 'act');
        }
      }
    }

    if (pestCount(plant) >= cfg.pests.maxPerBed) continue;
    if (plant.wardDays > 0) continue;
    if (bt.ward) continue; // quarantine bays keep pests out
    let factor = 1;
    for (const j of [i - 1, i + 1]) {
      const nb = state.beds[j]; const np = livingPlant(nb);
      if (!np) continue;
      const nsp = speciesOf(cfg, np);
      if (nsp.perfume && Math.abs(j - i) <= (nsp.perfume.range || 1)) factor *= 1 - (nsp.perfume.reduction || 0.4);
    }
    const suscept = sp.pestSusceptibility || {};
    const chanceSpawn = cfg.pests.spawnBase * (w.pestFactor == null ? 1 : w.pestFactor) * factor * (1 + (1 - plant.vigour / 100) * 0.6);
    if (chance(state, chanceSpawn)) {
      const pestEntries = Object.entries(cfg.pests.list).map(([id, p]) => ({
        id,
        weight: (p.weight || 1) * ((p.weatherBias && p.weatherBias[state.weather]) || 1) * (suscept[id] == null ? 0.6 : suscept[id]),
      }));
      const chosen = weightedPick(state, pestEntries);
      if (chosen) {
        const existing = plant.pests.find((p) => p.pestId === chosen.id);
        if (existing) existing.count += 1; else plant.pests.push({ pestId: chosen.id, count: 1 });
        say(`A ${cfg.pests.list[chosen.id].name} settles on the ${plantDisplay(plant, cfg)}.`, 'pest');
      }
    }
  }

  // Gravid Pods do not stay where they are put: a mature pod splits in the
  // night and a seed takes root in the first empty, unwarded bay.
  for (const bed of state.beds) {
    const plant = livingPlant(bed);
    if (!plant) continue;
    const sp = speciesOf(cfg, plant);
    const ss = sp.selfSow;
    if (!ss || plant.growth + 1e-9 < (ss.minGrowth || 80)) continue;
    if ((plant.selfSown || 0) >= (ss.maxPerPlant || 2)) continue;
    const live = state.beds.filter((b) => { const lp = livingPlant(b); return lp && lp.species === plant.species; }).length;
    if (live >= (ss.maxPlants || 5)) continue;
    const empty = state.beds.find((b) => !b.plant && !bedTypeOf(cfg, b).ward);
    if (!empty) continue;
    if (!chance(state, ss.chance == null ? 0.35 : ss.chance)) continue;
    const child = makePlant(state, cfg, plant.species, { growth: 4, vigour: 70 });
    child.selfSown = true;
    empty.plant = child;
    plant.selfSown = (plant.selfSown || 0) + 1;
    say(`A pod on the ${plantDisplay(plant, cfg)} splits in the night. Its seed has taken root in ${bedName(state, state.beds.indexOf(empty))}, whether you meant it to or not.`, 'act');
  }

  // Heat decays; thresholds may bring the law.
  const bm = cfg.blackMarket;
  state.heat = round1(Math.max(0, state.heat - bm.heatDecay));
  const tierNow = state.heat >= bm.raidAt ? 3 : state.heat >= bm.shakedownAt ? 2 : state.heat >= bm.inspectorAt ? 1 : 0;
  if (tierNow > (state.heatTier || 0)) {
    if (tierNow === 1) { say('A constable lingers at the end of the lane, counting the lit windows.', 'dark'); state.heatTier = 1; }
    else if (tierNow === 2) { state.heatTier = 2; if (!state.pendingShakedown) { state.pendingShakedown = true; say('A man in a good coat is waiting by the boiler. He says he can make the Heat go away — for a price in Reknown.', 'dark'); } }
    else { state.heatTier = 3; triggerRaid(state, cfg, say); }
  } else if (tierNow < (state.heatTier || 0) && tierNow < 3) {
    state.heatTier = tierNow;
  }

  // The night passes; a new day begins.
  state.day += 1;
  state.actionsUsed = 0;
  // A rest night actually served reduces the apprentice's remaining nights;
  // a fresh bite tonight (only possible when they were not resting) keeps its full count.
  if (apprenticeRestingTonight && state.apprenticeRestDays > 0) state.apprenticeRestDays -= 1;
  state.snapBite = snapBiteTonight ? { days: 1, lost: snapBiteTonight } : null;

  // Sopor Lily perfume settles over the glasshouse by morning. It can cost an
  // intervention unless the grower takes the wakeful salts named in config.
  const soporNow = rollSopor(state, cfg);
  if (soporNow) {
    const salts = cfg.items[soporNow.wakeItem];
    say(`The Sopor Lily’s perfume lies heavy in the glasshouse. Your eyelids will not stay open: one intervention fewer today${salts ? `, unless you take ${salts.name}` : ''}.`, 'act');
  }

  const prevWeather = state.weather;
  state.weatherPlan.shift();
  state.weatherPlan.push(drawWeather(state, cfg, state.weatherPlan[state.weatherPlan.length - 1]));
  state.weather = state.weatherPlan[0];
  const nw = weatherNow(state, cfg);
  say(`Day ${state.day}. ${nw.label}. ${nw.prose}`, 'weather');
  if (state.weather !== prevWeather) {
    for (const bed of state.beds) {
      const p = livingPlant(bed); if (!p) continue;
      const o = nw.onset || {};
      p.moisture = clamp(p.moisture + (o.moisture || 0));
      p.humidity = clamp(p.humidity + (o.humidity || 0));
      p.warmth = clamp(p.warmth + (o.warmth || 0));
    }
  }
  // Gale: pollen drifts between neighbouring bays (Ward beds are sealed against it).
  if (state.weather === 'gale' && cfg.drift) driftPollen(state, cfg, say);

  // Show that closed without an entry.
  if (state.day > state.show.nextDay) {
    state.show.lastResult = { day: state.day - 1, missed: true, circuit: currentCircuit(state, cfg).circuit.name, theme: currentTheme(state, cfg).name };
    advanceShow(state, cfg, 1);
    say('The show closed without your entry. The committee noticed.', 'show');
  }
  // Shop restock on the show cycle.
  if (state.day >= state.shop.restockDay) {
    restock(state, cfg);
    state.shop.restockDay += cfg.day.showIntervalDays;
    say('The Arcade restocks: fresh paper packets, clean bottles, new prices.', 'shop');
  }
  // Patron commission expiry / first offer
  if (unlocked(state, cfg, 'patron')) {
    if (state.patron && state.day > state.patron.deadlineDay) { state.patron = null; say("The Patron's commission lapses, unfulfilled.", 'shop'); }
    ensurePatron(state, cfg);
  }
  // Ranking up may have happened inside awards — collect the newest rank line.
  const rankAfter = rankFor(state.insight.total, cfg).n;
  if (rankAfter > rankNow && rankUps.length === 0) rankUps.push(rankFor(state.insight.total, cfg));
  if (rankUps.length) state.pendingRankUp = rankUps[rankUps.length - 1].n;
  return { ok: true, log, rankUps };
}

function rollSopor(state, config) {
  let hit = null;
  for (let i = 0; i < state.beds.length && !hit; i++) {
    const p = livingPlant(state.beds[i]); if (!p) continue;
    const sp = speciesOf(config, p); const s = sp.sopor; if (!s) continue;
    if (p.growth + 1e-9 < (s.minGrowth || 0)) continue;
    if (chance(state, s.chance == null ? 0.35 : s.chance)) {
      hit = { active: true, lost: s.lost || 1, sourceBed: i, wakeItem: s.wakeItem || 'reagent_salts', wakeUses: s.wakeUses || 1 };
    }
  }
  state.sopor = hit;
  return hit;
}

function driftPollen(state, config, say) {
  for (let i = 0; i < state.beds.length - 1; i++) {
    const bedA = state.beds[i], bedB = state.beds[i + 1];
    if (bedTypeOf(config, bedA).ward || bedTypeOf(config, bedB).ward) continue;
    const a = livingPlant(bedA), b = livingPlant(bedB);
    if (!a || !b) continue;
    if (a.growth < 45 && b.growth < 45) continue;
    if (!chance(state, config.drift.chance)) continue;
    const donor = (a.growth >= b.growth) ? a : b;
    const receiver = donor === a ? b : a;
    const donorTags = speciesOf(config, donor).tags;
    const before = new Set(plantTags(config, receiver));
    receiver.extraTags = [...new Set([...(receiver.extraTags || speciesOf(config, receiver).tags), ...donorTags])];
    receiver.traits.variegation = clamp((receiver.traits.variegation || 0) + (config.drift.variegationGain || 0));
    const added = donorTags.filter((t) => !before.has(t));
    say(`The gale carries pollen from the ${plantDisplay(donor, config)} into the ${plantDisplay(receiver, config)}${added.length ? `; something of its ${added.join(' and ')} character may show in the flowers` : ''}.`, 'weather');
  }
}

function hasGlowNeighbour(state, config, index) {
  for (const j of [index - 1, index + 1]) {
    const p = livingPlant(state.beds[j]);
    if (p && speciesOf(config, p).tags.includes('glow')) return true;
  }
  return false;
}

function addParts(state, parts) {
  if (!parts) return;
  for (const [id, qty] of Object.entries(parts)) state.parts[id] = (state.parts[id] || 0) + qty;
}

function triggerRaid(state, config, say) {
  const bm = config.blackMarket;
  const fine = Math.floor(state.coins * bm.raidFineFraction);
  state.coins -= fine;
  let lost = 0;
  for (const bed of state.beds) {
    const p = bed.plant;
    if (p && config.species[p.species].illegal) { bed.plant = null; lost++; }
  }
  const beforeSeeds = state.seeds.length;
  state.seeds = state.seeds.filter((s) => !config.species[s.species].illegal);
  const beforeCuttings = state.cuttings.length;
  state.cuttings = state.cuttings.filter((c) => !config.species[c.species].illegal);
  lost += (beforeSeeds - state.seeds.length) + (beforeCuttings - state.cuttings.length);
  state.heat = bm.raidHeatTo; state.heatTier = 0; state.pendingShakedown = false;
  state.showBanUntilDay = state.day + bm.raidBanDays;
  say(`A raid. The inspector's men take ${lost ? `${lost} illegal specimen${lost === 1 ? '' : 's'}` : 'what they can find'}, ${fine} sovereigns in fines, and your name off the show entries for a fortnight.`, 'raid');
}

export function advanceShow(state, config, n = 1) {
  state.show.nextDay += config.day.showIntervalDays * n;
  state.show.index += n;
  const themes = config.shows.themes;
  state.show.themeIndex = (state.show.themeIndex + 3 * n) % themes.length;
}

// ---------- heat, hiding, shakedown ----------

export function hidingFactor(state, config, bed = null) {
  let f = 1;
  if (bed) {
    const bt = bedTypeOf(config, bed);
    if (bt.heatFactor != null) f *= bt.heatFactor;
  }
  let decoy = null;
  for (const b of state.beds) {
    const bt = bedTypeOf(config, b);
    if (!bt.decoy) continue;
    const p = livingPlant(b);
    if (p && !speciesOf(config, p).illegal) decoy = decoy == null ? (bt.decoyFactor || 0.6) : Math.min(decoy, bt.decoyFactor || 0.6);
  }
  if (decoy != null) f *= decoy;
  return f;
}

export function resolveShakedown(state, config, accept) {
  if (!state.pendingShakedown) return fail('No one is waiting.');
  const bm = config.blackMarket;
  if (!accept) {
    state.pendingShakedown = false;
    addJournal(state, 'You tell him to go to the devil. He smiles, and makes a note of it.', 'dark');
    return { ok: true, message: 'Refused.' };
  }
  const cost = Math.ceil(state.heat / 2);
  if (state.reknown < cost) return fail(`He wants ${cost} Reknown. You have ${Math.floor(state.reknown)}.`);
  state.reknown -= cost;
  state.heat = bm.bribeHeatTo; state.pendingShakedown = false; state.heatTier = 0;
  state.favour += 2;
  addJournal(state, `You pay the man ${cost} Reknown. He touches his hat; the Heat cools to almost nothing. (Favour +2.)`, 'dark');
  return { ok: true, message: 'Paid.' };
}

// Favour is standing with the alley. It can be spent at the Fence on rewards
// listed in blackMarket.favourShop; every reward is data, not a code branch.
export function spendFavour(state, config, rewardId) {
  const reward = (config.blackMarket.favourShop || []).find((r) => r.id === rewardId);
  if (!reward) return fail('The Fence does not owe you that.');
  if ((state.favour || 0) < reward.cost) return fail(`That favour costs ${reward.cost} Favour. You have ${Math.floor(state.favour || 0)}.`);
  if (reward.effect === 'coolHeat') {
    state.heat = round1(Math.max(0, state.heat - (reward.amount || 0)));
    state.favour -= reward.cost;
    addJournal(state, `${reward.name}: a message is passed under a door. The alley settles its debt; Heat falls to ${state.heat}. (Favour -${reward.cost}.)`, 'dark');
  } else if (reward.effect === 'illegalSeed') {
    const pool = Object.keys(config.species).filter((id) => config.species[id].illegal);
    if (!pool.length) return fail('No illegal seed is to be had.');
    const sid = pool[randInt(state, pool.length)];
    const sp = config.species[sid];
    state.seeds.push({ species: sid, traits: rollTraits(state, config, sp) });
    state.favour -= reward.cost;
    addJournal(state, `${reward.name}: a twist of black paper changes hands. Inside is a ${sp.name} seed. (Favour -${reward.cost}.)`, 'dark');
  } else return fail('Unknown favour.');
  return { ok: true, message: reward.prose || 'Favour spent.' };
}

// ---------- shops, trading, restocking ----------

export function relTierDef(config, rel) {
  let t = config.shops.relTiers[0];
  for (const r of config.shops.relTiers) if (rel >= r.at) t = r;
  return t;
}

export function relTierIndex(config, rel) {
  let idx = 0;
  config.shops.relTiers.forEach((r, k) => { if (rel >= r.at) idx = k; });
  return idx;
}

// Relationship perks: a discount on purchases and extra stock when the Arcade
// restocks. Both are read from the current tier in config.shops.relTiers.
export function shopPrice(state, config, keeperId, item) {
  const tier = relTierDef(config, (state.shop.rel && state.shop.rel[keeperId]) || 0);
  const discount = Math.max(0, Math.min(0.9, tier.discount || 0));
  return Math.max(1, Math.round(item.price * (1 - discount)));
}

export function shopStockFor(config, rel, item) {
  const tier = relTierDef(config, rel || 0);
  return Math.max(0, (item.stock || 0) + (tier.stockBonus || 0));
}

// Raise regard after a purchase or trade and pay the once-only Workshop Insight
// for every new tier reached. Returns the last award result (or null).
export function noteRelationship(state, config, keeperId, delta) {
  const keeper = config.shops.list[keeperId];
  if (!keeper) return null;
  const rel = (state.shop.rel[keeperId] || 0) + delta;
  state.shop.rel[keeperId] = rel;
  const idx = relTierIndex(config, rel);
  const paid = typeof state.flags.merchantTiers[keeperId] === 'number' ? state.flags.merchantTiers[keeperId] : -1;
  let last = null;
  for (let k = Math.max(0, paid + 1); k <= idx; k++) {
    const tier = config.shops.relTiers[k];
    state.flags.merchantTiers[keeperId] = k;
    const res = award(state, config, {
      key: `merchant:${keeperId}:t${k}`, base: config.insight.workshop.newMerchantTier,
      channel: 'workshop', label: `new keeper tier - ${keeper.name}, ${tier.name}`, once: true,
    });
    if (res.xp > 0) {
      addJournal(state, `${keeper.keeper || keeper.name} now counts you ${tier.name}. Insight +${res.xp} (${res.channel}).`, 'insight');
      last = res;
    }
  }
  return last;
}

export function restock(state, config) {
  for (const [kid, keeper] of Object.entries(config.shops.list)) {
    const rel = state.shop.rel[kid] || 0;
    for (const item of keeper.stock || []) state.shop.stock[kid][item.id] = shopStockFor(config, rel, item);
  }
  state.glut = {};
  state.seedsSoldThisCycle = {};
}

export function shopRankOk(state, config, keeperId, item) {
  const keeper = config.shops.list[keeperId];
  const rank = rankFor(state.insight.total, config).n;
  return rank >= (keeper.rankReq || 1) && rank >= (item.rankReq || 1);
}

export function buyItem(state, config, keeperId, itemId) {
  const keeper = config.shops.list[keeperId];
  if (!keeper || !keeper.stock) return fail('Nothing is sold here.');
  const item = keeper.stock.find((s) => s.id === itemId);
  if (!item) return fail('No such item.');
  const rank = rankFor(state.insight.total, config).n;
  if (rank < (keeper.rankReq || 1)) return fail(`${keeper.name} does not deal with you yet.`);
  if (rank < (item.rankReq || 1)) return fail(`${item.name} is kept for a more experienced grower.`);
  const stock = state.shop.stock[keeperId][itemId] || 0;
  if (stock <= 0) return fail('Sold out until the next restock.');
  const price = shopPrice(state, config, keeperId, item);
  if (state.coins < price) return fail('Not enough sovereigns.');
  // apply
  if (item.kind === 'item') {
    state.inventory.items[item.itemId] = (state.inventory.items[item.itemId] || 0) + 1;
  } else if (item.kind === 'tool') {
    state.tools[item.toolId] = true;
  } else if (item.kind === 'coal') {
    if (state.boiler.coal + item.qty > config.boiler.coalMax) return fail('The coal bunker will take no more.');
    state.boiler.coal += item.qty;
  } else if (item.kind === 'seed' || item.kind === 'illegalSeed') {
    state.seeds.push({ species: item.species, traits: rollTraits(state, config, config.species[item.species]) });
  } else if (item.kind === 'service') {
    if (item.service === 'pressure') state.boiler.pressure = clamp(state.boiler.pressure + item.amount);
    else return fail('Unknown service.');
  } else return fail('Unknown goods.');

  state.coins -= price;
  state.shop.stock[keeperId][itemId] = stock - 1;
  addJournal(state, `You buy ${item.name} from ${keeper.name} for ${price} sovereigns.`, 'shop');

  // Workshop Insight: each new keeper relationship tier pays 100 once. The
  // first purchase reaches the opening "Cool" tier, preserving first dealings.
  const res = noteRelationship(state, config, keeperId, config.shops.relPerPurchase || 1);
  if (res && res.rankUp) state.pendingRankUp = res.rankUp.n;
  return { ok: true, message: `Bought ${item.name}.` };
}

export function sellPart(state, config, partId, qty = 1) {
  const have = state.parts[partId] || 0;
  const q = Math.min(have, qty);
  if (q <= 0) return fail('None of that to offer.');
  const price = (config.trade.apothecaryParts[partId] || 0) * q;
  if (price <= 0) return fail('Mrs. Wicker turns her nose up at it.');
  state.parts[partId] -= q;
  state.coins += price;
  addJournal(state, `Mrs. Wicker counts out ${price} sovereigns for ${q} × ${config.materials[partId].name}.`, 'shop');
  const res = noteRelationship(state, config, 'apothecary', config.shops.relPerTrade || 1);
  if (res && res.rankUp) state.pendingRankUp = res.rankUp.n;
  return { ok: true, message: 'Sold.' };
}

export function cuttingValue(config, entry) {
  const sp = config.species[entry.species];
  return Math.max(1, Math.round(sp.guidePrice * config.trade.cuttingValueFactor + (entry.cultivar ? 6 : 0)));
}

export function sellCutting(state, config, index) {
  const entry = state.cuttings[index];
  if (!entry) return fail('No such cutting.');
  const sp = config.species[entry.species];
  if (sp.illegal) return fail('Old Pell will not touch that. Try the alley.');
  const price = cuttingValue(config, entry);
  state.cuttings.splice(index, 1);
  state.coins += price;
  addJournal(state, `Old Pell takes the ${sp.name} cutting for ${price} sovereigns.`, 'shop');
  const res = noteRelationship(state, config, 'seedsman', config.shops.relPerTrade || 1);
  if (res && res.rankUp) state.pendingRankUp = res.rankUp.n;
  return { ok: true, message: 'Sold.' };
}

export function sellCurio(state, config, itemId) {
  const item = config.items[itemId];
  if (!item || !item.use || item.use.type !== 'vanity') return fail('The stall does not want that.');
  if ((state.inventory.items[itemId] || 0) <= 0) return fail('None left.');
  state.inventory.items[itemId]--;
  state.coins += item.use.value;
  addJournal(state, `A passer-by buys your ${item.name} for ${item.use.value} sovereigns.`, 'shop');
  return { ok: true, message: 'Sold.' };
}

// Market value of a specimen offered for sale.
export function themeMatchesPlant(config, plant, theme) {
  if (!theme) return false;
  const tags = plantTags(config, plant);
  if (theme.tags && theme.tags.some((t) => tags.includes(t))) return true;
  if (theme.trait && (plant.traits[theme.trait] || 0) >= theme.threshold) return true;
  return false;
}

export function plantQuality(config, plant) {
  const t = plant.traits;
  let q = (0.55 + 0.45 * (t.bloomSize || 50) / 100 + (t.scent || 30) / 400) * (1 + (t.variegation || 0) / 300) * (0.6 + 0.4 * plant.vigour / 100) * (1 - plant.severity / 250);
  if (plant.cultivar) q *= 1.25;
  return q;
}

export function marketValue(state, config, plant, channel = 'stall') {
  const sp = speciesOf(config, plant);
  const m = config.market;
  let price = sp.guidePrice * plantQuality(config, plant) * (m.stallFactor == null ? 1 : m.stallFactor);
  if (channel === 'stall') {
    if (themeMatchesPlant(config, plant, currentTheme(state, config))) price *= m.themeMult || 1.5;
    const sold = state.glut[plant.species] || 0;
    price *= Math.max(m.glutMin || 0.35, 1 - sold * (m.glutStep || 0.2));
  } else if (channel === 'wardian') {
    price *= m.wardianMult || 1.6;
  } else if (channel === 'auction') {
    price *= m.auctionMult || 1.25;
  } else if (channel === 'fence') {
    price *= sp.fenceMult || m.fenceMultDefault || 3.0;
  }
  return Math.max(1, Math.round(price));
}

export function marketChannels(state, config, plant) {
  const sp = speciesOf(config, plant);
  const out = [];
  if (plant.dead || !isBloom(config, plant)) return out;
  if (!sp.illegal) {
    out.push({ id: 'stall', label: 'Market stall', price: marketValue(state, config, plant, 'stall') });
    if (unlocked(state, config, 'wardian')) out.push({ id: 'wardian', label: 'Wardian case', price: marketValue(state, config, plant, 'wardian') });
    if (unlocked(state, config, 'auction') && plant.cultivar) out.push({ id: 'auction', label: 'Auction house', price: marketValue(state, config, plant, 'auction') });
  } else if (unlocked(state, config, 'blackMarket')) {
    out.push({ id: 'fence', label: 'The Fence', price: marketValue(state, config, plant, 'fence') });
  }
  return out;
}

export function sellPlant(state, config, bedIndex, channel = 'stall') {
  const bed = state.beds[bedIndex];
  const plant = bed && bed.plant;
  if (!plant) return fail('That bay is empty.');
  if (plant.dead) return fail('No one will buy a husk.');
  const sp = speciesOf(config, plant);
  if (!isBloom(config, plant)) return fail('The specimen must be in bloom before it can be sold.');
  if (channel === 'fence') {
    if (!unlocked(state, config, 'blackMarket')) return fail('You do not yet know the alley.');
    if (!sp.illegal) return fail('The Fence has no interest in honest flowers.');
  } else if (sp.illegal) {
    return fail('You cannot sell that in daylight. Try the Fence.');
  } else if (channel === 'wardian' && !unlocked(state, config, 'wardian')) {
    return fail('The Wardian case is unlocked at Rank 8.');
  } else if (channel === 'auction' && (!unlocked(state, config, 'auction') || !plant.cultivar)) {
    return fail('Only named cultivars may go to auction, at Rank 10.');
  } else if (!['stall', 'wardian', 'auction'].includes(channel)) {
    return fail('Unknown market.');
  }
  const price = marketValue(state, config, plant, channel);
  const name = plantDisplay(plant, config);
  state.coins += price;
  state.stats.sold++;
  bed.plant = null;

  if (channel === 'stall') state.glut[plant.species] = (state.glut[plant.species] || 0) + 1;

  if (sp.illegal) {
    const bm = config.blackMarket;
    const heat = sp.heatSale * hidingFactor(state, config, bed);
    state.heat = round1(state.heat + heat);
    const fav = bm.favourPerSale;
    state.favour += fav;
    state.reknown = Math.max(0, round1(state.reknown - fav * bm.reknownLossPerFavour));
    addJournal(state, `The Fence pays ${price} sovereigns for the ${name}. The money is warm and the alley is very quiet. (Favour +${fav}.)`, 'dark');
    return { ok: true, message: `Sold for ${price} sovereigns.`, price, xp: 0 };
  }

  const ratio = price / sp.guidePrice;
  const mk = config.insight.market;
  let xpBase = mk.base * Math.pow(ratio, mk.exponent);
  if (channel === 'auction') xpBase *= mk.auctionMultiplier || 1.25;
  const res = award(state, config, { key: `sale:${plant.species}`, base: xpBase, channel: 'market', label: `market sale — ${name}` });
  if (channel === 'wardian') {
    const ship = award(state, config, { key: 'shipment:first', base: config.insight.workshop.firstShipment, channel: 'workshop', label: 'first Wardian shipment', once: true, decay: false });
    if (ship.xp > 0) addJournal(state, `The case is sealed and carried to the coach. Insight +${ship.xp} (${ship.channel}).`, 'insight');
    state.stats.shipped = (state.stats.shipped || 0) + 1;
  }
  addJournal(state, `The ${name} is sold at the ${channel === 'auction' ? 'auction house' : channel === 'wardian' ? 'Wardian case' : 'market stall'} for ${price} sovereigns.${res.xp > 0 ? ` Insight +${res.xp} (${res.channel}).` : ''}`, 'market');
  if (res.rankUp) state.pendingRankUp = res.rankUp.n;
  return { ok: true, message: `Sold for ${price} sovereigns.`, price, xp: res.xp };
}

// ---------- beds, boiler controls ----------

export function bedUnlocked(state, config, typeId) {
  const bt = config.bedTypes[typeId];
  if (!bt) return false;
  if (bt.unlock === 'rank1') return true;
  return unlocked(state, config, bt.unlock);
}

export function nextBedSlot(state, config) {
  return config.bedSlots[state.beds.length] || null;
}

export function bedCost(state, config, typeId) {
  const slot = nextBedSlot(state, config);
  if (!slot) return null;
  const bt = config.bedTypes[typeId];
  return Math.max(0, Math.round(slot.cost * (bt.costMul || 1)));
}

export function buyBed(state, config, typeId) {
  const index = state.beds.length;
  const slot = config.bedSlots[index];
  if (!slot) return fail('The glasshouse can hold no more bays.');
  const bt = config.bedTypes[typeId];
  if (!bt) return fail('Unknown bed.');
  const rank = rankFor(state.insight.total, config).n;
  if (rank < slot.rankReq) return fail(index < 4 ? `The frame for a third bay is raised at Rank ${slot.rankReq} (Journeyman Grower).` : `The annexe is opened at Rank ${slot.rankReq} (Curator).`);
  if (!bedUnlocked(state, config, typeId)) return fail(`${bt.name} is unlocked at a higher rank.`);
  const cost = bedCost(state, config, typeId);
  if (state.coins < cost) return fail(`You need ${cost} sovereigns for that bed.`);
  state.coins -= cost;
  state.beds.push({ id: `bay${index}`, type: typeId, plant: null });
  addJournal(state, `A ${bt.name} is built in the glasshouse for ${cost} sovereigns. ${bt.desc}`, 'shop');
  let rankUp = null;
  if (!state.flags.structures[typeId]) {
    state.flags.structures[typeId] = true;
    const res = award(state, config, { key: `structure:${typeId}`, base: config.insight.workshop.newStructure, channel: 'workshop', label: `new structure — ${bt.name}`, once: true });
    if (res.xp > 0) addJournal(state, `A new structure in the house. Insight +${res.xp} (${res.channel}).`, 'insight');
    rankUp = res.rankUp;
  }
  if (rankUp) state.pendingRankUp = rankUp.n;
  return { ok: true, message: `Built ${bt.name}.` };
}

export function setValve(state, config, v) {
  v = Number(v);
  if (!config.boiler.valves[String(v)]) return fail('No such valve setting.');
  if (!unlocked(state, config, 'pressureBudget')) return fail('The pressure budget and valves are unlocked at Rank 5 (Graftsmith).');
  state.boiler.valve = v;
  addJournal(state, `You set the boiler valve to ${config.boiler.valves[String(v)].name}.`, 'act');
  return { ok: true, message: 'Valve set.' };
}

// ---------- grafting, propagation ----------

export function graft(state, config, bedA, bedB) {
  if (!unlocked(state, config, 'grafting')) return fail('Grafting is unlocked at Rank 4 (Journeyman Grower).');
  if (bedA === bedB) return fail('Choose two different specimens.');
  const a = livingPlant(state.beds[bedA]); const b = livingPlant(state.beds[bedB]);
  if (!a || !b) return fail('Both bays must hold a living specimen.');
  if (a.growth < 25 || b.growth < 25) return fail('Both parents must be at least growing stage.');
  if (actionsLeft(state, config) <= 0) return fail("The day's strength is spent. End the day and take your rest.");
  const spA = speciesOf(config, a); const spB = speciesOf(config, b);
  const g = config.grafting;
  const traits = {};
  for (const k of Object.keys(spA.traits)) {
    const va = a.traits[k]; const vb = b.traits[k];
    if (typeof va === 'number' || typeof vb === 'number') {
      const base = ((Number(va) || 0) + (Number(vb) || 0)) / 2;
      traits[k] = clamp(Math.round(base + randRange(state, -g.jitter, g.jitter)), 1, 100);
    } else traits[k] = (a.traits[k] || va) || vb;
  }
  if (a.modified || b.modified) traits.hardiness = clamp((traits.hardiness || 40) - 5, 1, 100);
  const mixed = a.species !== b.species;
  let rarity = Math.min(7, Math.max(spA.rarity, spB.rarity) + (mixed ? g.rarityBonusMixedSpecies : 0));
  if (unlocked(state, config, 'legendary')) rarity = Math.min(7, rarity + 1); // Greenwright: deliberate hybridisation
  const tags = new Set([...plantTags(config, a), ...plantTags(config, b)]);
  // name
  const used = new Set(); state.beds.forEach((bd) => { if (bd.plant && bd.plant.cultivar) used.add(bd.plant.cultivar.name); });
  let name = '';
  for (let tries = 0; tries < 20; tries++) {
    name = rngPick(state, g.namePrefixes) + rngPick(state, g.nameSuffixes);
    if (!used.has(name)) break;
  }
  const gen = Math.max((a.cultivar && a.cultivar.generation) || 1, (b.cultivar && b.cultivar.generation) || 1) + 1;
  const child = makePlant(state, config, a.species, {
    traits, growth: g.startGrowth, vigour: g.startVigour,
    cultivar: { name, parents: [plantDisplay(a, config), plantDisplay(b, config)], generation: gen },
    extraTags: [...tags],
  });
  child.rarity = rarity;
  // place in bed A, empty bed B
  state.beds[bedA].plant = child;
  state.beds[bedB].plant = null;
  state.actionsUsed++;
  addJournal(state, `You graft the ${plantDisplay(a, config)} to the ${plantDisplay(b, config)}. What wakes in ${bedName(state, bedA)} is neither: a ${name}.`, 'act');
  let rankUp = null;
  if (!state.flags.once.firstGraft) {
    const res = award(state, config, { key: 'graft:first', base: config.insight.workshop.firstGraft, channel: 'workshop', label: 'first successful graft', once: true });
    if (res.xp > 0) addJournal(state, `A new cultivar is entered in your own hand. Insight +${res.xp} (${res.channel}).`, 'insight');
    rankUp = res.rankUp;
  }
  if (rankUp) state.pendingRankUp = rankUp.n;
  return { ok: true, message: `The ${name} is born.`, name };
}

// ---------- pests: capture ----------

export function captureZones(state, config, useLamp = false) {
  const c = config.pests.capture;
  let live = c.zoneBase;
  if (state.tools.net) live += c.netBonus;
  if (state.tools.tweezers) live += c.tweezersBonus;
  if (useLamp && (state.inventory.items.pheromone_lamp || 0) > 0) live += c.lampBonus;
  live = Math.min(0.72, live);
  const killStart = Math.max(0, 0.5 - live / 2 - c.killHalfWidth);
  const killEnd = Math.min(1, 0.5 + live / 2 + c.killHalfWidth);
  return { liveStart: 0.5 - live / 2, liveEnd: 0.5 + live / 2, killStart, killEnd, live };
}

export function resolveCapture(state, config, bedIndex, pestId, outcome, useLamp = false) {
  const bed = state.beds[bedIndex];
  const plant = livingPlant(bed);
  if (!plant) return fail('There is nothing living there.');
  const entry = (plant.pests || []).find((p) => p.pestId === pestId && p.count > 0);
  if (!entry) return fail('The pest is gone.');
  if (outcome === 'miss') {
    state.actionsUsed++;
    if (useLamp) consumeItem(state, 'pheromone_lamp');
    addJournal(state, `The ${config.pests.list[pestId].name} slips the ${state.tools.net ? 'net' : 'hand'} and is gone into the rafters.`, 'pest');
    return { ok: true, message: 'It got away.', outcome };
  }
  if (useLamp) consumeItem(state, 'pheromone_lamp');
  const def = config.pests.list[pestId];
  entry.count -= 1;
  plant.pests = plant.pests.filter((p) => p.count > 0);
  state.actionsUsed++;
  state.stats.pestsCaught = (state.stats.pestsCaught || 0) + 1;
  if (outcome === 'live') {
    addParts(state, def.parts);
    if (!state.codex.pests[pestId]) {
      state.codex.pests[pestId] = { seen: true, live: 1 };
      const res = award(state, config, { key: `codex:${pestId}`, base: config.insight.workshop.codexDiscovery, channel: 'workshop', label: `new entry in the Pest Codex — ${def.name}`, once: true });
      addJournal(state, `Live capture: a ${def.name}, intact. The Codex has a new page.${res.xp > 0 ? ` Insight +${res.xp} (${res.channel}).` : ''}`, 'pest');
      if (res.rankUp) state.pendingRankUp = res.rankUp.n;
    } else {
      state.codex.pests[pestId].live = (state.codex.pests[pestId].live || 0) + 1;
      addJournal(state, `Live capture: a ${def.name}, every part intact.`, 'pest');
    }
  } else {
    addParts(state, def.scraps);
    addJournal(state, `The ${def.name} is killed in the taking. You salvage scraps.`, 'pest');
  }
  return { ok: true, message: outcome === 'live' ? 'Live capture.' : 'Killed; scraps only.', outcome };
}

function consumeItem(state, itemId) {
  if ((state.inventory.items[itemId] || 0) > 0) state.inventory.items[itemId]--;
}

// ---------- crafting ----------

export function canCraft(state, config, recipe) {
  for (const [id, qty] of Object.entries(recipe.needs)) {
    const have = (state.parts[id] || 0) + (state.inventory.items[id] || 0);
    if (have < qty) return false;
  }
  return true;
}

export function craft(state, config, recipeId) {
  if (!unlocked(state, config, 'workshop')) return fail('The workshop bench is unlocked at Rank 5 (Graftsmith).');
  const recipe = config.recipes.find((r) => r.id === recipeId);
  if (!recipe) return fail('No such recipe.');
  if (rankFor(state.insight.total, config).n < (recipe.rankReq || 1)) return fail('That recipe is beyond you yet.');
  if (!canCraft(state, config, recipe)) return fail('Not enough parts or reagents.');
  for (const [id, qty] of Object.entries(recipe.needs)) {
    let need = qty;
    const fromInv = Math.min(state.inventory.items[id] || 0, need);
    if (fromInv > 0) { state.inventory.items[id] -= fromInv; need -= fromInv; }
    if (need > 0) state.parts[id] = (state.parts[id] || 0) - need;
  }
  if (recipe.gives.item) state.inventory.items[recipe.gives.item] = (state.inventory.items[recipe.gives.item] || 0) + (recipe.gives.qty || 1);
  if (recipe.gives.tool) state.tools[recipe.gives.tool] = true;
  state.stats.crafts = (state.stats.crafts || 0) + 1;
  addJournal(state, `You work at the bench and make: ${recipe.name}.`, 'act');
  let rankUp = null;
  if (!state.flags.recipes[recipe.id]) {
    state.flags.recipes[recipe.id] = true;
    const res = award(state, config, { key: `recipe:${recipe.id}`, base: config.insight.workshop.newRecipe, channel: 'workshop', label: `new recipe — ${recipe.name}`, once: true });
    if (res.xp > 0) addJournal(state, `A new thing, made by your own hands. Insight +${res.xp} (${res.channel}).`, 'insight');
    rankUp = res.rankUp;
  }
  if (rankUp) state.pendingRankUp = rankUp.n;
  return { ok: true, message: `Made ${recipe.name}.` };
}

// ---------- patron commissions ----------

export function ensurePatron(state, config) {
  if (!unlocked(state, config, 'patron')) return null;
  if (state.patron && state.day <= state.patron.deadlineDay) return state.patron;
  const list = config.patron.commissions;
  const idx = Math.floor(rand(state) * list.length);
  state.patron = { commission: list[idx].id, index: idx, offeredDay: state.day, deadlineDay: state.day + config.patron.refreshDays };
  addJournal(state, `The Patron's Agent has left a card on the staging: "${list[idx].title}".`, 'shop');
  return state.patron;
}

export function commissionDef(state, config) {
  if (!state.patron) return null;
  return config.patron.commissions[state.patron.index] || null;
}

export function commissionMeets(config, plant, comm) {
  if (!plant || plant.dead || !isBloom(config, plant)) return false;
  const r = comm.requires || {};
  if (r.tag && !plantTags(config, plant).includes(r.tag)) return false;
  if (r.minBloomSize && (plant.traits.bloomSize || 0) < r.minBloomSize) return false;
  if (r.minScent && (plant.traits.scent || 0) < r.minScent) return false;
  if (r.minRarity) { const sp = speciesOf(config, plant); const rar = plant.rarity || sp.rarity; if (rar < r.minRarity) return false; }
  return true;
}

export function deliverCommission(state, config, bedIndex) {
  const comm = commissionDef(state, config);
  if (!comm) return fail('No commission is open.');
  const plant = livingPlant(state.beds[bedIndex]);
  if (!commissionMeets(config, plant, comm)) return fail('That specimen does not answer the commission.');
  const name = plantDisplay(plant, config);
  state.beds[bedIndex].plant = null;
  state.coins += comm.coins;
  state.reknown += comm.reknown;
  state.patron = null;
  addJournal(state, `Lady Vane's agent takes the ${name} for "${comm.title}": ${comm.coins} sovereigns and ${comm.reknown} Reknown.`, 'shop');
  let rankUp = null;
  if (!state.flags.once.firstCommission) {
    const res = award(state, config, { key: 'commission:first', base: config.insight.workshop.firstCommission, channel: 'workshop', label: 'first patron commission', once: true });
    if (res.xp > 0) addJournal(state, `The Patron will remember the name. Insight +${res.xp} (${res.channel}).`, 'insight');
    rankUp = res.rankUp;
  }
  ensurePatron(state, config);
  if (rankUp) state.pendingRankUp = rankUp.n;
  return { ok: true, message: 'Commission delivered.' };
}

// ---------- shows ----------

export function themeScore(config, plant, theme) {
  if (!theme) return 0;
  const tags = plantTags(config, plant);
  if (theme.tags && theme.tags.some((t) => tags.includes(t))) return theme.bonus || 30;
  if (theme.trait && (plant.traits[theme.trait] || 0) >= theme.threshold) return theme.bonus || 30;
  return 0;
}

export function scorePlant(state, config, plant, theme = null) {
  const sp = speciesOf(config, plant); const wt = config.shows.weights;
  const th = theme || currentTheme(state, config);
  const form = (plant.traits.bloomSize || 0) * wt.bloomSize;
  const conditionScore = (plant.vigour * wt.vigour + (100 - plant.severity) * wt.severity) * wt.condition;
  const rarity = (plant.rarity || sp.rarity) * wt.rarity;
  const themeBonus = themeScore(config, plant, th);
  const cultivarBonus = plant.cultivar ? (wt.cultivarBonus || 4) : 0;
  const variegationBonus = Math.min(3, (plant.traits.variegation || 0) / (wt.variegationDivisor || 20));
  const lure = plant.lure ? (wt.lureBonus || 10) : 0;
  const total = Math.round((form + conditionScore + rarity + themeBonus + cultivarBonus + variegationBonus + lure) * 10) / 10;
  return { total, form: round1(form), condition: round1(conditionScore), rarity: round1(rarity), theme: themeBonus, cultivar: cultivarBonus, variegation: round1(variegationBonus), lure, themeName: th ? th.name : '' };
}

function rollReward(state, config) {
  const entries = config.shows.rewardTable.map((r) => ({ ...r }));
  const chosen = weightedPick(state, entries);
  if (!chosen) return null;
  if (chosen.type === 'seed') {
    const sp = config.species[chosen.species];
    for (let i = 0; i < (chosen.qty || 1); i++) state.seeds.push({ species: chosen.species, traits: rollTraits(state, config, sp) });
    return `a packet of ${sp.name} seed`;
  }
  if (chosen.type === 'item') {
    state.inventory.items[chosen.itemId] = (state.inventory.items[chosen.itemId] || 0) + (chosen.qty || 1);
    return `${chosen.qty || 1} × ${config.items[chosen.itemId].name}`;
  }
  if (chosen.type === 'coal') { state.boiler.coal = Math.min(config.boiler.coalMax, state.boiler.coal + chosen.qty); return `${chosen.qty} lumps of coal`; }
  if (chosen.type === 'reknown') { state.reknown += chosen.qty; return `${chosen.qty} Reknown`; }
  return null;
}

// A correspondence Show Card is re-scored locally under the current show's
// theme and rules. Its sender cannot smuggle in a score: only the plant's
// claimed form is trusted, and that is clamped when the card is decoded.
export function showCardPlant(config, card) {
  const sp = config.species[card.sp];
  if (!sp) return null;
  return {
    species: card.sp,
    traits: { ...sp.traits, ...(card.t || {}) },
    vigour: 100, severity: 0, growth: 100, dead: false,
    rarity: card.r || sp.rarity,
    cultivar: card.cv ? { name: card.cv, parents: null, generation: 1 } : null,
    extraTags: card.x && card.x.length ? card.x : null,
    lure: !!card.l,
    pests: [], implants: [], modified: false,
  };
}

export function scoreShowCard(config, card, theme) {
  const plant = showCardPlant(config, card);
  if (!plant) return { total: 0, form: 0, condition: 0, rarity: 0, theme: 0, cultivar: 0, variegation: 0, lure: 0 };
  return scorePlant(null, config, plant, theme);
}

export function enterShow(state, config, bedIndex) {
  if (state.day !== state.show.nextDay) return fail(state.day < state.show.nextDay ? `The show opens on Day ${state.show.nextDay}.` : 'The show has closed.');
  if (state.day < (state.showBanUntilDay || 0)) return fail(`You are barred from the shows until Day ${state.showBanUntilDay}.`);
  const plant = livingPlant(state.beds[bedIndex]);
  if (!plant) return fail('Choose a living specimen.');
  if (!isBloom(config, plant)) return fail('The judges want a specimen in full bloom.');
  const { circuit, index: ci } = currentCircuit(state, config);
  const theme = currentTheme(state, config);
  const fee = config.shows.entryFee[ci] != null ? config.shows.entryFee[ci] : 3;
  if (state.coins < fee) return fail(`The entry fee is ${fee} sovereigns.`);

  state.coins -= fee;
  state.stats.showsEntered = (state.stats.showsEntered || 0) + 1;
  const playerName = plantDisplay(plant, config);
  const breakdown = scorePlant(state, config, plant, theme);
  let playerScore = breakdown.total;
  if (plant.modified) playerScore = Math.round(playerScore * 10) / 10;

  const rivals = config.shows.rivalRoster.map((r, i) => {
    const variance = (rand(state) * 2 - 1) * r.variance;
    const score = Math.round(r.base * (circuit.rivalScale || 1) * (1 + variance + ci * 0.0) * 10) / 10;
    return { id: r.id, name: r.name, species: config.species[r.species].name, score, line: r.line, rival: r };
  });

  // Correspondence rivals: Show Cards imported from other growers. They are
  // scored from the card's claimed bloom under today's theme; nothing else in
  // the economy or rival-unlock arcs is affected.
  const correspondence = [];
  for (const card of (state.share && state.share.cards) || []) {
    const sp = config.species[card.sp];
    if (!sp) continue;
    const sc = scoreShowCard(config, card, theme);
    correspondence.push({
      id: `card:${card.id}`, cardId: card.id, from: card.from, name: `${card.from} — ${card.n}`,
      species: sp.name, score: sc.total, line: card.note || 'A card sent from another glasshouse.', correspondence: true,
    });
  }

  // Scandal check for modified specimens
  let scandal = false;
  if (plant.modified) {
    const ch = config.implants.scandalChance + Math.max(0, plant.implants.length - 1) * config.implants.scandalExtraPerImplant;
    scandal = chance(state, ch);
  }

  const standings = [{ id: 'player', name: 'You', species: plant.cultivar ? `${playerName} (${speciesOf(config, plant).name})` : playerName, score: playerScore, isPlayer: true }, ...rivals.map(({ rival, ...rest }) => rest), ...correspondence];
  standings.sort((a, b) => b.score - a.score || (a.isPlayer ? -1 : 1));
  const placement = standings.findIndex((s) => s.isPlayer) + 1;

  let purse = 0, reknown = 0, reward = null;
  if (scandal) {
    const loss = config.implants.scandalReknownLoss;
    state.reknown = Math.max(0, round1(state.reknown - loss));
    state.showBanUntilDay = state.day + config.implants.scandalBanDays;
    addJournal(state, `SCANDAL. The judges find brass in the ${playerName} and strike it from the rolls. You lose ${loss} Reknown and are barred from the shows for ${config.implants.scandalBanDays} days.`, 'raid');
  } else if (placement <= 3) {
    purse = circuit.purse[placement - 1]; reknown = circuit.reknown[placement - 1];
    state.coins += purse; state.reknown += reknown;
    if (placement === 1) reward = rollReward(state, config);
    addJournal(state, `${circuit.name}: the ${playerName} takes ${ordinal(placement)} place. Purse ${purse} sovereigns, Reknown +${reknown}.${reward ? ` The committee also presses on you ${reward}.` : ''}`, 'show');
  } else {
    addJournal(state, `${circuit.name}: the ${playerName} is not placed. Score ${playerScore}, ${ordinal(placement)} of ${standings.length}.`, 'show');
  }

  if (!scandal) state.stats.bestPlacement = state.stats.bestPlacement ? Math.min(state.stats.bestPlacement, placement) : placement;

  // Rival arcs
  const beaten = [];
  for (const r of rivals) {
    if (playerScore > r.score && !scandal) {
      state.show.rivalWins[r.id] = (state.show.rivalWins[r.id] || 0) + 1;
      beaten.push(r.name);
      const win = state.show.rivalWins[r.id];
      if (win >= config.shows.beatUnlockAt && !state.flags.once[`rival:${r.id}`]) {
        state.flags.once[`rival:${r.id}`] = true;
        const sp = config.species[r.rival.unlockSpecies];
        state.cuttings.push({ species: r.rival.unlockSpecies, traits: rollTraits(state, config, sp), cultivar: null, from: r.name });
        addJournal(state, r.rival.unlockText, 'show');
      }
    }
  }

  state.show.lastResult = {
    day: state.day, circuit: circuit.name, circuitId: circuit.id, theme: theme.name, themeId: theme.id,
    standings, placement, purse, reknown, scandal, reward, entryFee: fee,
    playerName, playerScore, breakdown, beaten, cardsEntered: correspondence.length,
  };
  advanceShow(state, config, 1);
  plant.lure = false;

  // Clear pending rank-up flag for any awards granted? Shows give no direct Insight.
  return { ok: true, result: state.show.lastResult };
}

export function ordinal(n) { return n === 1 ? 'first' : n === 2 ? 'second' : n === 3 ? 'third' : `${n}th`; }

export function rankInfo(state, config) {
  const rank = rankFor(state.insight.total, config);
  const next = nextRank(state.insight.total, config);
  return { rank, next, total: state.insight.total, progress: next ? (state.insight.total - rank.at) / (next.at - rank.at) : 1 };
}

export function relTier(config, rel) {
  let t = config.shops.relTiers[0];
  for (const r of config.shops.relTiers) if (rel >= r.at) t = r;
  return t.name;
}
