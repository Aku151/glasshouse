// Seeded, save-friendly pseudo-random numbers.
// The generator state lives in `state.rngState` so a reload continues the same stream.

export function rand(state) {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(state, lo, hi) {
  return lo + rand(state) * (hi - lo);
}

export function randInt(state, n) {
  return Math.floor(rand(state) * n);
}

export function pick(state, arr) {
  return arr[Math.floor(rand(state) * arr.length)];
}

export function chance(state, p) {
  return rand(state) < p;
}

export function weightedPick(state, entries) {
  // entries: [{ weight, ... }]
  const total = entries.reduce((a, e) => a + (e.weight || 0), 0);
  if (total <= 0) return null;
  let r = rand(state) * total;
  for (const e of entries) {
    r -= e.weight || 0;
    if (r <= 0) return e;
  }
  return entries[entries.length - 1];
}

export function seedFromNow() {
  return (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
}
