// Persistence: one localStorage slot. All failures are swallowed and reported as "no save".

import { tenancyCode, cleanText } from './share.js';

export function readSave(key) {
  try {
    const raw = globalThis.localStorage && globalThis.localStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !Array.isArray(data.beds) || !data.insight) return null;
    return data;
  } catch (e) { return null; }
}

export function writeSave(key, state) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch (e) { return false; }
}

export function clearSave(key) {
  try { globalThis.localStorage.removeItem(key); return true; } catch (e) { return false; }
}

export function migrate(state, config) {
  if (!state) return null;
  if (state.schema !== config.save.schema) return null;
  // Defensive fill of fields added after a save was written.
  state.flags = state.flags || { once: {}, merchantTiers: {}, structures: {}, recipes: {} };
  state.flags.once = state.flags.once || {};
  // Before keeper tiers were itemised, a boolean recorded only the first
  // dealings (tier 0). Convert old saves so the next tier pays correctly.
  state.flags.merchantTiers = state.flags.merchantTiers || {};
  for (const [kid, v] of Object.entries(state.flags.merchantTiers)) {
    if (v === true) state.flags.merchantTiers[kid] = 0;
    else if (v === false || v == null) delete state.flags.merchantTiers[kid];
  }
  state.sopor = state.sopor || null;
  state.snapBite = state.snapBite || null;
  state.apprenticeRestDays = state.apprenticeRestDays || 0;
  state.inventory = state.inventory || { items: {} };
  state.inventory.items = state.inventory.items || {};
  state.parts = state.parts || {};
  state.cuttings = state.cuttings || [];
  state.seeds = state.seeds || [];
  state.codex = state.codex || { pests: {} };
  state.codex.pests = state.codex.pests || {};
  state.glut = state.glut || {};
  state.show = state.show || {};
  state.shop = state.shop || {};
  state.shop.rel = state.shop.rel || {};
  state.shop.stock = state.shop.stock || {};
  state.journal = state.journal || [];
  state.awards = state.awards || {};
  state.learned = state.learned || {};
  // Saves written before async multiplayer existed get a portable tenancy code
  // seeded from the point in their random stream they were saved at. New games
  // carry their true starting seed in state.share.seed.
  state.share = state.share || {};
  if (typeof state.share.seed !== 'number') state.share.seed = state.rngState >>> 0;
  // Recomputed each load so a config update gives the save a code valid under
  // the rules it is now being played with, while keeping the same seed.
  state.share.code = tenancyCode(config, state.share.seed);
  state.share.displayName = cleanText(state.share.displayName, 24);
  state.share.weekly = state.share.weekly || null;
  state.share.challengeFrom = state.share.challengeFrom || null;
  state.share.cards = Array.isArray(state.share.cards) ? state.share.cards : [];
  state.share.board = Array.isArray(state.share.board) ? state.share.board : [];
  state.room = state.room || { tables: [], desks: {} };
  state.room.tables = Array.isArray(state.room.tables) ? state.room.tables : [];
  state.room.desks = state.room.desks || {};
  for (const bed of state.beds) {
    if (bed.plant) {
      bed.plant.pests = bed.plant.pests || [];
      bed.plant.implants = bed.plant.implants || [];
      bed.plant.extraTags = bed.plant.extraTags || null;
    }
  }
  return state;
}
