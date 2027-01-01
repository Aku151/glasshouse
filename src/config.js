// Loads config.json once. No network beyond the game's own static files.

export async function loadConfig() {
  let res;
  try {
    res = await fetch('config.json', { cache: 'no-store' });
  } catch (e) {
    throw new Error('The house plans could not be fetched. If you opened index.html straight from disk, browsers refuse to load files this way — serve the folder with a small static server, or open the online copy.');
  }
  if (!res.ok) throw new Error(`config.json could not be read (HTTP ${res.status}).`);
  const cfg = await res.json();
  validateConfig(cfg);
  return cfg;
}

export function validateConfig(cfg) {
  const need = ['meta', 'save', 'day', 'start', 'ranks', 'unlocks', 'insight', 'boiler', 'actions', 'weather', 'afflictions', 'species', 'bedTypes', 'bedSlots', 'pests', 'items', 'shops', 'shows', 'grafting', 'market', 'blackMarket', 'patron', 'recipes', 'trade'];
  for (const k of need) if (!(k in cfg)) throw new Error(`config.json is missing the "${k}" section.`);
  if (!cfg.weather.types[cfg.start ? 'fair' : '']) return;
  if (!cfg.species[cfg.start.species]) throw new Error('config.json names a starting species that does not exist.');
  for (const c of Object.keys(cfg.afflictions)) {
    if (!['water', 'mist', 'stoke'].includes(cfg.afflictions[c].treatment)) throw new Error(`affliction "${c}" has no valid treatment.`);
  }
}
