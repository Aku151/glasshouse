import test from 'node:test';
import assert from 'node:assert/strict';
import { OLD_TABLES, stepIndex, oldTableTidied, tidyOldTable, tidyWorkbench, tidyDeskPiece } from '../src/room-logic.js';
import { newGame } from '../src/rules.js';
import { migrate } from '../src/state.js';

test('there are eight old worktables, each with its own junk description', async () => {
  const fs = await import('node:fs');
  const url = new URL('../config.json', import.meta.url);
  const c = JSON.parse(fs.readFileSync(url, 'utf8'));
  assert.equal(OLD_TABLES.length, 8);
  assert.deepEqual(OLD_TABLES.map((t) => t.index), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(OLD_TABLES.map((t) => t.numeral), ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);
  assert.equal(new Set(OLD_TABLES.map((t) => t.junk)).size, 8, 'every old table reads differently');
  assert.ok(OLD_TABLES.every((t) => t.row === 'Front row' || t.row === 'Back row'));
  const s = newGame(c, { seed: 1 });
  assert.equal(s.room.tables.length, 8);
});

test('stepIndex wraps both ways and survives odd input', () => {
  assert.equal(stepIndex(0, -1, 8), 7);
  assert.equal(stepIndex(7, 1, 8), 0);
  assert.equal(stepIndex(2, 1, 2), 1);
  assert.equal(stepIndex(1, 1, 2), 0);
  assert.equal(stepIndex(5, -3, 8), 2);
  assert.equal(stepIndex(NaN, 1, 8), 1);
  assert.equal(stepIndex(0, 1, 0), -1);
});

test('tidying old tables and workbenches only changes cosmetic room flags, and is idempotent', async () => {
  const fs = await import('node:fs');
  const c = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
  const s = newGame(c, { seed: 42 });
  const before = { coins: s.coins, actionsUsed: s.actionsUsed, day: s.day, insightTotal: s.insight.total, rng: s.rngState };

  assert.equal(tidyOldTable(s, 3), true);
  assert.equal(oldTableTidied(s, 3), true);
  assert.equal(oldTableTidied(s, 2), false);
  assert.equal(tidyOldTable(s, 3), false, 'a tidied table stays tidied without another change');
  assert.equal(tidyOldTable(s, 8), false, 'no ninth old table');
  assert.equal(tidyOldTable(s, -1), false);

  assert.equal(tidyWorkbench(s, 0), true);
  assert.deepEqual(s.room.desks[0], [true, true, true, true, true, true]);
  assert.equal(tidyWorkbench(s, 0), false);
  assert.equal(tidyDeskPiece(s, 1, 2), true);
  assert.equal(tidyDeskPiece(s, 1, 2), false);
  assert.equal(s.room.desks[1][2], true);

  assert.equal(s.coins, before.coins); assert.equal(s.actionsUsed, before.actionsUsed); assert.equal(s.day, before.day);
  assert.equal(s.insight.total, before.insightTotal); assert.equal(s.rngState, before.rng);

  // persisted across a save/migrate round trip and restored with an old save lacking room
  const m = migrate(JSON.parse(JSON.stringify(s)), c);
  assert.equal(m.room.tables[3], true);
  assert.deepEqual(m.room.desks[0], [true, true, true, true, true, true]);
  const old = JSON.parse(JSON.stringify(s)); delete old.room;
  const oldMigrated = migrate(old, c);
  assert.equal(oldTableTidied(oldMigrated, 3), false);
  assert.equal(tidyOldTable(oldMigrated, 3), true);
});
