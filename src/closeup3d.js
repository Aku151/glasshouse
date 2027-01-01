// The 3D close-up of one plant and its pot. Presentation only: it reads state
// and exposes clickable 3D hotspots; every hotspot calls the existing rule
// functions in rules.js, exactly as the specimen panel buttons do.
//
// No WebGL or libraries: a small painter's-algorithm 3D projection on Canvas 2D.
// Low-poly lathes and curved blades, flat shaded, sorted back to front.

import * as R from './rules.js';
import { unlocked } from './leveling.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

// ---------- tiny vector / colour toolkit ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = (a) => Math.sqrt(dot(a, a));
const norm = (a) => { const l = vlen(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function hexRgb(hex) {
  const h = String(hex || '#888888').replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16) || 0, parseInt(v.slice(2, 4), 16) || 0, parseInt(v.slice(4, 6), 16) || 0];
}
function css(c, mulv = 1, addv = 0) {
  return `rgb(${Math.max(0, Math.min(255, Math.round(c[0] * mulv + addv)))},${Math.max(0, Math.min(255, Math.round(c[1] * mulv + addv)))},${Math.max(0, Math.min(255, Math.round(c[2] * mulv + addv)))})`;
}
function mulberry(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash2(a, b) { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }
function samplePath(pts, t) {
  const f = clamp01(t) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i;
  return mix3(pts[i], pts[i + 1], u);
}

// ---------- scene container ----------
class Scene {
  constructor() { this.faces = []; this.hotspots = []; this.glows = []; this.topY = 2.5; this.centerY = 2.0; }
  tri(a, b, c, col, o = {}) {
    if (!a || !b || !c) return;
    const n = cross(sub(b, a), sub(c, a)); const l = vlen(n);
    if (l < 1e-9) return;
    this.faces.push({ p: [a, b, c], n: [n[0] / l, n[1] / l, n[2] / l], c: col, a: o.alpha == null ? 1 : o.alpha, em: o.em || 0, bias: o.bias || 0 });
  }
  quad(a, b, c, d, col, o = {}) {
    // split along the shorter diagonal for tidier shading on curved surfaces
    if (vlen(sub(a, c)) <= vlen(sub(b, d))) { this.tri(a, b, c, col, o); this.tri(a, c, d, col, o); }
    else { this.tri(a, b, d, col, o); this.tri(b, c, d, col, o); }
  }
  hotspot(h) { this.hotspots.push(h); }
}

// ---------- mesh builders ----------
// Lathe around a vertical axis. Profile entries {r, y, b} run bottom to top.
function addLathe(scene, { cx = 0, cz = 0, cy = 0, scale = 1, profile, seg = 20, color, alpha = 1, em = 0 }) {
  for (let k = 0; k < profile.length - 1; k++) {
    const a = profile[k], b = profile[k + 1];
    const ra = a.r * scale, rb = b.r * scale, ya = cy + a.y * scale, yb = cy + b.y * scale;
    for (let j = 0; j < seg; j++) {
      const a0 = (j / seg) * TAU, a1 = ((j + 1) / seg) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00 = [cx + ra * c0, ya, cz + ra * s0], p01 = [cx + ra * c1, ya, cz + ra * s1];
      const p10 = [cx + rb * c0, yb, cz + rb * s0], p11 = [cx + rb * c1, yb, cz + rb * s1];
      const col = typeof color === 'function' ? color(k, j, (a0 + a1) / 2, profile.length - 1) : color;
      scene.quad(p00, p01, p11, p10, col, { alpha, em: em || (a.em || 0) });
    }
  }
}

function addDisc(scene, { cx = 0, y = 0, cz = 0, radius, seg = 20, color }) {
  addLathe(scene, { cx, cz, cy: y, profile: [{ r: Math.max(0.006, radius * 0.02), y: 0.012 }, { r: radius * 0.55, y: 0.006, b: 'soil' }, { r: radius, y: 0 }], seg, color });
}

// Tube along a 3D polyline, with rings oriented to the path.
function addTube(scene, pts, r0, r1, col, { seg = 6, colorFn, em = 0, alpha = 1 } = {}) {
  if (!pts || pts.length < 2) return;
  const rings = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const t = norm(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const ref = Math.abs(t[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const side = norm(cross(t, ref)); const up = norm(cross(side, t));
    const r = lerp(r0, r1, i / (pts.length - 1));
    const ring = [];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      ring.push([p[0] + side[0] * ca + up[0] * sa, p[1] + side[1] * ca + up[1] * sa, p[2] + side[2] * ca + up[2] * sa]);
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const t = i / (rings.length - 1);
    const c = colorFn ? colorFn(t) : col;
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      scene.quad(rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j], c, { em, alpha });
    }
  }
}

// A curved blade: leaf, petal, sepal, lobe or frond pinna.
function addBlade(scene, base, dirIn, len, width, col, opts = {}) {
  const d = norm(dirIn);
  let upHint = opts.upHint || [0, 1, 0];
  if (Math.abs(dot(d, norm(upHint))) > 0.965) upHint = [1, 0, 0];
  let side = cross(d, upHint); if (vlen(side) < 1e-6) side = [1, 0, 0]; side = norm(side);
  const bow = opts.bow || [0, 1, 0];
  const droop = opts.droop || [0, -1, 0];
  const steps = opts.steps || 4;
  const fold = opts.fold == null ? 0.16 : opts.fold;
  const bowAmt = opts.bowAmt == null ? 0.22 : opts.bowAmt, droopAmt = opts.droopAmt || 0, twistAmt = opts.twist || 0, sideCurve = opts.sideCurve || 0;
  const petal = opts.shape === 'petal';
  const profile = (t) => petal ? Math.pow(Math.sin(Math.PI * clamp01(0.02 + t * 0.98)), 0.68) : Math.pow(Math.sin(Math.PI * clamp01(0.05 + t * 0.92)), 0.82);
  const tipCol = opts.tipColor || col;
  const foldDir = norm(cross(side, d));
  const alpha = opts.alpha == null ? 1 : opts.alpha, em = opts.em || 0;
  let prev = null;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const w = width * profile(t);
    const bend = Math.sin(Math.PI * t);
    const spine = [
      base[0] + d[0] * len * t + bow[0] * len * bowAmt * bend + droop[0] * len * droopAmt * t * t + side[0] * len * (sideCurve * bend + twistAmt * bend),
      base[1] + d[1] * len * t + bow[1] * len * bowAmt * bend + droop[1] * len * droopAmt * t * t + side[1] * len * (sideCurve * bend + twistAmt * bend),
      base[2] + d[2] * len * t + bow[2] * len * bowAmt * bend + droop[2] * len * droopAmt * t * t + side[2] * len * (sideCurve * bend + twistAmt * bend),
    ];
    const L = [spine[0] - side[0] * w / 2, spine[1] - side[1] * w / 2, spine[2] - side[2] * w / 2];
    const R = [spine[0] + side[0] * w / 2, spine[1] + side[1] * w / 2, spine[2] + side[2] * w / 2];
    const M = [spine[0] + foldDir[0] * w * fold, spine[1] + foldDir[1] * w * fold, spine[2] + foldDir[2] * w * fold];
    const shade = Math.pow(t, opts.tipPow || 0.8);
    const tone = mix3(col, tipCol, shade);
    if (prev) {
      scene.quad(prev.L, L, M, prev.M, mix3(prev.tone, tone, 0.5), { alpha, em });
      scene.quad(prev.M, M, R, prev.R, mix3(mix3(prev.tone, [0, 0, 0], 0.07), mix3(tone, [0, 0, 0], 0.07), 0.5), { alpha, em });
    }
    prev = { L, M, R, tone };
  }
}

function addSphere(scene, c, r, col, { sx = 1, sy = 1, sz = 1, seg = 8, rings = 5, em = 0, alpha = 1 } = {}) {
  const rows = [];
  for (let i = 0; i <= rings; i++) {
    const lat = -Math.PI / 2 + (i / rings) * Math.PI; const cl = Math.cos(lat), sl = Math.sin(lat);
    const row = [];
    for (let j = 0; j < seg; j++) { const lon = (j / seg) * TAU; row.push([c[0] + cl * Math.cos(lon) * r * sx, c[1] + sl * r * sy, c[2] + cl * Math.sin(lon) * r * sz]); }
    rows.push(row);
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      scene.quad(rows[i][j], rows[i][j1], rows[i + 1][j1], rows[i + 1][j], col, { em, alpha });
    }
  }
}

function addBox(scene, center, half, col, { rot = 0, em = 0, alpha = 1 } = {}) {
  const [cx, cy, cz] = center, [hx, hy, hz] = half, cr = Math.cos(rot), sr = Math.sin(rot);
  const corner = (sx, sy, sz) => { const x = sx * hx, z = sz * hz; return [cx + x * cr - z * sr, cy + sy * hy, cz + x * sr + z * cr]; };
  const p = { a: corner(-1, -1, -1), b: corner(1, -1, -1), c: corner(1, -1, 1), d: corner(-1, -1, 1), e: corner(-1, 1, -1), f: corner(1, 1, -1), g: corner(1, 1, 1), h: corner(-1, 1, 1) };
  scene.quad(p.e, p.f, p.g, p.h, mix3(col, [255, 240, 210], 0.12), { em, alpha }); // top
  scene.quad(p.a, p.b, p.c, p.d, mix3(col, [0, 0, 0], 0.25), { em, alpha }); // bottom
  scene.quad(p.a, p.b, p.f, p.e, col, { em, alpha }); scene.quad(p.c, p.d, p.h, p.g, mix3(col, [0, 0, 0], 0.14), { em, alpha });
  scene.quad(p.b, p.c, p.g, p.f, mix3(col, [0, 0, 0], 0.08), { em, alpha }); scene.quad(p.d, p.a, p.e, p.h, mix3(col, [0, 0, 0], 0.08), { em, alpha });
}

// ---------- palette and shared plant context ----------
const BRASS = [186, 146, 78], BRASS_HI = [234, 198, 122], BRASS_DK = [112, 82, 43];
const TERRACOTTA = [156, 84, 55], TERRA_DK = [94, 52, 39], TERRA_HI = [188, 112, 74];
const WOOD = [86, 57, 35];

function plantCtx(state, cfg, bi, p, sp, s) {
  const pal = { leaf: hexRgb(sp.palette.leaf), bloom: hexRgb(sp.palette.bloom), accent: hexRgb(sp.palette.accent), glow: hexRgb(sp.palette.glow) };
  const h = clamp01(p.growth / 100);
  const dry = clamp01(1 - p.vigour / 100), sick = clamp01(p.severity / 100);
  const tint = clamp01(dry * 0.5 + sick * 0.42);
  const leaf = mix3(pal.leaf, [128, 94, 54], tint);
  const bloom = mix3(pal.bloom, [128, 106, 82], deadTint(tint));
  const droop = clamp01(dry * 0.8 + sick * 0.5);
  let hasGlow = false;
  for (const j of [bi - 1, bi + 1]) { const q = R.livingPlant(state.beds[j]); if (q && cfg.species[q.species].tags.includes('glow')) hasGlow = true; }
  return {
    s, state, cfg, p, sp, pal, leaf, bloom, accent: pal.accent, glowCol: pal.glow, size: 0.62 + 0.48 * Math.pow(h, 0.8), h,
    hasBloom: R.isBloom(cfg, p), budding: p.growth >= 60, hasGlow, droop, dry, sick, tint,
    propUnlocked: unlocked(state, cfg, 'propagation'), spent: R.actionsLeft(state, cfg) <= 0,
    isEmber: p.species === 'emberdust_poppy', isNight: p.species === 'nightshade_bloom',
  };
}
function deadTint(t) { return clamp01(Math.max(0, t - 0.22) * 0.9); }

// ---------- the pot ----------
function addPot(s, c) {
  const { p, state, cfg, sp } = c;
  const moisture = c.dead ? 4 : p.moisture;
  const wet = clamp01((moisture - 14) / 74);
  const soil = mix3([132, 104, 74], [40, 28, 21], wet);
  const soilHi = mix3(soil, [150, 128, 92], 0.22), soilLo = mix3(soil, [0, 0, 0], 0.22);
  const prof = [
    { r: 0.015, y: 0.018, b: 'under' }, { r: 0.9, y: 0.018, b: 'under' }, { r: 1.16, y: 0.024, b: 'saucer' }, { r: 1.24, y: 0.054, b: 'saucer' },
    { r: 1.22, y: 0.085, b: 'saucer' }, { r: 1.06, y: 0.10, b: 'saucer' }, { r: 0.84, y: 0.11, b: 'body' },
    { r: 0.865, y: 0.24, b: 'body' }, { r: 0.91, y: 0.43, b: 'body' }, { r: 0.93, y: 0.52, b: 'brass' }, { r: 0.948, y: 0.65, b: 'brass' },
    { r: 0.975, y: 0.69, b: 'body' }, { r: 1.01, y: 0.91, b: 'body' }, { r: 1.045, y: 0.985, b: 'rim' },
    { r: 1.12, y: 1.005, b: 'rim' }, { r: 1.16, y: 1.05, b: 'rim' }, { r: 1.145, y: 1.105, b: 'rim' },
    { r: 1.065, y: 1.14, b: 'rim' }, { r: 1.0, y: 1.10, b: 'inner' }, { r: 0.955, y: 1.045, b: 'inner' },
  ];
  addLathe(s, {
    profile: prof, seg: 20, color: (k, j, ang, n) => {
      const b = prof[k].b, noise = hash2(j + 3, k + 1);
      if (b === 'saucer') return mix3(TERRA_DK, [72, 48, 38], noise * 0.5);
      if (b === 'brass') return k === 9 ? mix3(BRASS, BRASS_HI, 0.12 + noise * 0.2) : mix3(BRASS_DK, BRASS, 0.35 + noise * 0.3);
      if (b === 'rim') return mix3(TERRA_HI, [212, 136, 92], noise * 0.25);
      if (b === 'inner' || b === 'under') return mix3([58, 36, 28], [95, 58, 42], noise * 0.3);
      // main body, with a few weathered verdigris / soot patches
      let col = mix3(TERRA_DK, TERRACOTTA, 0.3 + noise * 0.36);
      if (k < 8 && noise > 0.72) col = mix3(col, [86, 102, 82], 0.28);
      if (noise < 0.12) col = mix3(col, [60, 44, 34], 0.35);
      return col;
    },
  });
  // soil mound
  addLathe(s, {
    cx: 0, cz: 0, cy: 0, seg: 22, alpha: 1,
    profile: [{ r: 0.012, y: 1.078 }, { r: 0.42, y: 1.07 }, { r: 0.72, y: 1.06 }, { r: 0.955, y: 1.043 }],
    color: (k, j, ang) => { const n = hash2(j + 11, k + 2); let col = k === 0 ? soilHi : k === 2 ? soilLo : soil; if (wet > 0.45 && n > 0.8) col = mix3(col, [66, 92, 58], 0.3); return mix3(col, [soil[0] * 0.88, soil[1] * 0.88, soil[2] * 0.88], n * 0.35); },
  });
  // pebbles on the soil
  const r = mulberry(17 + (c.p.id || 1) * 13);
  for (let i = 0; i < 9; i++) {
    const a = r() * TAU, rad = (0.18 + r() * 0.62) * 0.95;
    const pc = [Math.cos(a) * rad, 1.066 + (1 - rad) * 0.02, Math.sin(a) * rad];
    addSphere(s, pc, (0.028 + r() * 0.03), mix3([128, 118, 102], [86, 74, 62], r()), { sx: 1.25, sy: 0.55, sz: 1, seg: 5, rings: 2 });
  }
  // rivets around the brass band
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + 0.16, rad = 0.943;
    addSphere(s, [Math.cos(a) * rad, 0.585, Math.sin(a) * rad], 0.033, mix3(BRASS, BRASS_HI, 0.4), { seg: 6, rings: 2, em: 0.08 });
  }
}

// ---------- props: clickable 3D tools ----------
const ITEM_LOOK = {
  tonic_restorative: { liquid: [156, 56, 44], glass: [70, 36, 30], shape: 'bottle' },
  tonic_superior: { liquid: [202, 116, 42], glass: [86, 58, 30], shape: 'bottle' },
  nutrient_feed: { liquid: [118, 128, 66], glass: [54, 62, 34], shape: 'jar' },
  growth_serum: { liquid: [70, 154, 122], glass: [34, 72, 64], shape: 'bottle' },
  ward_poultice: { liquid: [188, 186, 156], glass: [100, 98, 82], shape: 'jar' },
  show_lure: { liquid: [188, 88, 128], glass: [84, 40, 62], shape: 'bottle' },
  sticky_trap: { liquid: [52, 42, 32], glass: [36, 30, 24], shape: 'card' },
};

function addBottle(s, x, yBase, z, look, scale = 0.8) {
  const liq = look.liquid, glass = look.glass;
  if (look.shape === 'card') {
    addBox(s, [x, yBase + 0.035, z], [0.078 * scale / 0.8, 0.022, 0.098 * scale / 0.8], mix3(liq, [0, 0, 0], 0.15), { rot: 0.15 });
    addBox(s, [x, yBase + 0.065, z], [0.024, 0.012, 0.028], BRASS_HI);
    return;
  }
  const jar = look.shape === 'jar';
  const prof = jar
    ? [{ r: 0.03, y: 0 }, { r: 0.085, y: 0.012, b: 1 }, { r: 0.088, y: 0.15, b: 1 }, { r: 0.078, y: 0.19, b: 2 }, { r: 0.068, y: 0.2, b: 2 }, { r: 0.07, y: 0.225, b: 3 }, { r: 0.058, y: 0.235, b: 3 }]
    : [{ r: 0.016, y: 0 }, { r: 0.072, y: 0.012, b: 0 }, { r: 0.08, y: 0.03, b: 1 }, { r: 0.08, y: 0.15, b: 1 }, { r: 0.072, y: 0.195, b: 2 }, { r: 0.034, y: 0.235, b: 2 }, { r: 0.03, y: 0.31, b: 4 }, { r: 0.036, y: 0.335, b: 5 }, { r: 0.03, y: 0.365, b: 5 }];
  addLathe(s, {
    cx: x, cz: z, scale, cy: yBase, profile: prof, seg: 8, color: (k, j, ang, n) => {
      const b = prof[k].b;
      if (b === 1) return mix3(glass, liq, 0.52 + 0.22 * Math.sin(j * 1.7 + k)); // see-through, tinted liquid band
      if (b === 2) return glass;
      if (b === 4) return mix3(glass, [255, 255, 255], 0.08);
      if (b === 5) return [176, 136, 86];
      return mix3(glass, [0, 0, 0], 0.2);
    }, em: 0.05,
  });
  // a paper label on the bottle's front
  addBox(s, [x, yBase + 0.11 * scale, z + 0.077 * scale], [0.045 * scale, 0.04 * scale, 0.008], [226, 212, 178]);
}

function addProps(s, c) {
  const { state, cfg, p, sp, size: Z, spent, hasBloom, propUnlocked, s: scene, leaf, accent } = c;
  scene.hotspot({ id: 'water', kind: 'water', label: 'Water to the root', where: 'The pot', enabled: !spent, reason: spent ? "The day's strength is spent. End the day and take your rest." : '', anchor: [0, 0.74, 0.95], r: 0.66, priority: 2 });
  scene.hotspot({ id: 'mist', kind: 'mist', label: 'Mist the air', where: 'The leaves', enabled: !spent, reason: spent ? "The day's strength is spent. End the day and take your rest." : '', anchor: [0, 1.13 + 1.05 * Z, 0.2 * Z], r: 0.54 * Z + 0.16, priority: 3 });

  // Brass snip on the pot rim: shown once the plant is old enough for a cutting.
  if (p.growth + 1e-9 >= cfg.grafting.cuttingGrowthMin) {
    const base = [1.23, 0.97, 0.3];
    const b1 = norm([1, 0.18, 0.12]), b2 = norm([1, -0.15, 0.16]);
    addBox(scene, add(base, mul(b1, 0.13)), [0.16, 0.018, 0.03], spent ? BRASS_DK : BRASS_HI, { rot: 0.38, em: 0.08 });
    addBox(scene, add(base, mul(b2, 0.11)), [0.145, 0.017, 0.03], spent ? BRASS_DK : BRASS, { rot: -0.5, em: 0.05 });
    addSphere(scene, base, 0.046, BRASS_HI, { seg: 6, rings: 2, em: 0.1 });
    addSphere(scene, add(base, [-0.13, -0.08, 0.03]), 0.065, BRASS, { sx: 0.75, sy: 1.1, sz: 0.45, seg: 7, rings: 3 });
    addSphere(scene, add(base, [-0.08, 0.1, 0.03]), 0.06, BRASS, { sx: 0.75, sy: 1.1, sz: 0.45, seg: 7, rings: 3 });
    scene.hotspot({ id: 'cutting', kind: 'cutting', label: 'Take a cutting', where: 'The brass snip', enabled: !spent, reason: spent ? "The day's strength is spent. End the day and take your rest." : '', anchor: [1.25, 0.99, 0.3], r: 0.25, priority: 7 });
  }

  // Seed pod beside the pot: shown once propagation is unlocked.
  if (propUnlocked) {
    const pos = [1.24, 0.13, 0.62];
    const podCol = hasBloom ? mix3(accent, [172, 132, 80], 0.35) : mix3([112, 102, 84], [80, 70, 56], 0.3);
    addSphere(scene, [pos[0], pos[1], pos[2]], 0.17, podCol, { sx: 0.9, sy: 1.15, sz: 0.9, seg: 9, rings: 5, em: hasBloom ? 0.04 : 0 });
    addSphere(scene, [pos[0], pos[1] + 0.19, pos[2]], 0.062, BRASS, { sy: 0.55, seg: 8, rings: 3, em: 0.06 });
    addTube(scene, [[pos[0] - 0.08, pos[1] - 0.15, pos[2] + 0.02], [pos[0] - 0.11, pos[1] - 0.22, pos[2] + 0.02], [pos[0] - 0.04, pos[1] - 0.21, pos[2] + 0.02]], 0.018, 0.012, BRASS_DK, { seg: 5 });
    addTube(scene, [[pos[0] + 0.08, pos[1] - 0.15, pos[2] + 0.02], [pos[0] + 0.12, pos[1] - 0.22, pos[2] + 0.02], [pos[0] + 0.05, pos[1] - 0.21, pos[2] + 0.02]], 0.018, 0.012, BRASS_DK, { seg: 5 });
    for (let i = 0; i < 4; i++) addSphere(scene, [pos[0] + (i - 1.5) * 0.065, pos[1] + 0.01, pos[2] + 0.155], hasBloom ? 0.026 : 0.02, hasBloom ? mix3([255, 228, 150], accent, 0.35) : [92, 84, 68], { seg: 6, rings: 2, em: hasBloom ? 0.35 : 0 });
    scene.hotspot({ id: 'seed', kind: 'seed', label: 'Collect seed', where: 'The seed pod', enabled: !spent && hasBloom, reason: spent ? "The day's strength is spent. End the day and take your rest." : 'The specimen must be in bloom before it will set seed.', anchor: [1.24, 0.24, 0.62], r: 0.27, priority: 7 });
  }

  // The cabinet: one little 3D bottle / card for every usable item in stock.
  const usable = Object.entries(state.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.items[id] && cfg.items[id].use && ['heal', 'growth', 'trap', 'lure'].includes(cfg.items[id].use.type));
  if (usable.length) {
    const n = usable.length, step = 0.265, firstX = -((n - 1) * step) / 2, z = 0.98;
    const halfW = Math.max(0.22, ((n - 1) * step + 0.2) / 2 + 0.08);
    addBox(scene, [0, 0.05, z], [halfW, 0.036, 0.155], WOOD, { em: 0.0 });
    addBox(scene, [0, 0.09, z + 0.15], [halfW, 0.016, 0.02], BRASS, { rot: 0 });
    addBox(scene, [0, 0.09, z - 0.15], [halfW, 0.016, 0.02], BRASS_DK, { rot: 0 });
    usable.forEach(([id, count], idx) => {
      const it = cfg.items[id], use = it.use;
      const x = firstX + idx * step;
      const enabled = !spent && !(use.type === 'trap' && R.pestCount(p) === 0);
      const reason = spent ? "The day's strength is spent. End the day and take your rest." : use.type === 'trap' && R.pestCount(p) === 0 ? 'There is no pest here for the trap to take.' : '';
      const look = ITEM_LOOK[id] || { liquid: accent, glass: [64, 54, 44], shape: 'bottle' };
      if (!enabled) {
        // dim, sunken-looking bottle when its action is currently unavailable
        addBottle(scene, x, 0.085, z, { liquid: mix3(look.liquid, [60, 54, 48], 0.62), glass: mix3(look.glass, [50, 46, 42], 0.5), shape: look.shape }, 0.72);
      } else addBottle(scene, x, 0.088, z, look, 0.8);
      scene.hotspot({ id: `item:${id}`, kind: 'item', itemId: id, label: `${it.name} ×${count}`, where: look.shape === 'card' ? 'The tarred card' : 'The bottle', enabled, reason, anchor: [x, 0.235, z], r: 0.165, priority: 9 });
    });
  }
}

// ---------- pests ----------
const PEST_LOOK = {
  soot_moth: { body: [98, 86, 76], wing: [172, 158, 136], em: 0.02, n: 3 },
  brass_aphid: { body: [168, 148, 70], wing: null, em: 0.08, n: 4 },
  glass_midge: { body: [162, 230, 244], wing: [208, 244, 250], em: 0.8, n: 4 },
  bell_wasp: { body: [214, 172, 58], wing: [226, 214, 180], em: 0.05, n: 3, stripe: [44, 38, 30] },
  cinder_beetle: { body: [136, 56, 34], wing: null, em: 0.4, n: 3 },
};

function addPests(s, c) {
  const { p, cfg, size: Z } = c;
  const pests = (p.pests || []).filter((x) => x.count > 0);
  const anchorsBase = [[0.46, 1.13 + 1.06 * Z, 0.4], [-0.43, 1.13 + 0.94 * Z, 0.42], [0.08, 1.13 + 1.44 * Z, 0.36], [-0.12, 1.13 + 0.68 * Z, 0.46]];
  pests.forEach((pe, idx) => {
    const def = cfg.pests.list[pe.pestId], look = PEST_LOOK[pe.pestId] || PEST_LOOK.brass_aphid;
    const anchor = anchorsBase[idx % anchorsBase.length];
    const rr = mulberry(900 + idx * 37 + (p.id || 1) * 5);
    const count = look.n;
    for (let b = 0; b < count; b++) {
      const a = rr() * TAU, rad = 0.05 + rr() * 0.14, lift = (rr() - 0.5) * 0.1;
      const bc = [anchor[0] + Math.cos(a) * rad, anchor[1] + lift, anchor[2] + 0.06 + Math.sin(a) * rad * 0.6];
      const br = (pe.pestId === 'glass_midge' ? 0.022 : 0.038) * (0.8 + rr() * 0.4) * Math.max(0.7, Z);
      addSphere(s, bc, br, look.body, { sx: 1, sy: 0.8, sz: 1.22, seg: 6, rings: 3, em: look.em });
      if (look.stripe) addSphere(s, add(bc, [0, 0, 0.012]), br * 0.86, look.stripe, { sx: 0.98, sy: 0.74, sz: 0.3, seg: 6, rings: 2 });
      if (look.wing) {
        for (const sgn of [-1, 1]) addBlade(s, bc, norm([sgn * 0.8, 0.35, 0.45]), br * 2.4, br * 1.35, look.wing, { shape: 'petal', upHint: [0, 0, 1], bow: [sgn * 0.4, 0.3, 0.2], bowAmt: 0.2, fold: 0.05, steps: 2, alpha: pe.pestId === 'glass_midge' ? 0.6 : 0.78, em: look.em * 0.5 });
      }
      if (look.em > 0.2) s.glows.push({ p: bc, r: br * 4.5, c: look.body, a: 0.22 });
      if (look.wing && b === 0) addTube(s, [add(bc, [-br * 0.5, br * 0.6, 0.01]), add(bc, [-br * 1.3, br * 1.6, 0.03]), add(bc, [-br * 1.7, br * 1.2, 0.04])], br * 0.13, br * 0.07, look.stripe || mix3(look.body, [0, 0, 0], 0.35), { seg: 4 });
    }
    s.hotspot({ id: `pest:${pe.pestId}`, kind: 'pest', pestId: pe.pestId, label: `Catch a ${def.name} (${pe.count})`, where: `${def.name} cluster`, enabled: !c.spent, reason: c.spent ? "The day's strength is spent. End the day and take your rest." : '', anchor: [anchor[0], anchor[1] + 0.02, anchor[2] + 0.08], r: 0.23 * Math.max(0.8, Z) + 0.05, priority: 8 });
  });
}

// ---------- dry husk ----------
function addDeadHusk(s, c) {
  const Z = c.size; const baseY = 1.13; const brown = [108, 88, 66], dark = [74, 60, 48];
  const r = mulberry(55 + (c.p.id || 1) * 11);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + r() * 0.6, dx = Math.cos(a), dz = Math.sin(a), h = (0.75 + r() * 0.75) * Math.max(0.55, Z);
    const pts = [[dx * 0.04, baseY, dz * 0.04], [dx * 0.16, baseY + h * 0.38, dz * 0.16], [dx * (0.3 + r() * 0.15), baseY + h * 0.75, dz * 0.3], [dx * (0.45 + r() * 0.25), baseY + h * (0.82 + r() * 0.1), dz * 0.45]];
    addTube(s, pts, 0.04 * Math.max(0.6, Z) + 0.008, 0.012, mix3(dark, brown, r()), { seg: 5, colorFn: (t) => mix3(dark, brown, 0.3 + t * 0.5) });
    addBlade(s, pts[2], norm([dx, 0.1, dz]), 0.28 * Math.max(0.55, Z), 0.09 * Math.max(0.55, Z), mix3(brown, [146, 116, 82], 0.3), { bow: [0, -1, 0], bowAmt: 0.1, droop: [0, -1, 0], droopAmt: 0.65, shape: 'leaf', fold: 0.28, steps: 3 });
  }
  s.hotspot({ id: 'clear', kind: 'clear', label: 'Clear the husk', where: 'The dead specimen', enabled: true, reason: '', anchor: [0, baseY + 0.85 * Math.max(0.55, Z), 0.12], r: 0.8 * Math.max(0.55, Z) + 0.1, priority: 10 });
  return baseY + 1.35 * Math.max(0.55, Z);
}

// ---------- species builders ----------
function addOrchidBloom(s, c, center, scale, rot, fractured = false) {
  const { bloom: BC, accent: AC, glowCol: GC } = c;
  const n = fractured ? 4 : 5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rot + (fractured ? (i % 2 ? 0.25 : -0.12) : 0);
    const elev = i % 2 ? 0.32 : 0.02;
    const dir = norm([Math.cos(a) * 0.96, elev, Math.sin(a) * 0.96]);
    const len = scale * (i % 2 ? 0.27 : 0.235) * (fractured ? (i === 1 ? 0.72 : 0.9) : 1);
    addBlade(s, add(center, mul(dir, 0.02)), dir, len, len * (fractured ? 0.42 : 0.64), BC, {
      tipColor: mix3(BC, AC, 0.55), bow: norm([Math.cos(a) * 0.55, 0.22, Math.sin(a) * 0.55]), bowAmt: 0.3, shape: 'petal', fold: 0.16, steps: fractured ? 2 : 4, em: 0.07, droop: [0, -1, 0], droopAmt: 0.16,
      sideCurve: fractured ? (i % 2 ? 0.16 : -0.1) : 0,
    });
  }
  if (!fractured) {
    // the little lower lip
    const lipDir = norm([Math.cos(rot + 1.7) * 0.42, -0.45, Math.sin(rot + 1.7) * 0.42]);
    addBlade(s, add(center, [0, -0.01, 0]), lipDir, scale * 0.15, scale * 0.12, mix3(BC, AC, 0.62), { tipColor: AC, bow: [0, -1, 0], bowAmt: 0.3, shape: 'petal', fold: 0.22, steps: 3, em: 0.08 });
  } else {
    // floating glassy shards around the bloom
    const rr = mulberry(Math.round(rot * 100) + 7);
    for (let i = 0; i < 6; i++) {
      const a = rr() * TAU, rad = scale * (0.36 + rr() * 0.36), yy = center[1] + (rr() - 0.35) * scale * 0.5;
      const q = [center[0] + Math.cos(a) * rad, yy, center[2] + Math.sin(a) * rad];
      const u = [Math.cos(a + 0.6) * 0.055 * scale, 0.075 * scale, Math.sin(a + 0.6) * 0.055 * scale], v = [-Math.sin(a) * 0.07 * scale, -0.035 * scale, Math.cos(a) * 0.07 * scale];
      s.tri(add(q, u), q, add(q, v), mix3(AC, GC, 0.5), { alpha: 0.55, em: 0.65 });
      s.tri(add(q, v), q, add(q, mul(u, -0.7)), mix3(BC, GC, 0.4), { alpha: 0.5, em: 0.55 });
    }
    s.glows.push({ p: center, r: scale * 0.6, c: GC, a: 0.2 });
  }
  addSphere(s, center, scale * 0.048 + 0.01, mix3(AC, [255, 218, 142], 0.4), { seg: 8, rings: 4, em: 0.18 });
  if (!fractured) s.glows.push({ p: center, r: scale * 0.42, c: mix3(GC, BC, 0.45), a: 0.17 });
}

function buildOrchid(s, c, fractured = false) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(97 + (c.p.id || 1) * 17 + (fractured ? 31 : 0));
  const baseY = 1.13; let top = 1.25;
  const nLeaves = Math.min(fractured ? 6 : 7, 4 + Math.floor(h * 3));
  for (let i = 0; i < nLeaves; i++) {
    const a = -2.3 + i * (4.6 / Math.max(1, nLeaves - 1)) + (r() - 0.5) * 0.26;
    const dx = Math.cos(a), dz = Math.sin(a);
    const len = Z * (0.78 + 0.34 * r()) * (i < 2 ? 0.88 : 1);
    const wid = Z * (fractured ? 0.14 : 0.215) * (0.82 + 0.3 * r());
    const base = [dx * 0.065, baseY + 0.012 * i, dz * 0.065];
    const dir = norm([dx * 0.86, 0.5 + 0.26 * r(), dz * 0.86]);
    addBlade(s, base, dir, len, wid, mix3(LC, [46, 66, 52], 0.08), {
      tipColor: mix3(LC, [208, 222, 188], fractured ? 0.38 : 0.24), bow: [0, 1, 0], bowAmt: fractured ? 0.08 : 0.26,
      droop: [0, -1, 0], droopAmt: 0.11 + droop * 0.55, fold: fractured ? 0.32 : 0.17, steps: fractured ? 2 : 4, shape: 'leaf',
      sideCurve: fractured ? (i % 2 ? 0.2 : -0.16) : (r() - 0.5) * 0.12,
    });
    if (fractured) {
      // second splintered half of the leaf
      const dir2 = norm(add(dir, [(r() - 0.5) * 0.4, -0.06, (r() - 0.5) * 0.4]));
      addBlade(s, add(base, [dx * 0.12, 0.02, dz * 0.12]), dir2, len * 0.55, wid * 0.42, mix3(LC, [190, 205, 196], 0.3), { tipColor: mix3(LC, AC, 0.45), bow: [0, 1, 0], bowAmt: 0.06, droop: [0, -1, 0], droopAmt: 0.35, fold: 0.3, steps: 2, sideCurve: 0.22 });
    }
    top = Math.max(top, base[1] + dir[1] * len * 0.9 + len * 0.08);
  }
  // Flower spikes only appear when the orchid is budding; younger plants are a rosette of leaves.
  const nSpikes = c.budding ? (h > 0.72 ? 2 : 1) : 0;
  for (let j = 0; j < nSpikes; j++) {
    const side = (j === 0 ? -1 : 1);
    const stretch = j === 0 ? 1 : 0.78;
    const pts = [
      [side * 0.06, baseY, side * 0.04], [side * 0.2 * Z, baseY + 0.5 * Z * stretch, side * 0.1 * Z], [side * 0.38 * Z, baseY + 1.05 * Z * stretch, side * 0.16 * Z],
      [side * 0.54 * Z, baseY + 1.5 * Z * stretch, side * 0.12 * Z], [side * 0.62 * Z, baseY + 1.82 * Z * stretch, side * 0.04 * Z],
    ];
    addTube(s, pts, 0.036 * Z + 0.012, 0.018 * Z + 0.006, mix3(LC, [96, 122, 86], 0.25), { seg: 6, colorFn: (t) => mix3(LC, [134, 154, 114], 0.12 + 0.24 * t) });
    top = Math.max(top, baseY + 1.92 * Z * stretch);
    const nodeT = j === 0 ? [0.56, 0.73, 0.9] : [0.68, 0.9];
    nodeT.forEach((t, k) => {
      const node = samplePath(pts, t);
      const center = [node[0] + side * 0.15 * Z, node[1] + 0.025, node[2] + 0.15 * Z + k * 0.01];
      if (hasBloom) addOrchidBloom(s, c, center, Z * (0.7 + 0.12 * r()) * (j === 0 ? 1 : 0.9), k * 1.3 + j * 0.7, fractured);
      else if (budding) addSphere(s, center, 0.07 * Z + 0.018, mix3(LC, AC, 0.5), { sx: 0.8, sy: 1.65, sz: 0.8, seg: 6, rings: 3, em: 0.02 });
    });
  }
  return top;
}

function buildFern(s, c) {
  const { size: Z, leaf: LC, glowCol: GC, h, droop } = c;
  const r = mulberry(191 + (c.p.id || 1) * 23); const baseY = 1.13; let top = 1.3;
  const n = Math.min(12, 5 + Math.floor(h * 7));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 0.45, dx = Math.cos(a), dz = Math.sin(a);
    const reach = (0.92 + 0.62 * r()) * Z, rise = (1.0 + 0.62 * r()) * Z;
    const pts = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, R = reach * (0.1 + 0.9 * t), yy = baseY + rise * Math.sin(t * Math.PI * 0.72) - (0.08 + 0.22 * droop) * Z * t * t;
      pts.push([dx * R, yy, dz * R]);
    }
    addTube(s, pts, 0.028 * Z + 0.005, 0.008 * Z + 0.003, mix3(LC, [94, 70, 52], 0.25), { seg: 5, colorFn: (t) => mix3(LC, [196, 106, 54], 0.12 + 0.5 * t) });
    for (let k = 1; k <= 4; k++) {
      const t = k / 4.45, pos = samplePath(pts, t), tan = norm(sub(samplePath(pts, Math.min(1, t + 0.04)), pos));
      const side = norm(cross(tan, [0, 1, 0]));
      for (const sgn of [-1, 1]) {
        const pdir = norm(add(mul(side, sgn * 0.85), mul(tan, 0.24)));
        const plen = 0.25 * Z * (Math.sin(Math.PI * Math.min(1, t * 1.05)) * 0.8 + 0.24);
        addBlade(s, pos, pdir, plen, 0.07 * Z + 0.01, mix3(LC, [212, 120, 58], 0.18 + 0.55 * t), { tipColor: mix3(LC, GC, 0.5), bow: [0, 1, 0], bowAmt: 0.2, shape: 'leaf', fold: 0.12, steps: 2, em: t > 0.78 ? 0.16 : 0 });
      }
    }
    const tip = samplePath(pts, 1);
    addSphere(s, tip, 0.045 * Z + 0.012, mix3(GC, [255, 132, 44], 0.35), { seg: 6, rings: 3, em: c.hasBloom ? 0.82 : 0.45 });
    s.glows.push({ p: tip, r: 0.3 * Z, c: GC, a: c.hasBloom ? 0.4 : 0.22 });
    top = Math.max(top, tip[1] + 0.1);
  }
  return top;
}

function addLantern(s, center, scale, c, dim) {
  const { bloom: BC, accent: AC, glowCol: GC, leaf: LC } = c;
  const col = dim ? mix3(BC, [96, 86, 68], 0.55) : BC;
  const prof = [{ r: 0.02, y: 0.24 }, { r: 0.1, y: 0.22 }, { r: 0.22, y: 0.1 }, { r: 0.27, y: -0.03 }, { r: 0.24, y: -0.16 }, { r: 0.13, y: -0.27 }, { r: 0.03, y: -0.33 }];
  addLathe(s, { cx: center[0], cz: center[2], cy: center[1], scale, profile: prof, seg: 9, color: (k) => mix3(col, AC, 0.1 + 0.34 * (k / 5)), em: dim ? 0.04 : 0.62 });
  addSphere(s, add(center, [0, 0.26 * scale, 0]), 0.085 * scale, BRASS_HI, { sy: 0.6, seg: 7, rings: 2, em: 0.08 });
  addSphere(s, add(center, [0, -0.34 * scale, 0]), 0.06 * scale, BRASS, { sy: 0.7, seg: 7, rings: 2 });
  addTube(s, [add(center, [-0.06 * scale, 0.28 * scale, 0]), add(center, [0, 0.36 * scale, 0]), add(center, [0.06 * scale, 0.28 * scale, 0])], 0.02 * scale, 0.02 * scale, BRASS, { seg: 4 });
  if (!dim) s.glows.push({ p: center, r: scale * 0.86, c: GC, a: 0.36 });
}

function buildLantern(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(233 + (c.p.id || 1) * 29); const baseY = 1.13; let top = 1.3;
  const nStems = h > 0.72 ? 3 : 2;
  for (let st = 0; st < nStems; st++) {
    const a = st * 2.3 + 0.4 + r() * 0.2, dx = Math.cos(a), dz = Math.sin(a);
    const height = (1.55 + 0.45 * r()) * Z * (st === 0 ? 1.08 : 0.86), lean = (0.2 + 0.22 * r()) * Z;
    const pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([dx * lean * Math.sin(t * Math.PI * 0.62) + dx * 0.03, baseY + height * t, dz * lean * Math.sin(t * Math.PI * 0.62) + dz * 0.03]); }
    addTube(s, pts, 0.042 * Z + 0.01, 0.022 * Z + 0.006, mix3(LC, [98, 124, 88], 0.25), { seg: 6, colorFn: (t) => mix3(LC, [142, 164, 112], 0.1 + 0.22 * t) });
    for (let k = 0; k < 4; k++) {
      const t = 0.2 + k * 0.17, pos = samplePath(pts, t), ta = a + k * 1.8 + st;
      const la = norm([Math.cos(ta) * 0.95, 0.26, Math.sin(ta) * 0.95]);
      addBlade(s, pos, la, (0.3 + 0.1 * r()) * Z, 0.14 * Z, mix3(LC, [136, 160, 104], 0.1), { tipColor: mix3(LC, [196, 208, 140], 0.28), bow: [0, 1, 0], bowAmt: 0.28, droop: [0, -1, 0], droopAmt: 0.14 + droop * 0.45, shape: 'leaf', fold: 0.18, steps: 3 });
    }
    const nodeT = st === 0 ? [0.56, 0.72, 0.88, 1.0] : [0.65, 0.84, 0.98];
    nodeT.forEach((t, k) => {
      const node = samplePath(pts, t), na = a + k * 2.1 + st * 0.9;
      const out = [Math.cos(na), 0, Math.sin(na)];
      const reach = (0.26 + 0.12 * r()) * Z, rise = (0.16 + 0.08 * r()) * Z;
      const end = [node[0] + out[0] * reach, node[1] + rise, node[2] + out[2] * reach];
      const mid = [node[0] + out[0] * reach * 0.55, node[1] + rise * 1.35, node[2] + out[2] * reach * 0.55];
      addTube(s, [node, mid, end], 0.022 * Z + 0.006, 0.012 * Z + 0.004, mix3(LC, [112, 142, 96], 0.3), { seg: 5 });
      const scale = Z * (0.88 + 0.16 * r()) * (st === 0 ? 1 : 0.9);
      const center = [end[0], end[1] - 0.24 * scale, end[2]];
      if (hasBloom) addLantern(s, center, scale, c, !c.hasGlow);
      else if (budding) addSphere(s, [center[0], center[1] + 0.08 * scale, center[2]], 0.095 * scale, mix3(LC, BC, 0.38), { sx: 0.85, sy: 1.25, sz: 0.85, seg: 7, rings: 3, em: 0.02 });
      top = Math.max(top, end[1] + 0.05);
    });
  }
  return top;
}

function buildMushroom(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h } = c;
  const r = mulberry(271 + (c.p.id || 1) * 31); const baseY = 1.13; let top = 1.3;
  const n = Math.min(6, 2 + Math.floor(h * 5));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + r() * 0.6, rad = (0.07 + 0.3 * r()) * Z, dx = Math.cos(a), dz = Math.sin(a);
    const tall = (i === 0 ? 1.18 : 0.72 + 0.36 * r()) * (0.42 + 0.52 * h) * Z + 0.16 * Z;
    const cx = dx * rad, cz = dz * rad;
    const pts = [[dx * 0.04, baseY, dz * 0.04], [dx * rad * 0.5, baseY + tall * 0.55, dz * rad * 0.5], [cx + dx * 0.04 * Z, baseY + tall, cz + dz * 0.04 * Z]];
    const stemR = (0.068 + 0.025 * r()) * Z + 0.012;
    addTube(s, pts, stemR * 1.12, stemR * 0.85, mix3(LC, [228, 212, 188], 0.55), { seg: 7, colorFn: (t) => mix3(mix3(LC, [224, 208, 182], 0.62), [180, 160, 128], 0.25 * t) });
    const capR = (0.24 + 0.16 * r()) * Z * (i === 0 ? 1.16 : 0.9), capH = capR * 0.64, capY = baseY + tall;
    const cc = [cx + dx * 0.04 * Z, capY, cz + dz * 0.04 * Z];
    addLathe(s, {
      cx: cc[0], cz: cc[2], cy: cc[1], seg: 14,
      profile: [{ r: capR, y: 0, b: 'gills' }, { r: capR * 0.98, y: capH * 0.18, b: 'skin' }, { r: capR * 0.88, y: capH * 0.46, b: 'skin' }, { r: capR * 0.66, y: capH * 0.74, b: 'skin' }, { r: capR * 0.34, y: capH * 0.93, b: 'skin' }, { r: 0.012, y: capH, b: 'skin' }],
      color: (k, j, ang, nb) => { if (k === 0) return mix3([92, 60, 42], [140, 100, 66], hash2(i + 1, j) * 0.4); const t = k / (nb - 1); let col = mix3(mix3(BC, AC, 0.12 + 0.45 * t), LC, i === 0 ? 0.05 : 0.14 + 0.16 * hash2(i * 3, j)); if (hash2(i + j * 3, 9) > 0.86) col = mix3(col, [70, 44, 34], 0.42); return col; }, em: 0.025,
    });
    for (let q = 0; q < 4; q++) {
      const qa = r() * TAU, qr = r() * capR * 0.62, qh = capH * (0.94 - 0.6 * Math.pow(qr / capR, 1.6));
      addSphere(s, [cc[0] + Math.cos(qa) * qr, cc[1] + qh + 0.012, cc[2] + Math.sin(qa) * qr], capR * (0.055 + 0.04 * r()), mix3(AC, [250, 230, 190], 0.4), { sx: 1.25, sy: 0.45, sz: 1.25, seg: 6, rings: 2, em: 0.12 });
    }
    top = Math.max(top, cc[1] + capH + 0.04);
  }
  return top;
}

function buildVine(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(307 + (c.p.id || 1) * 37); const baseY = 1.13; let top = 1.3;
  const topY = baseY + 2.08 * Z;
  // small brass trellis
  for (const sx of [-0.34, 0.34]) addTube(s, [[sx * Z, baseY, -0.18 * Z], [sx * Z * 0.9, baseY + 1.1 * Z, -0.18 * Z], [sx * Z * 1.04, topY, -0.18 * Z]], 0.025 * Z + 0.006, 0.02 * Z + 0.005, BRASS_DK, { seg: 5, colorFn: (t) => mix3(BRASS_DK, BRASS, 0.2 + 0.3 * Math.sin(t * 9)) });
  addTube(s, [[-0.37 * Z, baseY + 1.12 * Z, -0.18 * Z], [0, baseY + 1.18 * Z, -0.16 * Z], [0.37 * Z, baseY + 1.12 * Z, -0.18 * Z]], 0.018 * Z + 0.005, 0.018 * Z + 0.005, BRASS, { seg: 5 });
  addTube(s, [[-0.37 * Z, baseY + 2.02 * Z, -0.18 * Z], [-0.18 * Z, baseY + 2.08 * Z, -0.18 * Z]], 0.018 * Z + 0.005, 0.018 * Z + 0.005, BRASS, { seg: 5 });
  addTube(s, [[0.18 * Z, baseY + 2.08 * Z, -0.18 * Z], [0.37 * Z, baseY + 2.02 * Z, -0.18 * Z]], 0.018 * Z + 0.005, 0.018 * Z + 0.005, BRASS, { seg: 5 });
  const nStems = h > 0.7 ? 3 : 2;
  for (let st = 0; st < nStems; st++) {
    const pts = [], turns = 1.05 + st * 0.18, phase = st * 1.9 + 0.4, maxY = baseY + (1.85 + 0.2 * r()) * Z * (st === 0 ? 1.03 : 0.9);
    for (let k = 0; k <= 9; k++) { const t = k / 9, ang = phase + t * TAU * turns, rad = (0.1 + 0.19 * t) * Z * (0.72 + 0.28 * Math.sin(Math.PI * t)); pts.push([Math.cos(ang) * rad + Math.sin(t * 5 + st) * 0.03, baseY + (maxY - baseY) * t, Math.sin(ang) * rad + Math.cos(t * 4 + st) * 0.03]); }
    addTube(s, pts, 0.042 * Z + 0.01, 0.02 * Z + 0.006, mix3(LC, [104, 112, 82], 0.25), { seg: 6, colorFn: (t) => mix3(LC, [150, 152, 112], 0.08 + 0.24 * t) });
    const leafT = [0.14, 0.28, 0.42, 0.56, 0.7, 0.84];
    leafT.forEach((t, k) => {
      if (st > 0 && k % 2 === 1) return;
      const pos = samplePath(pts, t), ang = phase + t * TAU * turns + 1.25 + k * 0.8;
      const dir = norm([Math.cos(ang) * 0.95, 0.24 + 0.1 * (k % 2), Math.sin(ang) * 0.95]);
      addBlade(s, pos, dir, (0.27 + 0.11 * r()) * Z, 0.22 * Z, mix3(LC, [124, 132, 92], 0.1), { tipColor: mix3(LC, [196, 198, 140], 0.26), bow: [0, 1, 0], bowAmt: 0.3, droop: [0, -1, 0], droopAmt: 0.12 + droop * 0.45, shape: 'leaf', fold: 0.2, steps: 3 });
    });
    const flT = st === 0 ? [0.64, 0.8, 0.95] : [0.78, 0.95];
    flT.forEach((t, k) => {
      const pos = samplePath(pts, t), ang = phase + t * TAU * turns + 0.7 + k * 1.4;
      const center = [pos[0] + Math.cos(ang) * 0.16 * Z, pos[1] + 0.03, pos[2] + Math.sin(ang) * 0.16 * Z];
      addTube(s, [pos, center], 0.015 * Z + 0.004, 0.011 * Z + 0.004, mix3(LC, [128, 138, 98], 0.3), { seg: 4 });
      if (hasBloom) {
        const sc = Z * (0.72 + 0.1 * r());
        for (let q = 0; q < 5; q++) {
          const fa = (q / 5) * TAU + k; const dir = norm([Math.cos(fa) * 0.9, 0.4, Math.sin(fa) * 0.9]);
          addBlade(s, center, dir, 0.14 * sc, 0.08 * sc, mix3(BC, [205, 190, 204], 0.2), { tipColor: AC, bow: norm([Math.cos(fa) * 0.3, 0.2, Math.sin(fa) * 0.3]), bowAmt: 0.24, shape: 'petal', fold: 0.18, steps: 2, em: 0.06 });
        }
        addSphere(s, center, 0.042 * sc, mix3(AC, [250, 220, 140], 0.4), { seg: 6, rings: 3, em: 0.18 });
        s.glows.push({ p: center, r: 0.28 * sc, c: c.glowCol, a: 0.16 });
      } else if (budding) addSphere(s, center, 0.05 * Z + 0.012, mix3(LC, BC, 0.35), { sx: 0.85, sy: 1.2, sz: 0.85, seg: 6, rings: 2 });
    });
    top = Math.max(top, maxY + 0.05);
  }
  return top;
}

function addLilyBloom(s, c, center, scale, rot) {
  const { bloom: BC, accent: AC, glowCol: GC } = c;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rot, elev = 0.52 - (i % 2) * 0.19;
    const dir = norm([Math.cos(a) * 0.95, elev, Math.sin(a) * 0.95]);
    const len = scale * (0.42 + (i % 2 ? -0.035 : 0));
    addBlade(s, center, dir, len, len * 0.34, BC, { tipColor: mix3(BC, AC, 0.52), bow: norm([Math.cos(a) * 0.34, -0.55, Math.sin(a) * 0.34]), bowAmt: 0.52, upHint: [0, 1, 0], shape: 'petal', fold: 0.18, steps: 4, em: 0.08, droop: [0, -1, 0], droopAmt: 0.28 });
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + rot + 0.5, dir = norm([Math.cos(a) * 0.42, 0.78, Math.sin(a) * 0.42]);
    addBlade(s, center, dir, scale * 0.3, scale * 0.17, mix3(BC, AC, 0.3), { tipColor: AC, bow: norm([Math.cos(a) * 0.2, 0.18, Math.sin(a) * 0.2]), bowAmt: 0.32, upHint: [0, 1, 0], shape: 'petal', fold: 0.2, steps: 3, em: 0.1 });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.3 + rot, tip = add(center, [Math.cos(a) * 0.13 * scale, 0.2 * scale, Math.sin(a) * 0.13 * scale]);
    addTube(s, [center, tip], 0.012 * scale, 0.007 * scale, AC, { seg: 4 });
    addSphere(s, tip, 0.034 * scale, mix3(AC, [232, 168, 62], 0.55), { seg: 5, rings: 2, em: 0.22 });
  }
  addSphere(s, center, scale * 0.062, mix3(AC, [208, 180, 88], 0.35), { seg: 8, rings: 4 });
  s.glows.push({ p: center, r: scale * 0.62, c: GC, a: 0.16 });
}

function buildLily(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(347 + (c.p.id || 1) * 41); const baseY = 1.13; let top = 1.3;
  const nStems = h > 0.9 ? 3 : h > 0.58 ? 2 : 1;
  for (let st = 0; st < nStems; st++) {
    const a = st * 2.3 + 0.5 + r() * 0.25, dx = Math.cos(a), dz = Math.sin(a);
    const height = (1.72 + 0.34 * r()) * Z * (st === 0 ? 1.08 : 0.84), lean = (0.2 + 0.2 * r()) * Z;
    const pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([dx * lean * Math.sin(t * Math.PI * 0.6) + dx * 0.03, baseY + height * t, dz * lean * Math.sin(t * Math.PI * 0.6) + dz * 0.03]); }
    addTube(s, pts, 0.047 * Z + 0.01, 0.023 * Z + 0.007, mix3(LC, [104, 134, 106], 0.25), { seg: 6, colorFn: (t) => mix3(LC, [148, 174, 132], 0.1 + 0.22 * t) });
    const leafT = st === 0 ? [0.14, 0.28, 0.42, 0.56, 0.68] : [0.18, 0.36, 0.52];
    leafT.forEach((t, k) => {
      const pos = samplePath(pts, t), la = a + k * 2.25 + st * 1.2;
      const dir = norm([Math.cos(la) * 0.95, 0.16, Math.sin(la) * 0.95]);
      addBlade(s, pos, dir, (0.48 + 0.14 * r()) * Z * (1 - 0.25 * t), 0.075 * Z, mix3(LC, [124, 148, 116], 0.1), { tipColor: mix3(LC, [190, 204, 164], 0.26), bow: [0, 1, 0], bowAmt: 0.15, droop: [0, -1, 0], droopAmt: 0.18 + droop * 0.45, shape: 'leaf', fold: 0.15, steps: 4 });
    });
    const tip = pts[pts.length - 1];
    if (hasBloom) {
      const scale = Z * (0.92 + 0.12 * r()) * (st === 0 ? 1 : 0.84);
      addLilyBloom(s, c, [tip[0] + dx * 0.02, tip[1] + 0.02, tip[2] + dz * 0.02], scale, st * 1.1 + 0.4);
      top = Math.max(top, tip[1] + 0.08 + scale * 0.36);
    } else if (budding) {
      for (let k = 0; k < (st === 0 ? 2 : 1); k++) {
        const bp = add(samplePath(pts, 0.94), [(k ? -0.09 : 0.1) * Z, 0.04, 0.05 * Z]);
        addSphere(s, bp, 0.085 * Z + 0.015, mix3(LC, BC, 0.42), { sx: 0.8, sy: 1.75, sz: 0.8, seg: 7, rings: 3, em: 0.03 });
      }
      top = Math.max(top, tip[1] + 0.14 * Z);
    } else top = Math.max(top, tip[1]);
  }
  return top;
}

function buildTrap(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(379 + (c.p.id || 1) * 43); const baseY = 1.13; let top = 1.3;
  const n = 5 + (h > 0.82 ? 2 : h > 0.5 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.32 + r() * 0.28, dx = Math.cos(a), dz = Math.sin(a), out = [dx, 0, dz];
    const reach = (0.56 + 0.18 * r()) * Z * (i === 0 ? 0.86 : 1), lift = (0.28 + 0.28 * r()) * Z;
    const pts = [[dx * 0.05, baseY, dz * 0.05], [dx * reach * 0.48, baseY + lift * 0.86, dz * reach * 0.48], [dx * reach, baseY + lift * 0.62, dz * reach]];
    addTube(s, pts, 0.038 * Z + 0.01, 0.028 * Z + 0.008, mix3(LC, [84, 108, 66], 0.22), { seg: 6, colorFn: (t) => mix3(LC, [150, 172, 112], 0.1 + 0.2 * t) });
    addBlade(s, [dx * 0.05, baseY, dz * 0.05], norm([dx * 0.92, 0.3, dz * 0.92]), reach * 0.98, 0.25 * Z, mix3(LC, [70, 96, 58], 0.14), { tipColor: mix3(LC, [166, 192, 122], 0.26), bow: [0, 1, 0], bowAmt: 0.22, droop: [0, -1, 0], droopAmt: 0.14 + droop * 0.4, shape: 'leaf', fold: 0.22, steps: 3 });
    const hinge = pts[2], side = norm(cross([0, 1, 0], out)).length ? norm(cross([0, 1, 0], out)) : [1, 0, 0];
    const open = hasBloom ? 0.64 : budding ? 0.34 : 0.15;
    const lobes = [[norm(add(mul(out, Math.cos(open * 0.6)), mul([0, 1, 0], Math.sin(open * 0.6)))), mix3(LC, BC, 0.3), [0, 1, 0]], [norm(add(mul(out, Math.cos(-open * 0.55)), mul([0, 1, 0], Math.sin(-open * 0.55)))), mix3(BC, LC, 0.12), [0, -1, 0]]];
    lobes.forEach(([dir, col, bowDir], li) => {
      const len = (0.32 + 0.04 * r()) * Z * (0.9 + open * 0.2), width = 0.29 * Z;
      addBlade(s, hinge, dir, len, width, col, { tipColor: mix3(col, AC, li === 0 ? 0.2 : 0.5), bow: bowDir, bowAmt: 0.36, upHint: side, shape: 'petal', fold: 0.34, steps: 3, em: hasBloom ? 0.07 : 0.015 });
      // teeth along the outer rim
      for (let q = 0; q < 4; q++) {
        const base = add(add(hinge, mul(dir, len * 0.94)), mul(side, (q - 1.5) * width * 0.2));
        const tdir = norm(add(dir, mul(bowDir, 0.35)));
        addTube(s, [base, add(base, mul(tdir, 0.07 * Z))], 0.014 * Z + 0.004, 0.003, mix3(AC, [230, 220, 172], 0.25), { seg: 4 });
      }
    });
    if (hasBloom) addSphere(s, add(hinge, [0, 0.02 * Z, 0]), 0.045 * Z, AC, { seg: 6, rings: 3, em: 0.18 });
    top = Math.max(top, hinge[1] + 0.31 * Z);
  }
  return top;
}

function addPoppyBloom(s, c, center, scale, rot) {
  const { bloom: BC, accent: AC, glowCol: GC, isEmber, pal } = c;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + rot, elev = 0.46 + (i % 2) * 0.12, dir = norm([Math.cos(a) * 0.95, elev, Math.sin(a) * 0.95]);
    const len = scale * (0.39 + (i % 2) * 0.045);
    addBlade(s, add(center, [0, -0.02, 0]), dir, len, len * 0.92, BC, { tipColor: mix3(BC, AC, isEmber ? 0.32 : 0.5), bow: norm([Math.cos(a) * 0.35, -0.28, Math.sin(a) * 0.35]), bowAmt: 0.38, upHint: [0, 1, 0], shape: 'petal', fold: 0.22, steps: 4, em: isEmber ? 0.2 : 0.055, droop: [0, -1, 0], droopAmt: 0.22 });
  }
  for (let i = 0; i < 2; i++) {
    const a = rot + 0.7 + i * Math.PI, dir = norm([Math.cos(a) * 0.5, 0.78, Math.sin(a) * 0.5]);
    addBlade(s, center, dir, scale * 0.27, scale * 0.25, mix3(BC, AC, 0.34), { tipColor: mix3(AC, [255, 250, 220], 0.25), bow: norm([Math.cos(a) * 0.2, 0.15, Math.sin(a) * 0.2]), bowAmt: 0.3, upHint: [0, 1, 0], shape: 'petal', fold: 0.22, steps: 3, em: isEmber ? 0.2 : 0.07 });
  }
  addSphere(s, add(center, [0, 0.02, 0]), 0.078 * scale, mix3(AC, pal.leaf, 0.35), { seg: 8, rings: 4 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + rot; addSphere(s, add(center, [Math.cos(a) * 0.118 * scale, 0.033, Math.sin(a) * 0.118 * scale]), 0.023 * scale, mix3(AC, [244, 200, 82], 0.55), { seg: 5, rings: 2, em: 0.14 });
  }
  s.glows.push({ p: center, r: scale * (isEmber ? 0.74 : 0.45), c: GC, a: isEmber ? 0.28 : 0.12 });
  if (isEmber) {
    const rr = mulberry(Math.round(rot * 100) + 3);
    for (let i = 0; i < 7; i++) s.glows.push({ p: add(center, [(rr() - 0.5) * 1.3 * scale, 0.2 * scale + rr() * 0.55 * scale, (rr() - 0.5) * 0.8 * scale]), r: 0.085 * scale, c: [255, 142, 62], a: 0.52 });
  }
}

function buildPoppy(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(419 + (c.p.id || 1) * 47); const baseY = 1.13; let top = 1.3;
  const n = Math.min(5, 2 + Math.floor(h * 3));
  for (let st = 0; st < n; st++) {
    const a = st * 2.39996 + 0.3 + r() * 0.5, dx = Math.cos(a), dz = Math.sin(a), lean = (0.26 + 0.3 * r()) * Z, height = (1.25 + 0.55 * r()) * Z * (st === 0 ? 1.08 : 0.88);
    const pts = [];
    for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push([dx * lean * Math.sin(t * Math.PI * 0.58) + (r() - 0.5) * 0.04, baseY + height * t, dz * lean * Math.sin(t * Math.PI * 0.58) + (r() - 0.5) * 0.04]); }
    addTube(s, pts, 0.028 * Z + 0.007, 0.018 * Z + 0.005, mix3(LC, [112, 102, 72], 0.28), { seg: 5, colorFn: (t) => mix3(LC, [150, 140, 98], 0.12 + 0.2 * t) });
    const leafT = st === 0 ? [0.16, 0.34, 0.52] : [0.24, 0.46];
    leafT.forEach((t, k) => {
      const pos = samplePath(pts, t), la = a + (k % 2 ? 1.45 : -1.35) + st;
      addBlade(s, pos, norm([Math.cos(la) * 0.94, 0.16, Math.sin(la) * 0.94]), (0.4 + 0.12 * r()) * Z * (1 - 0.25 * t), 0.17 * Z, mix3(LC, [116, 110, 82], 0.1), { tipColor: mix3(LC, [192, 162, 94], 0.28), bow: [0, 1, 0], bowAmt: 0.24, droop: [0, -1, 0], droopAmt: 0.16 + droop * 0.48, shape: 'leaf', fold: 0.17, steps: 3 });
    });
    const tip = pts[pts.length - 1];
    if (hasBloom && st < (h > 0.84 ? 3 : 2)) {
      const scale = Z * (0.8 + 0.2 * r()) * (st === 0 ? 1 : 0.86);
      addPoppyBloom(s, c, [tip[0], tip[1] + 0.02, tip[2]], scale, st * 1.2 + 0.4);
      top = Math.max(top, tip[1] + scale * 0.42);
    } else if (budding) {
      const bc = add(tip, [dx * 0.06 * Z, 0.04 * Z, dz * 0.06 * Z]);
      addSphere(s, bc, 0.085 * Z + 0.015, mix3(LC, BC, 0.34), { sx: 0.82, sy: 1.28, sz: 0.82, seg: 7, rings: 3 });
      addSphere(s, add(bc, [0, 0.105 * Z, 0]), 0.045 * Z, mix3(LC, AC, 0.3), { sy: 0.45, seg: 6, rings: 2 });
      top = Math.max(top, bc[1] + 0.13 * Z);
    } else top = Math.max(top, tip[1]);
  }
  return top;
}

function buildPods(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, glowCol: GC, h, hasBloom, budding, droop } = c;
  const r = mulberry(457 + (c.p.id || 1) * 53); const baseY = 1.13; let top = 1.3;
  const trunk = [[0.02, baseY, 0.02], [0.06 * Z, baseY + 0.55 * Z, 0.04 * Z], [-0.03 * Z, baseY + 1.15 * Z, 0.02], [0.05 * Z, baseY + 1.65 * Z, -0.02 * Z], [0.02 * Z, baseY + 1.98 * Z, 0.02 * Z]];
  addTube(s, trunk, 0.078 * Z + 0.012, 0.04 * Z + 0.01, mix3(LC, [92, 116, 64], 0.28), { seg: 7, colorFn: (t) => mix3(LC, [150, 176, 96], 0.08 + 0.24 * t) });
  top = Math.max(top, baseY + 2.02 * Z);
  const nLeaves = Math.min(6, 3 + Math.floor(h * 3));
  for (let i = 0; i < nLeaves; i++) {
    const a = -2.2 + i * (4.4 / Math.max(1, nLeaves - 1)) + (r() - 0.5) * 0.3, dx = Math.cos(a), dz = Math.sin(a);
    addBlade(s, [dx * 0.06, baseY + 0.015 * i, dz * 0.06], norm([dx * 0.94, 0.32, dz * 0.94]), Z * (0.75 + 0.25 * r()), 0.32 * Z, mix3(LC, [84, 108, 60], 0.1), { tipColor: mix3(LC, [182, 204, 114], 0.24), bow: [0, 1, 0], bowAmt: 0.28, droop: [0, -1, 0], droopAmt: 0.12 + droop * 0.45, shape: 'leaf', fold: 0.2, steps: 4 });
    top = Math.max(top, baseY + 0.3 * Z);
  }
  const branches = [];
  const nBranch = h > 0.7 ? 3 : 2;
  for (let b = 0; b < nBranch; b++) {
    const t = 0.48 + b * 0.16, start = samplePath(trunk, t), a = b * 2.3 + 0.5 + r() * 0.3, dx = Math.cos(a), dz = Math.sin(a), reach = (0.46 + 0.22 * r()) * Z, rise = (0.22 + 0.2 * r()) * Z;
    const pts = [start, [start[0] + dx * reach * 0.5, start[1] + rise * 0.6, start[2] + dz * reach * 0.5], [start[0] + dx * reach, start[1] + rise, start[2] + dz * reach]];
    addTube(s, pts, 0.034 * Z + 0.008, 0.02 * Z + 0.006, mix3(LC, [98, 124, 66], 0.25), { seg: 5 }); branches.push({ pts, dx, dz });
    top = Math.max(top, pts[2][1] + 0.1);
  }
  // hanging pods
  const podSpots = [];
  for (let b = 0; b < branches.length; b++) {
    const br = branches[b];
    podSpots.push({ from: br.pts[1], pos: [br.pts[1][0] + br.dx * 0.16 * Z, br.pts[1][1] - 0.15 * Z, br.pts[1][2] + br.dz * 0.16 * Z], s: 0.92 + 0.12 * r() });
    podSpots.push({ from: br.pts[2], pos: [br.pts[2][0] + br.dx * 0.1 * Z, br.pts[2][1] + 0.06 * Z, br.pts[2][2] + br.dz * 0.1 * Z], s: 0.82 + 0.1 * r() });
  }
  podSpots.push({ from: trunk[3], pos: [0.2 * Z, trunk[3][1] - 0.02 * Z, 0.16 * Z], s: 0.92 });
  podSpots.forEach((spot, pi) => {
    const pod = spot.pos, sc = Z * spot.s * (0.72 + 0.25 * h), rad = 0.155 * sc;
    addTube(s, [spot.from, add(spot.pos, [0, rad * 0.8, 0])], 0.022 * Z + 0.006, 0.014 * Z + 0.005, mix3(LC, [112, 140, 74], 0.2), { seg: 5 });
    addSphere(s, pod, rad, mix3(LC, BC, 0.62), { sx: 0.95, sy: 1.38, sz: 0.88, seg: 10, rings: 6, em: 0.02 });
    // longitudinal ridges
    for (const ang of [-0.55, 0.55]) addTube(s, [add(pod, [Math.sin(ang) * rad * 0.6, -rad * 1.12, Math.cos(ang) * rad * 0.72]), add(pod, [Math.sin(ang) * rad * 0.94, 0, Math.cos(ang) * rad * 0.86]), add(pod, [Math.sin(ang) * rad * 0.55, rad * 1.12, Math.cos(ang) * rad * 0.62])], 0.012 * sc, 0.01 * sc, mix3(LC, [66, 88, 48], 0.3), { seg: 4 });
    if (hasBloom) {
      for (let q = -1; q <= 1; q++) {
        const seedP = add(pod, [0.02 * sc * q, q * rad * 0.52, rad * 0.86]);
        addSphere(s, seedP, 0.042 * sc, mix3(GC, [255, 240, 154], 0.45), { seg: 6, rings: 3, em: 0.88 });
        s.glows.push({ p: seedP, r: rad * 0.9, c: GC, a: 0.28 });
      }
    } else if (budding) {
      // tight seam
      addTube(s, [add(pod, [0, rad * 1.1, rad * 0.5]), add(pod, [0, 0, rad * 0.9]), add(pod, [0, -rad * 1.1, rad * 0.5])], 0.012 * sc, 0.012 * sc, mix3(LC, [70, 92, 48], 0.4), { seg: 4 });
    }
    top = Math.max(top, pod[1] + rad * 1.45);
  });
  // curling tendrils from the crown
  for (let ti = 0; ti < 2; ti++) {
    const pts = [], start = trunk[4], dir = ti ? 1 : -1, baseA = ti * 2.2 + 0.4;
    for (let k = 0; k <= 9; k++) { const t = k / 9, a = baseA + t * 5.2, rad = (0.18 + 0.16 * t) * Z; pts.push([start[0] + Math.cos(a) * rad + dir * 0.2 * Z * t, start[1] - 0.04 * Z + Math.sin(t * Math.PI) * 0.26 * Z + 0.1 * Math.cos(a * 2) * Z * t, start[2] + Math.sin(a) * rad * 0.65]); }
    addTube(s, pts, 0.02 * Z + 0.006, 0.009 * Z + 0.003, mix3(LC, [150, 180, 92], 0.3), { seg: 5, colorFn: (t) => mix3(LC, [204, 224, 128], 0.2 + 0.4 * t) });
    top = Math.max(top, start[1] + 0.28 * Z);
  }
  return top;
}

function addBell(s, center, scale, c) {
  const { bloom: BC, accent: AC, glowCol: GC } = c;
  const prof = [{ r: 0.035, y: 0.16 }, { r: 0.09, y: 0.12 }, { r: 0.15, y: 0.03 }, { r: 0.21, y: -0.1 }, { r: 0.25, y: -0.21 }, { r: 0.2, y: -0.245 }, { r: 0.12, y: -0.21 }];
  addLathe(s, { cx: center[0], cz: center[2], cy: center[1], scale, profile: prof, seg: 9, color: (k, j, ang, nb) => mix3(mix3(BC, AC, 0.08 + 0.42 * (k / (nb - 1))), [44, 32, 64], k >= 5 ? 0.35 : 0.04), em: 0.26 });
  addSphere(s, add(center, [0, -0.25 * scale, 0]), 0.038 * scale, mix3(AC, [255, 224, 150], 0.35), { seg: 6, rings: 3, em: 0.3 });
  addTube(s, [add(center, [-0.07 * scale, 0.19 * scale, 0]), add(center, [0, 0.29 * scale, 0]), add(center, [0.07 * scale, 0.19 * scale, 0])], 0.022 * scale, 0.022 * scale, [62, 92, 66], { seg: 4 });
  s.glows.push({ p: add(center, [0, -0.08 * scale, 0]), r: scale * 0.72, c: GC, a: 0.22 });
}

function buildBell(s, c) {
  const { size: Z, leaf: LC, bloom: BC, accent: AC, h, hasBloom, budding, droop } = c;
  const r = mulberry(499 + (c.p.id || 1) * 59); const baseY = 1.13; let top = 1.3;
  const nStems = h > 0.62 ? 3 : 2;
  for (let st = 0; st < nStems; st++) {
    const a = st * 2.34 + 0.45 + r() * 0.3, dx = Math.cos(a), dz = Math.sin(a), lean = (0.3 + 0.25 * r()) * Z, height = (1.36 + 0.44 * r()) * Z * (st === 0 ? 1.08 : 0.86);
    const pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([dx * lean * Math.sin(t * Math.PI * 0.6) + dx * 0.03, baseY + height * t, dz * lean * Math.sin(t * Math.PI * 0.6) + dz * 0.03]); }
    addTube(s, pts, 0.036 * Z + 0.008, 0.02 * Z + 0.006, mix3(LC, [74, 94, 84], 0.25), { seg: 6, colorFn: (t) => mix3(LC, [112, 134, 118], 0.1 + 0.22 * t) });
    const leafT = st === 0 ? [0.2, 0.38, 0.56, 0.72] : [0.26, 0.48, 0.64];
    leafT.forEach((t, k) => {
      const pos = samplePath(pts, t), la = a + (k % 2 ? 1.55 : -1.4) + st * 0.8;
      addBlade(s, pos, norm([Math.cos(la) * 0.94, 0.22, Math.sin(la) * 0.94]), (0.38 + 0.12 * r()) * Z * (1 - 0.2 * t), 0.22 * Z, mix3(LC, [86, 108, 94], 0.1), { tipColor: mix3(LC, [154, 172, 152], 0.24), bow: [0, 1, 0], bowAmt: 0.26, droop: [0, -1, 0], droopAmt: 0.14 + droop * 0.45, shape: 'leaf', fold: 0.2, steps: 3 });
    });
    const nodeT = st === 0 ? [0.64, 0.8, 0.95] : [0.74, 0.94];
    nodeT.forEach((t, k) => {
      const node = samplePath(pts, t), na = a + k * 2.05 + st * 1.2 + 0.5, out = [Math.cos(na), 0, Math.sin(na)];
      const reach = (0.23 + 0.11 * r()) * Z, end = [node[0] + out[0] * reach, node[1] + 0.06 * Z, node[2] + out[2] * reach];
      const mid = [node[0] + out[0] * reach * 0.55, node[1] + 0.14 * Z, node[2] + out[2] * reach * 0.55];
      addTube(s, [node, mid, end], 0.02 * Z + 0.006, 0.012 * Z + 0.004, mix3(LC, [102, 126, 106], 0.3), { seg: 5 });
      const scale = Z * (0.85 + 0.15 * r()) * (st === 0 ? 1 : 0.88), center = [end[0], end[1], end[2]];
      if (hasBloom) addBell(s, center, scale, c);
      else if (budding) addSphere(s, add(center, [0, -0.03 * scale, 0]), 0.07 * scale, mix3(LC, BC, 0.42), { sx: 0.85, sy: 1.25, sz: 0.85, seg: 6, rings: 3, em: 0.02 });
      top = Math.max(top, end[1] + 0.05);
    });
  }
  // a few dark berries near the crown
  if (c.hasBloom) for (let b = 0; b < 3; b++) {
    const a = b * 2.1 + 0.6, p = [Math.cos(a) * 0.17 * Z, baseY + 1.26 * Z + (b - 1) * 0.09 * Z, Math.sin(a) * 0.17 * Z];
    addSphere(s, p, 0.05 * Z + 0.01, mix3([52, 34, 76], AC, 0.15), { seg: 7, rings: 3, em: 0.2 }); s.glows.push({ p, r: 0.25 * Z, c: AC, a: 0.17 });
  }
  return top;
}

// ---------- scene assembly + hotspots ----------
// Build the procedural scene for one bay. `opts.room` skips the care tray,
// tools, pests and hotspots so the same high-detail pot and plant meshes can
// be reused in the 3D room. An empty room bay returns just the pot and soil.
export function buildScene(state, cfg, bi, opts = {}) {
  const s = new Scene();
  const bed = state.beds[bi]; const p = bed && bed.plant;
  if (!p) {
    if (opts.room) {
      const dummySp = cfg.species[cfg.start.species];
      const dummy = { id: 40 + bi, species: dummySp ? cfg.start.species : '', traits: {}, moisture: opts.emptyMoisture == null ? 46 : opts.emptyMoisture, humidity: 58, warmth: 54, vigour: 100, severity: 0, growth: 0, dead: false, pests: [], implants: [], lure: false, wardDays: 0, cultivar: null, extraTags: null, cause: null, episodeActive: false, bloomed: false };
      addPot(s, plantCtx(state, cfg, bi, dummy, dummySp, s));
      s.topY = 1.55; s.centerY = 1.3;
    }
    return s;
  }
  const sp = cfg.species[p.species];
  const c = plantCtx(state, cfg, bi, p, sp, s);
  // In the wide room shot the pot is deliberately smaller relative to its plant
  // than in the close-up, so foliage reads clearly from across the glasshouse.
  if (opts.room) c.size *= 1.22;
  addPot(s, c);
  if (p.dead) {
    s.topY = addDeadHusk(s, c);
    s.centerY = 1.05 + (s.topY - 1.05) * 0.46 + 0.1;
    return s;
  }
  const builders = { orchid: (a, b) => buildOrchid(a, b, false), fractured: (a, b) => buildOrchid(a, b, true), fern: buildFern, lantern: buildLantern, mushroom: buildMushroom, vine: buildVine, lily: buildLily, trap: buildTrap, poppy: buildPoppy, pods: buildPods, bell: buildBell };
  const build = builders[sp.bloomStyle] || builders.orchid;
  s.topY = build(s, c);
  if (!opts.room && !opts.noProps) { addProps(s, c); addPests(s, c); }
  else if (opts.noProps) addPests(s, c); // the Three tool-desk close-up draws its own tools and hotspots
  // Keep the plant clear of the camera even for wide, low species.
  s.topY = Math.max(s.topY, 1.75);
  s.centerY = 1.05 + (s.topY - 1.05) * 0.46 + 0.1;
  return s;
}

export function sceneSignature(state, cfg, bi) {
  const bed = state.beds[bi], p = bed && bed.plant; if (!p) return 'none';
  const items = Object.entries(state.inventory.items || {}).filter(([, n]) => n > 0).map(([id, n]) => `${id}:${n}`).join(',');
  let glow = 0; for (const j of [bi - 1, bi + 1]) { const q = R.livingPlant(state.beds[j]); if (q && cfg.species[q.species].tags.includes('glow')) glow = 1; }
  return [p.species, p.id, p.growth.toFixed(2), Math.round(p.vigour), Math.round(p.severity), p.dead ? 1 : 0, Math.round(p.moisture), p.cultivar && p.cultivar.name, p.lure ? 1 : 0, p.wardDays || 0,
    (p.pests || []).map((x) => x.pestId + ':' + x.count).join('+'), (p.implants || []).join('+'), R.actionsLeft(state, cfg), R.isBloom(cfg, p) ? 1 : 0, unlocked(state, cfg, 'propagation') ? 1 : 0, items, glow, p.species,
    (state.room && state.room.desks && state.room.desks[bi] ? state.room.desks[bi].map((x) => x ? 1 : 0).join('') : '')].join('|');
}

// ---------- particles for actions ----------
function makeFx(type, anchor, color, now) {
  const r = mulberry(Math.floor(now) + 13), parts = [];
  const n = type === 'mist' ? 30 : type === 'water' ? 20 : 14;
  for (let i = 0; i < n; i++) parts.push({ a: r() * TAU, rad: 0.2 + r() * 0.6, off: r(), sp: 0.6 + r() * 0.6, sz: 0.5 + r() * 0.8, dx: (r() - 0.5), dz: (r() - 0.5) });
  return { type, anchor: anchor || [0, 1.4, 0.2], color: color || [150, 220, 225], start: now, dur: type === 'mist' ? 1150 : 900, parts };
}
function waterAnchor() { return [0, 1.0, 0.18]; }

// ---------- renderer ----------
export class CloseupRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.config = config;
    this.yaw = 0; this.targetYaw = 0; this.pitch = 0.12; this.targetPitch = 0.12;
    this.openAt = performance.now(); this.closingAt = null; this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scene = null; this.sceneFor = null; this.lastSig = ''; this.projectedHotspots = []; this.hoverId = null; this.fx = null; this.bedIndex = -1;
    this.light = norm([-0.36, 0.82, 0.46]);
    this.fps = { lastDraw: 0 };
  }
  get hotspots() { return this.scene ? this.scene.hotspots : []; }
  ensure(state, bedIndex) {
    const sig = sceneSignature(state, this.config, bedIndex);
    if (sig !== this.lastSig || !this.scene) { this.scene = buildScene(state, this.config, bedIndex); this.lastSig = sig; this.sceneFor = bedIndex; }
    return this.scene;
  }
  resetView() { this.targetYaw = 0; this.targetPitch = 0.12; }
  startClosing() { if (!this.closingAt) this.closingAt = performance.now(); }
  triggerFx(type, anchor, color) { this.fx = makeFx(type, anchor, color, performance.now()); }
  pick(clientX, clientY) {
    const canvas = this.canvas, rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (this.cssW ? (this.cssW / rect.width) : 1), y = (clientY - rect.top) * (this.cssH ? (this.cssH / rect.height) : 1);
    // nearest interactive hotspot, with a small bias towards the more specific
    // ones (a pest or a bottle wins a tie over the whole-pot water zone).
    let best = null;
    for (const hs of this.projectedHotspots) {
      const dx = x - hs.x, dy = y - hs.y, raw = Math.hypot(dx, dy) / Math.max(12, hs.px);
      if (raw > 1.12) continue;
      const score = raw - (hs.priority || 0) * 0.004;
      if (!best || score < best.score) best = { ...hs, d: raw, score };
    }
    return best;
  }
  // project a model-space point with the current yaw, pitch and camera distance
  _cam(dist, w, h, cy0, focal) {
    return (p, scene) => {
      const cy = scene ? scene.centerY : 2.1;
      const x = p[0], y = p[1] - cy, z = p[2];
      const cyaw = Math.cos(this.yaw), syaw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const x1 = x * cyaw + z * syaw, z1 = -x * syaw + z * cyaw;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      const zc = dist - z2;
      return [w / 2 + x1 * focal / zc, cy0 - y2 * focal / zc, zc];
    };
  }
  _rotNormal(n) {
    const cyaw = Math.cos(this.yaw), syaw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const x1 = n[0] * cyaw + n[2] * syaw, z1 = -n[0] * syaw + n[2] * cyaw;
    return [x1, n[1] * cp - z1 * sp, n[1] * sp + z1 * cp];
  }

  draw(state, bedIndex, now, closing) {
    const canvas = this.canvas, g = this.ctx;
    if (!canvas || !canvas.isConnected) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width)), h = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    this.cssW = w; this.cssH = h; this.bedIndex = bedIndex;
    if (closing) { if (!this.closingAt) this.closingAt = now; } else this.closingAt = null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    // gentle rotation easing
    this.yaw += (this.targetYaw - this.yaw) * 0.18;
    this.pitch += (this.targetPitch - this.pitch) * 0.16;

    const scene = this.ensure(state, bedIndex);
    if (!scene.faces.length) return;

    // camera zoom in/out
    const t = this.reduced ? 650 : now - this.openAt;
    const openT = easeOut(clamp01(t / 650));
    // The pot's saucer and the care tray sit in front of the origin and project
    // lower than the ground point, so leave a little extra room at the bottom.
    const finalDist = (5.6 + clamp01((scene.topY - 1.3) * 0.45) * 1.65) * 1.13;
    let dist = lerp(10.8, finalDist, openT);
    if (closing) {
      const ct = clamp01((now - this.closingAt) / (this.reduced ? 40 : 390));
      dist = lerp(finalDist, 10.8, smooth(ct));
    }
    const focal = Math.min(w * 0.9, h * 1.28);
    const cy0 = h * 0.545;
    const project = this._cam(dist, w, h, cy0, focal);

    // backdrop inside the canvas: a dim glasshouse alcove
    const bg = g.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#3a2d20'); bg.addColorStop(0.48, '#221910'); bg.addColorStop(1, '#0d0a08');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // soft pane-light and iron ribs behind the model
    g.save(); g.globalAlpha = 0.2; g.strokeStyle = '#c9a45c'; g.lineWidth = 2;
    const archR = Math.min(w * 0.46, h * 0.62);
    for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(w * 0.5, h * 0.9, archR * (0.62 + k * 0.17), Math.PI * 1.08, Math.PI * 1.92); g.stroke(); }
    g.globalAlpha = 0.1; g.lineWidth = 1.2;
    for (const k of [-2, -1, 1, 2]) { g.beginPath(); g.moveTo(w * 0.5 + k * w * 0.12, h * 0.16); g.lineTo(w * 0.5 + k * w * 0.06, h * 0.92); g.stroke(); }
    g.restore();
    // warm pool of light behind the pot
    const halo = g.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.45, Math.min(w, h) * 0.52);
    halo.addColorStop(0, 'rgba(201,164,92,0.16)'); halo.addColorStop(0.55, 'rgba(201,164,92,0.04)'); halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo; g.fillRect(0, 0, w, h);

    // floor shadow beneath the pot
    const ground = project([0, 0.012, 0], scene), edge = project([1.42, 0.012, 0], scene);
    const shadowRx = Math.max(24, Math.abs(edge[0] - ground[0])), shadowRy = shadowRx * (0.22 + this.pitch * 0.6);
    const sg = g.createRadialGradient(ground[0], ground[1], shadowRx * 0.08, ground[0], ground[1], shadowRx);
    sg.addColorStop(0, 'rgba(0,0,0,0.68)'); sg.addColorStop(0.62, 'rgba(0,0,0,0.34)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(ground[0], ground[1]); g.scale(1, shadowRy / shadowRx); g.fillStyle = sg; g.beginPath(); g.arc(0, 0, shadowRx, 0, TAU); g.fill(); g.restore();
    g.save(); g.strokeStyle = 'rgba(201,164,92,0.26)'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(ground[0], ground[1], shadowRx * 1.25, shadowRy * 1.25, 0, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(201,164,92,0.12)'; g.beginPath(); g.ellipse(ground[0], ground[1], shadowRx * 1.52, shadowRy * 1.52, 0, 0, TAU); g.stroke(); g.restore();

    // project and sort all faces far to near
    const L = this.light, list = [];
    for (const f of scene.faces) {
      const a = project(f.p[0], scene), b = project(f.p[1], scene), c = project(f.p[2], scene);
      if (a[2] < 0.2 || b[2] < 0.2 || c[2] < 0.2) continue;
      const depth = (a[2] + b[2] + c[2]) / 3 + f.bias;
      list.push({ a, b, c, f, depth });
    }
    list.sort((p, q) => q.depth - p.depth);
    for (const item of list) {
      const f = item.f, n = this._rotNormal(f.n);
      const dl = Math.abs(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      const shade = 0.47 + 0.6 * dl + 0.1 * Math.max(0, n[1]) + f.em * 0.32;
      const R = Math.min(255, f.c[0] * shade + f.em * f.c[0] * 0.3 + 6), G = Math.min(255, f.c[1] * shade + f.em * f.c[1] * 0.3 + 5), B = Math.min(255, f.c[2] * shade + f.em * f.c[2] * 0.3 + 4);
      if (f.a < 0.999) g.globalAlpha = f.a;
      g.fillStyle = `rgb(${R | 0},${G | 0},${B | 0})`;
      g.beginPath(); g.moveTo(item.a[0], item.a[1]); g.lineTo(item.b[0], item.b[1]); g.lineTo(item.c[0], item.c[1]); g.closePath(); g.fill();
      if (f.a < 0.999) g.globalAlpha = 1;
    }

    // additive glows (lanterns, ember tips, glowing pip seeds, pests)
    for (const gl of scene.glows) {
      const pj = project(gl.p, scene); if (pj[2] < 0.3) continue;
      const rad = Math.max(6, gl.r * focal / pj[2]);
      const gr = g.createRadialGradient(pj[0], pj[1], 0, pj[0], pj[1], rad);
      gr.addColorStop(0, `rgba(${gl.c[0] | 0},${gl.c[1] | 0},${gl.c[2] | 0},${gl.a})`); gr.addColorStop(0.5, `rgba(${gl.c[0] | 0},${gl.c[1] | 0},${gl.c[2] | 0},${gl.a * 0.32})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.beginPath(); g.arc(pj[0], pj[1], rad, 0, TAU); g.fill(); g.restore();
    }

    // action particles
    if (this.fx) {
      const age = (now - this.fx.start) / this.fx.dur;
      if (age >= 1) this.fx = null;
      else {
        const fx = this.fx, base = fx.anchor;
        g.save();
        for (const pt of fx.parts) {
          const tt = clamp01((age + pt.off * 0.35) / 0.92);
          if (tt <= 0 || tt >= 1) continue;
          let pos;
          if (fx.type === 'water') pos = [base[0] + (pt.dx * 0.62), base[1] + 2.35 * (1 - tt) + 0.25, base[2] + (pt.dz * 0.45)];
          else if (fx.type === 'mist') pos = [base[0] + Math.cos(pt.a) * (0.2 + tt * 0.85) * pt.sp, base[1] + 0.25 + tt * 0.6 + pt.dz * 0.4 + Math.sin(pt.a * 2) * 0.1, base[2] + Math.sin(pt.a) * (0.2 + tt * 0.8) * pt.sp];
          else if (fx.type === 'burst') pos = [base[0] + pt.dx * tt * 1.0, base[1] + Math.sin(tt * Math.PI) * 0.55 + tt * 0.12, base[2] + pt.dz * tt * 0.35 + 0.15];
          else pos = [base[0] + pt.dx * tt * 0.8, base[1] + tt * 0.45 * pt.sp, base[2] + pt.dz * tt * 0.5 + 0.1];
          const pj = project(pos, scene); if (pj[2] < 0.3) continue;
          const alpha = (1 - tt) * (fx.type === 'mist' ? 0.42 : 0.86);
          const r = Math.max(1.2, (fx.type === 'mist' ? 0.11 : 0.032) * pt.sz * focal / pj[2]);
          g.fillStyle = `rgba(${fx.color[0]},${fx.color[1]},${fx.color[2]},${alpha})`;
          if (fx.type === 'water' || fx.type === 'burst') { g.beginPath(); g.ellipse(pj[0], pj[1], r * 0.75, r * 1.5, 0.2, 0, TAU); g.fill(); }
          else { g.beginPath(); g.arc(pj[0], pj[1], r, 0, TAU); g.fill(); }
        }
        g.restore();
      }
    }

    // hotspot projection + hover ring
    const projected = [];
    for (const hs of scene.hotspots) {
      const pj = project(hs.anchor, scene);
      if (pj[2] < 0.3) continue;
      const px = Math.max(14, hs.r * focal / pj[2]);
      projected.push({ id: hs.id, kind: hs.kind, itemId: hs.itemId, pestId: hs.pestId, label: hs.label, where: hs.where, enabled: hs.enabled, reason: hs.reason || '', priority: hs.priority, x: pj[0], y: pj[1], px });
    }
    this.projectedHotspots = projected.sort((a, b) => b.priority - a.priority);
    const hover = projected.find((p) => p.id === this.hoverId);
    if (hover) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 210);
      g.save(); g.lineWidth = hover.enabled ? 2.2 : 1.6;
      g.strokeStyle = hover.enabled ? `rgba(236,203,136,${0.62 + 0.3 * pulse})` : 'rgba(190,150,140,0.55)';
      g.fillStyle = hover.enabled ? `rgba(236,203,136,${0.08 + 0.06 * pulse})` : 'rgba(150,110,110,0.06)';
      g.setLineDash([5, 5]); g.beginPath(); g.arc(hover.x, hover.y, Math.max(18, hover.px * (0.92 + 0.08 * pulse)), 0, TAU); g.fill(); g.stroke(); g.restore();
    }
  }
}
