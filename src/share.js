// Async multiplayer codecs. No DOM, no storage, no network: pure functions, Node-testable.
//
// Codes carry a seed plus a fingerprint of the rules they were grown under, so a
// stale code fails politely instead of producing a different game. Show cards and
// result cards are base64url JSON with a short checksum. A checksum catches
// copy/paste damage and typos; it is not a signature and is not meant to stop a
// determined forger. Friendly comparison is the point.

import { rankFor } from './leveling.js';

export const TENANCY_PREFIX = 'GLH1';
export const RESULT_PREFIX = 'GLH1R.';
export const CARD_PREFIX = 'GLH1C.';

// ---------- small helpers ----------

export function cleanText(value, max = 80) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function base36(n, width) {
  return (n >>> 0).toString(36).toUpperCase().padStart(width, '0').slice(-width);
}

export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

const fpCache = new WeakMap();
export function rulesFingerprint(config) {
  let fp = fpCache.get(config);
  if (fp == null) { fp = fnv1a(canonical(config)); fpCache.set(config, fp); }
  return fp;
}

export function defaultGrowerName(state) {
  const code = state && state.share && state.share.code;
  const tail = code ? code.split('-')[2].slice(-3) : '000';
  return `Grower ${tail}`;
}

// A friendly pen name for a new grower, so two people on the same tenancy do
// not both post as "Grower 0VL". Purely cosmetic; the player can change it.
const PEN_ADJECTIVES = ['Brass', 'Sooty', 'Gilded', 'Quiet', 'Wayward', 'Amber', 'Mossy', 'Veiled', 'Ember', 'Frosted', 'Willow', 'Copper', 'Velvet', 'Wandering'];
const PEN_NOUNS = ['Foxglove', 'Wren', 'Bellows', 'Cygnet', 'Larkspur', 'Kestrel', 'Lantern', 'Heron', 'Mallow', 'Tinker', 'Sparrow', 'Yarrow', 'Poppy', 'Thrush'];
export function randomGrowerName(rand = Math.random) {
  const a = PEN_ADJECTIVES[Math.floor(rand() * PEN_ADJECTIVES.length)] || 'Quiet';
  const n = PEN_NOUNS[Math.floor(rand() * PEN_NOUNS.length)] || 'Wren';
  const k = 10 + Math.floor(rand() * 90);
  return `${a} ${n} ${k}`;
}

// ---------- tenancy codes ----------
// GLH1-<rules fingerprint, base36 7>-<seed, base36 7>-<checksum, base36 2>

export function tenancyCode(config, seed) {
  const fp = base36(rulesFingerprint(config), 7);
  const sd = base36(seed >>> 0, 7);
  const chk = base36(fnv1a(`tenancy:${fp}:${sd}`), 2);
  return `${TENANCY_PREFIX}-${fp}-${sd}-${chk}`;
}

export function parseTenancyCode(input, config) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return { ok: false, error: 'Paste a tenancy code first.' };
  // Accept a full invitation link as well as the bare code.
  const m = raw.toUpperCase().match(/GLH1-[0-9A-Z]{7}-[0-9A-Z]{7}-[0-9A-Z]{2}/);
  if (!m) return { ok: false, error: 'That does not look like a tenancy code. It should read GLH1-XXXXXXX-XXXXXXX-XX.' };
  const [prefix, fp, sd, chk] = m[0].split('-');
  if (base36(fnv1a(`tenancy:${fp}:${sd}`), 2) !== chk) return { ok: false, error: 'That code has a typo in it. Check the letters and try again.' };
  const want = base36(rulesFingerprint(config), 7);
  if (fp !== want) return { ok: false, error: 'That tenancy was raised under different glasshouse rules (another version of the game).' };
  const seed = parseInt(sd, 36) >>> 0;
  return { ok: true, code: `${prefix}-${fp}-${sd}-${chk}`, seed, fingerprint: fp };
}

// ---------- the weekly tenancy ----------

export function isoWeekId(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const year = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function weeklyInfo(config, date = new Date()) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dow = day.getUTCDay() || 7;
  const monday = new Date(day); monday.setUTCDate(monday.getUTCDate() - (dow - 1));
  const sunday = new Date(monday); sunday.setUTCDate(sunday.getUTCDate() + 6);
  const id = isoWeekId(date);
  const salt = (config.share && config.share.weeklySalt) || 'glasshouse-weekly';
  const seed = fnv1a(`${salt}:${id}`) >>> 0;
  return {
    id, seed,
    code: tenancyCode(config, seed),
    monday: monday.toISOString().slice(0, 10),
    sunday: sunday.toISOString().slice(0, 10),
  };
}

// ---------- envelopes ----------

function bytesToB64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  let b64;
  if (typeof btoa === 'function') b64 = btoa(bin);
  else b64 = Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToText(s) {
  const pad = s + '='.repeat((4 - (s.length % 4)) % 4);
  if (typeof atob === 'function') {
    const bin = atob(pad.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(pad, 'base64').toString('utf8');
}

function seal(prefix, payload) {
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sum = base36(fnv1a(`${prefix}:${body}`), 7);
  return `${prefix}${body}.${sum}`;
}

function open(prefix, text, kind, label = kind) {
  const raw = String(text == null ? '' : text).replace(/\s+/g, '');
  if (!raw) return { ok: false, error: 'Paste a card first.' };
  if (!raw.startsWith(prefix)) return { ok: false, error: `That is not a Glasshouse ${label} card (it should begin ${prefix}).` };
  const rest = raw.slice(prefix.length);
  const dot = rest.lastIndexOf('.');
  if (dot < 1) return { ok: false, error: 'That card is incomplete. Copy the whole thing and try again.' };
  const body = rest.slice(0, dot), sum = rest.slice(dot + 1).toUpperCase();
  if (base36(fnv1a(`${prefix}:${body}`), 7) !== sum) return { ok: false, error: 'That card’s checksum does not match. It may have been cut short or altered in transit.' };
  let payload;
  try { payload = JSON.parse(b64urlToText(body)); } catch (e) { return { ok: false, error: 'That card could not be read. It may be from a newer version of the game.' }; }
  if (!payload || payload.v !== 1 || payload.k !== kind) return { ok: false, error: `That is not a Glasshouse ${label} card (or it is from a newer version).` };
  return { ok: true, payload, id: sum };
}

// ---------- result cards ----------
// Payload: { v, k:'r', c:tenancy code, w:who, d:day, i:insight, r:reknown, s:shows entered, b:best placing }

export function resultFor(state, config) {
  const sh = state.share || {};
  const code = sh.code || tenancyCode(config, state.rngState >>> 0);
  const lr = state.show && state.show.lastResult;
  const best = (state.stats && state.stats.bestPlacement) || (lr && !lr.missed && lr.placement) || 0;
  return {
    v: 1, k: 'r', c: code,
    w: cleanText(sh.displayName, 24) || defaultGrowerName(state),
    d: state.day, i: Math.round(state.insight.total), r: Math.round(state.reknown),
    s: state.stats && state.stats.showsEntered ? state.stats.showsEntered : 0, b: best,
  };
}

export function encodeResult(state, config) {
  return seal(RESULT_PREFIX, resultFor(state, config));
}

export function decodeResult(text, config) {
  const opened = open(RESULT_PREFIX, text, 'r');
  if (!opened.ok) return opened;
  const p = opened.payload;
  const tc = parseTenancyCode(p.c, config);
  if (!tc.ok) return { ok: false, error: tc.error };
  const entry = {
    code: tc.code,
    who: cleanText(p.w, 24) || 'A fellow grower',
    day: Math.max(1, Math.min(1000000, Math.round(Number(p.d) || 1))),
    insight: Math.max(0, Math.min(1e9, Math.round(Number(p.i) || 0))),
    reknown: Math.max(0, Math.min(1e9, Math.round(Number(p.r) || 0))),
    shows: Math.max(0, Math.min(100000, Math.round(Number(p.s) || 0))),
    best: Math.max(0, Math.min(999, Math.round(Number(p.b) || 0))),
    id: opened.id,
  };
  return { ok: true, entry };
}

// Higher Insight first; on a tie, the grower who got there in fewer days; then Reknown.
export function rankEntries(entries) {
  return entries.slice().sort((a, b) => b.insight - a.insight || a.day - b.day || b.reknown - a.reknown);
}

export function boardFor(state, config) {
  const sh = state.share || {};
  const rank = rankFor(state.insight.total, config);
  const mine = resultFor(state, config);
  const own = {
    code: mine.c, who: cleanText(sh.displayName, 24) || defaultGrowerName(state),
    day: mine.d, insight: mine.i, reknown: mine.r, shows: mine.s, best: mine.b,
    rank: rank.name, own: true,
  };
  const others = (sh.board || []).map((e) => ({ ...e, rank: rankFor(e.insight, config).name, own: false }));
  return rankEntries([own, ...others]);
}

// ---------- show cards ----------

function sanitizeTraits(t, sp, config) {
  const out = {};
  const src = t && typeof t === 'object' ? t : {};
  const base = (sp && sp.traits) || {};
  for (const [k, v] of Object.entries(base)) {
    const got = src[k];
    if (typeof v === 'number') {
      const n = Number(got);
      out[k] = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : v;
    } else {
      out[k] = cleanText(got, 20) || v;
    }
  }
  return out;
}

export function sanitizeCard(p, config) {
  if (!p || typeof p !== 'object') return { ok: false, error: 'That card is empty.' };
  const sp = config.species[p.sp];
  if (!sp) return { ok: false, error: 'That card names a species this glasshouse does not grow.' };
  const extra = Array.isArray(p.x)
    ? [...new Set(p.x.map((x) => cleanText(x, 16).toLowerCase()).filter((x) => /^[a-z0-9_-]{1,16}$/.test(x)))].slice(0, 8)
    : [];
  return {
    ok: true,
    card: {
      sp: p.sp,
      n: cleanText(p.n, 40) || sp.name,
      cv: p.cv ? cleanText(p.cv, 30) || null : null,
      t: sanitizeTraits(p.t, sp, config),
      r: Math.max(1, Math.min(5, Math.round(Number(p.r) || sp.rarity))),
      l: !!p.l,
      x: extra,
      from: cleanText(p.from, 24) || 'A fellow grower',
      note: cleanText(p.note, 80),
    },
  };
}

function cardPayload(card, config) {
  return { v: 1, k: 'c', f: base36(rulesFingerprint(config), 7), sp: card.sp, n: card.n, cv: card.cv || null, t: card.t, r: card.r, l: !!card.l, x: card.x || [], from: card.from, note: card.note || '' };
}

export function buildShowCard(state, config, bedIndex, opts = {}) {
  const bed = state.beds && state.beds[bedIndex];
  const plant = bed && bed.plant;
  if (!plant || plant.dead) return { ok: false, error: 'Only a living specimen can sit for a show card.' };
  const sp = config.species[plant.species];
  let stage = config.stages[0];
  for (const st of config.stages) if (plant.growth + 1e-9 >= st.min) stage = st;
  if (stage.id !== 'bloom') return { ok: false, error: 'A show card is painted only when the specimen is in full bloom.' };
  const card = sanitizeCard({
    sp: plant.species,
    n: (plant.cultivar && plant.cultivar.name) || sp.name,
    cv: plant.cultivar ? plant.cultivar.name : null,
    t: plant.traits || {},
    r: plant.rarity || sp.rarity,
    l: plant.lure,
    x: plant.extraTags || [],
    from: cleanText(opts.from != null ? opts.from : (cleanText(state.share && state.share.displayName, 24) || defaultGrowerName(state)), 24),
    note: opts.note || '',
  }, config);
  if (!card.ok) return card;
  return { ok: true, card: { ...card.card, from: card.card.from || 'A fellow grower' } };
}

export function encodeShowCard(card, config) {
  return seal(CARD_PREFIX, cardPayload(card, config));
}

export function decodeShowCard(text, config) {
  const opened = open(CARD_PREFIX, text, 'c', 'show');
  if (!opened.ok) return opened;
  if (opened.payload.f !== base36(rulesFingerprint(config), 7)) {
    return { ok: false, error: 'That show card was painted under different glasshouse rules (another version of the game).' };
  }
  const clean = sanitizeCard(opened.payload, config);
  if (!clean.ok) return clean;
  return { ok: true, card: { id: opened.id, ...clean.card } };
}
