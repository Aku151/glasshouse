// Pure helpers for the full-screen glasshouse view and its old worktables.
// No DOM, no Three.js: safe to import from Node tests and from the UI.

// The eight spare old tables behind the growing benches, in the same order as
// BG_TABLES in three-render.js (0-3 front rising row, 4-7 back row).
export const OLD_TABLES = [
  { index: 0, numeral: 'I', row: 'Front row', junk: 'A cracked terracotta pot, spilled soil and a scatter of shards.' },
  { index: 1, numeral: 'II', row: 'Front row', junk: 'A stack of damp ledgers, a chipped cup and grey cobwebs.' },
  { index: 2, numeral: 'III', row: 'Front row', junk: 'A clutter of dusty bottles, loose corks and a crust of old tonic.' },
  { index: 3, numeral: 'IV', row: 'Front row', junk: 'Coils of gardener’s twine and a pitted pruning blade.' },
  { index: 4, numeral: 'V', row: 'Back row', junk: 'Three seed trays of dry stems and faded paper labels.' },
  { index: 5, numeral: 'VI', row: 'Back row', junk: 'Stacked terracotta saucers and a tipped glazed bowl.' },
  { index: 6, numeral: 'VII', row: 'Back row', junk: 'A split burlap sack, spilling pale bone meal over the boards.' },
  { index: 7, numeral: 'VIII', row: 'Back row', junk: 'A rusted lantern and a handful of forgotten hand tools.' },
];

// Wrap a step through a list (used for Previous / Next workbench or old table).
export function stepIndex(current, delta, count) {
  if (!(count > 0)) return -1;
  const n = Number.isFinite(Number(current)) ? Math.trunc(Number(current)) : 0;
  const d = Number.isFinite(Number(delta)) ? Math.trunc(Number(delta)) : 0;
  return ((n + d) % count + count) % count;
}

function ensureRoom(state) {
  if (!state.room) state.room = { tables: [], desks: {} };
  if (!Array.isArray(state.room.tables)) state.room.tables = [];
  if (!state.room.desks) state.room.desks = {};
  return state.room;
}

export function oldTableTidied(state, index) {
  return !!(state && state.room && Array.isArray(state.room.tables) && state.room.tables[index]);
}

// Clear every piece of junk from one of the eight old tables. Free housekeeping:
// it only touches the cosmetic state.room flags and returns whether anything changed.
export function tidyOldTable(state, index) {
  if (!state || !OLD_TABLES[index]) return false;
  const room = ensureRoom(state);
  if (room.tables[index]) return false;
  room.tables[index] = true;
  return true;
}

// Clear both loose-junk corners of a growing workbench (room view housekeeping).
export function tidyWorkbench(state, bayIndex) {
  if (!state || !Number.isInteger(bayIndex) || bayIndex < 0) return false;
  const room = ensureRoom(state);
  const flags = Array.isArray(room.desks[bayIndex]) ? room.desks[bayIndex] : (room.desks[bayIndex] = []);
  let changed = false;
  for (let k = 0; k < 6; k++) { if (!flags[k]) { flags[k] = true; changed = true; } }
  return changed;
}

// One piece of clutter on the close-up desk (or a single flag) tidied away.
export function tidyDeskPiece(state, bayIndex, junkIndex) {
  if (!state || !Number.isInteger(bayIndex) || bayIndex < 0 || !Number.isInteger(junkIndex) || junkIndex < 0) return false;
  const room = ensureRoom(state);
  const flags = Array.isArray(room.desks[bayIndex]) ? room.desks[bayIndex] : (room.desks[bayIndex] = []);
  if (flags[junkIndex]) return false;
  flags[junkIndex] = true;
  return true;
}
