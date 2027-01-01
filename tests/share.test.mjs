// Async multiplayer: codecs, seeded tenancies, weekly bulletin, result cards and Show Cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import * as SH from '../src/share.js';
import { migrate } from '../src/state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(here, '..', 'config.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

function bloomState(c, seed) {
  const s = R.newGame(c, { seed });
  const p = s.beds[0].plant;
  p.growth = 100; p.bloomed = true; p.severity = 0; p.cause = null; p.episodeActive = false; p.vigour = 92;
  return s;
}

// ---------- tenancy codes ----------

test('tenancy code: formats, round-trips, accepts lowercase and full invitation links', () => {
  const c = clone(base);
  const code = SH.tenancyCode(c, 0xDEADBEEF);
  assert.match(code, /^GLH1-[0-9A-Z]{7}-[0-9A-Z]{7}-[0-9A-Z]{2}$/);
  const p = SH.parseTenancyCode(code, c);
  assert.equal(p.ok, true); assert.equal(p.seed, 0xDEADBEEF); assert.equal(p.code, code);
  assert.equal(SH.parseTenancyCode(`  ${code.toLowerCase()}  `, c).seed, 0xDEADBEEF);
  const url = `https://aku151.github.io/glasshouse/#tenancy=${code}`;
  const fromUrl = SH.parseTenancyCode(url, c);
  assert.equal(fromUrl.ok, true); assert.equal(fromUrl.seed, 0xDEADBEEF);
  assert.equal(SH.parseTenancyCode('', c).ok, false);
  assert.equal(SH.parseTenancyCode('GLH1-nonsense', c).ok, false);
});

test('tenancy code: a changed letter is refused as a typo, and changed rules are refused politely', () => {
  const c = clone(base);
  const code = SH.tenancyCode(c, 20270101);
  const last = code.slice(-1) === 'A' ? 'B' : 'A';
  const typo = SH.parseTenancyCode(code.slice(0, -1) + last, c);
  assert.equal(typo.ok, false); assert.match(typo.error, /typo/i);
  const seedAt = 13; // GLH1-<fp 7>-<seed 7>-<checksum 2>
  const seedHalf = code.slice(0, seedAt) + (code[seedAt] === '0' ? '1' : '0') + code.slice(seedAt + 1);
  assert.equal(SH.parseTenancyCode(seedHalf, c).ok, false, 'editing the seed without the checksum is caught');

  const changed = clone(c);
  changed.start.coins += 1;
  assert.notEqual(SH.tenancyCode(changed, 20270101), code, 'rules fingerprint is part of the code');
  const stale = SH.parseTenancyCode(code, changed);
  assert.equal(stale.ok, false); assert.match(stale.error, /different glasshouse rules/i);
  assert.equal(SH.rulesFingerprint(c), SH.rulesFingerprint(clone(c)), 'canonical fingerprint ignores key order differences in clones');
});

// ---------- weekly tenancy ----------

test('weekly tenancy: one seed for the whole ISO week (UTC), a new one each Monday', () => {
  const c = clone(base);
  const fri = SH.weeklyInfo(c, new Date('2027-01-01T12:00:00Z'));
  assert.equal(fri.id, '2026-W53');
  assert.equal(fri.monday, '2026-12-28');
  assert.equal(fri.sunday, '2027-01-03');
  const mon = SH.weeklyInfo(c, new Date('2026-12-28T00:00:01Z'));
  const sun = SH.weeklyInfo(c, new Date('2027-01-03T23:59:59Z'));
  assert.equal(mon.seed, fri.seed); assert.equal(sun.seed, fri.seed); assert.equal(sun.id, fri.id);
  const next = SH.weeklyInfo(c, new Date('2027-01-04T00:00:01Z'));
  assert.equal(next.id, '2027-W01'); assert.notEqual(next.seed, fri.seed);
  const parsed = SH.parseTenancyCode(fri.code, c);
  assert.equal(parsed.ok, true); assert.equal(parsed.seed, fri.seed);
  assert.equal(SH.isoWeekId(new Date('2025-12-29T10:00:00Z')), '2026-W01');
});

test('seeded tenancies are reproducible: same seed, same start and same weather', () => {
  const c = clone(base);
  const a = R.newGame(c, { seed: 123456789 });
  const b = R.newGame(clone(c), { seed: 123456789 });
  assert.deepEqual(a, b);
  assert.equal(a.share.seed, 123456789);
  assert.equal(a.share.code, SH.tenancyCode(c, 123456789));
  const d = R.newGame(c, { seed: 123456790 });
  assert.notEqual(JSON.stringify([a.weatherPlan, a.beds[0].plant.traits, a.beds[0].plant.cause, a.weather]),
    JSON.stringify([d.weatherPlan, d.beds[0].plant.traits, d.beds[0].plant.cause, d.weather]));
  const w = SH.weeklyInfo(c, new Date('2027-01-01T12:00:00Z'));
  const weekly = R.newGame(c, { seed: w.seed, weekly: { id: w.id, monday: w.monday, sunday: w.sunday } });
  assert.equal(weekly.share.weekly.id, '2026-W53');
  assert.equal(weekly.share.code, w.code);
});

test('replaying the same seed and actions gives the same branch of the tenancy', () => {
  const c = clone(base);
  // Keep the comparison on the deterministic core: no pest arrivals.
  c.pests.spawnBase = 0;
  const drive = (seed, actions) => {
    const s = R.newGame(clone(c), { seed });
    for (let day = 0; day < 3; day++) {
      for (const a of actions) R.applyAction(s, c, a, 0);
      R.endDay(s, c);
    }
    return s;
  };
  const a = drive(8800, ['water', 'mist']);
  const b = drive(8800, ['water', 'mist']);
  assert.deepEqual(a, b);
  const other = drive(8800, ['water', 'stoke']);
  assert.notDeepEqual(a.beds[0].plant, other.beds[0].plant, 'different choices fork the branch');
  const anotherSeed = drive(8801, ['water', 'mist']);
  assert.notDeepEqual(a.journal, anotherSeed.journal);
});

// ---------- result cards ----------

test('result cards: round-trip, compact, carry the tenancy code, and reject damage', () => {
  const c = clone(base);
  const s = R.newGame(c, { seed: 4242 });
  s.share.displayName = 'Ada L.';
  s.day = 12; s.insight.total = 1234; s.reknown = 55; s.stats.showsEntered = 2; s.stats.bestPlacement = 2;
  const text = SH.encodeResult(s, c);
  assert.match(text, /^GLH1R\.[A-Za-z0-9_-]+\.[0-9A-Z]{7}$/);
  assert.ok(text.length < 320, `result card is compact (${text.length} chars)`);
  const dec = SH.decodeResult(text, c);
  assert.equal(dec.ok, true);
  assert.equal(dec.entry.code, s.share.code);
  assert.equal(dec.entry.who, 'Ada L.');
  assert.equal(dec.entry.day, 12); assert.equal(dec.entry.insight, 1234); assert.equal(dec.entry.reknown, 55);
  assert.equal(dec.entry.shows, 2); assert.equal(dec.entry.best, 2);

  // whitespace from a wrapped chat message is harmless
  const wrapped = text.replace(/(.{30})/g, '$1\n');
  assert.equal(SH.decodeResult(wrapped, c).ok, true);

  // one altered payload character is caught by the checksum
  const cut = text.indexOf('.') + 6;
  const bad = text.slice(0, cut) + (text[cut] === 'A' ? 'B' : 'A') + text.slice(cut + 1);
  const damaged = SH.decodeResult(bad, c);
  assert.equal(damaged.ok, false); assert.match(damaged.error, /checksum/i);

  // wrong card family, empty and garbage
  assert.equal(SH.decodeResult('', c).ok, false);
  assert.equal(SH.decodeResult('not a card', c).ok, false);
  assert.equal(SH.decodeResult(text.replace('GLH1R.', 'GLH1C.'), c).ok, false);

  // rules drift
  const changed = clone(c); changed.start.coins += 1;
  const stale = SH.decodeResult(text, changed);
  assert.equal(stale.ok, false); assert.match(stale.error, /different glasshouse rules/i);
});

test('comparison board: own row is live, friends sort by Insight then earlier Day', () => {
  const c = clone(base);
  const s = R.newGame(c, { seed: 5150 });
  s.share.displayName = 'Ada'; s.day = 9; s.insight.total = 900; s.stats.showsEntered = 1; s.stats.bestPlacement = 3;
  // On a shared tenancy everyone starts from the same seed; each friend then
  // sends a card describing how far their own branch has come.
  const friendState = (name, day, insight, reknown = 0) => {
    const f = R.newGame(clone(c), { seed: 5150 });
    f.share.displayName = name; f.day = day; f.insight.total = insight; f.reknown = reknown;
    return SH.decodeResult(SH.encodeResult(f, c), c).entry;
  };
  const bob = friendState('Bob', 8, 1200, 20);
  const cy = friendState('Cy', 7, 900, 30);
  assert.equal(bob.code, s.share.code, 'friends must be on the same tenancy');
  s.share.board.push(bob, cy);
  const board = SH.boardFor(s, c);
  assert.deepEqual(board.map((e) => e.who), ['Bob', 'Cy', 'Ada'], 'Cy ties Ada on Insight but reached it on an earlier Day');
  assert.equal(board[2].own, true); assert.equal(board[2].rank, 'Apprentice Cultivator');
  assert.equal(board[0].rank, 'Apprentice Cultivator');
  // interpretation: higher Insight, then earlier Day, then Reknown
  assert.deepEqual(SH.rankEntries([{ who: 'x', insight: 10, day: 5, reknown: 1 }, { who: 'y', insight: 10, day: 5, reknown: 9 }]).map((e) => e.who), ['y', 'x']);
  // a friend on a different seed gets a different tenancy code
  const other = R.newGame(c, { seed: 9999 });
  assert.notEqual(SH.decodeResult(SH.encodeResult(other, c), c).entry.code, s.share.code);
});

// ---------- Show Cards ----------

test('Show Cards: only blooms may sit; the card round-trips and is scored by the local rules and theme', () => {
  const c = clone(base);
  const s = R.newGame(c, { seed: 777 });
  const p = s.beds[0].plant;
  p.growth = 50;
  const early = SH.buildShowCard(s, c, 0, { from: 'Ada' });
  assert.equal(early.ok, false); assert.match(early.error, /full bloom/i);

  p.growth = 100; p.bloomed = true; p.severity = 0; p.cause = null; p.vigour = 92;
  s.share.displayName = 'Ada';
  const built = SH.buildShowCard(s, c, 0, { note: 'Mind the frost.' });
  assert.equal(built.ok, true);
  assert.equal(built.card.from, 'Ada');
  assert.equal(built.card.n, 'Glass Orchid');
  const text = SH.encodeShowCard(built.card, c);
  assert.match(text, /^GLH1C\.[A-Za-z0-9_-]+\.[0-9A-Z]{7}$/);
  assert.ok(text.length < 700, `show card is compact (${text.length} chars)`);
  const dec = SH.decodeShowCard(text, c);
  assert.equal(dec.ok, true);
  assert.equal(dec.card.note, 'Mind the frost.');
  assert.match(dec.card.id, /^[0-9A-Z]{7}$/);
  assert.deepEqual(dec.card.t, built.card.t);

  const theme = R.currentTheme(s, c);
  const sc = R.scoreShowCard(c, dec.card, theme);
  assert.ok(sc.total > 0);
  // The same card judged under another theme only differs in the theme component.
  const otherTheme = c.shows.themes.find((t) => t.id !== theme.id);
  const sc2 = R.scoreShowCard(c, dec.card, otherTheme);
  assert.equal(sc2.form, sc.form); assert.equal(sc2.rarity, sc.rarity);
  assert.equal(sc.total, Math.round((sc.form + sc.condition + sc.rarity + sc.theme + sc.cultivar + sc.variegation + sc.lure) * 10) / 10);

  // damaged / wrong-family cards are refused
  assert.equal(SH.decodeShowCard('hello', c).ok, false);
  assert.equal(SH.decodeShowCard(text.replace('GLH1C.', 'GLH1R.'), c).ok, false);
  const changed = clone(c); changed.start.coins += 1;
  assert.equal(SH.decodeShowCard(text, changed).ok, false, 'cards grown under other rules are refused');
});

test('Show Cards: claims are clamped and sanitised on import', () => {
  const c = clone(base);
  const s = bloomState(c, 31337);
  const built = SH.buildShowCard(s, c, 0, { from: 'Ada', note: 'short' });
  assert.equal(built.ok, true);
  const wild = {
    ...built.card,
    from: 'A'.repeat(100),
    note: 'n'.repeat(500),
    t: { ...built.card.t, bloomSize: 9999, variegation: 500, scent: -50 },
    r: 99, x: ['glow', 'GLOW', 'not a tag!', 7, 'ember', 'glass', 'dark', 'deep', 'pale', 'fire', 'soot'],
  };
  const dec = SH.decodeShowCard(SH.encodeShowCard(wild, c), c);
  assert.equal(dec.ok, true);
  assert.equal(dec.card.t.bloomSize, 100); assert.equal(dec.card.t.variegation, 100); assert.equal(dec.card.t.scent, 0);
  assert.equal(dec.card.r, 5);
  assert.ok(dec.card.from.length <= 24); assert.ok(dec.card.note.length <= 80);
  assert.ok(dec.card.x.length <= 8);
  assert.ok(dec.card.x.every((x) => /^[a-z0-9_-]{1,16}$/.test(x)));
  assert.ok(dec.card.x.includes('glow')); assert.equal(dec.card.x.filter((x) => x === 'glow').length, 1, 'tags are de-duplicated');

  const noSpecies = SH.decodeShowCard(SH.encodeShowCard({ ...built.card, sp: 'triffid' }, c), c);
  assert.equal(noSpecies.ok, false); assert.match(noSpecies.error, /does not grow/i);
});

test('a correspondence card competes as an extra rival and changes nothing else', () => {
  const c = clone(base);
  const plain = bloomState(c, 606);
  plain.day = plain.show.nextDay;
  const before = R.enterShow(plain, c, 0);
  assert.equal(before.ok, true);
  assert.equal(before.result.standings.length, 5);
  assert.equal(before.result.cardsEntered, 0);

  const s = bloomState(c, 606);
  s.day = s.show.nextDay;
  s.share.displayName = 'Ada';
  const built = SH.buildShowCard(s, c, 0, { note: 'Mind the frost.' });
  const card = SH.decodeShowCard(SH.encodeShowCard(built.card, c), c).card;
  s.share.cards.push(card);
  const res = R.enterShow(s, c, 0);
  assert.equal(res.ok, true);
  assert.equal(res.result.standings.length, 6, 'player + four regular rivals + one card');
  assert.equal(res.result.cardsEntered, 1);
  const row = res.result.standings.find((x) => x.correspondence);
  assert.equal(row.name, 'Ada — Glass Orchid');
  assert.equal(row.species, 'Glass Orchid');
  assert.equal(row.score, R.scoreShowCard(c, card, R.currentTheme(s, c)).total);
  const theme = R.currentTheme(plain, c);
  assert.equal(row.score, R.scoreShowCard(c, card, theme).total, 'the card is judged under the same fortnightly theme');
  // The built-in rival arcs only count real rivals: no accidental unlock progress from a card id.
  assert.deepEqual(s.show.rivalWins, plain.show.rivalWins);
  assert.equal(Object.keys(s.show.rivalWins).some((k) => k.startsWith('card:')), false);
  assert.equal(typeof res.result.placement, 'number');
  // The card adds only a rival: the same one show was entered and fought on the same four built-in rivals.
  assert.equal(s.stats.showsEntered, plain.stats.showsEntered);
  assert.equal(res.result.standings.filter((x) => x.isPlayer).length, 1);
  assert.equal(new Set(res.result.standings.map((x) => x.id)).size, 6, 'every rival id is distinct');
  // A card may of course change the player's placing - that is what a rival is for.
  assert.equal(res.result.cardsEntered, 1);
});

// ---------- old saves ----------

test('saves written before The Post get a valid tenancy and empty rack/board', () => {
  const c = clone(base);
  const s = R.newGame(c, { seed: 9001 });
  s.rngState = 1234567;
  delete s.share;
  const m = migrate(s, c);
  assert.equal(m.share.seed, 1234567);
  assert.equal(m.share.code, SH.tenancyCode(c, 1234567));
  assert.equal(SH.parseTenancyCode(m.share.code, c).seed, 1234567);
  assert.deepEqual(m.share.cards, []); assert.deepEqual(m.share.board, []);
  assert.equal(m.share.displayName, '');
  const again = migrate(m, c);
  assert.equal(again.share.code, m.share.code, 'migration is idempotent');
});
