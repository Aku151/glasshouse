// Persistence: one localStorage slot. All failures are swallowed and reported as "no save".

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
  for (const bed of state.beds) {
    if (bed.plant) {
      bed.plant.pests = bed.plant.pests || [];
      bed.plant.implants = bed.plant.implants || [];
      bed.plant.extraTags = bed.plant.extraTags || null;
    }
  }
  return state;
}
