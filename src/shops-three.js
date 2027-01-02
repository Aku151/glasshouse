// Three.js Arcade shops: one small lit diorama per keeper, with clickable goods.
// No game rules live here: hotspots come from shop-logic.js and every click is
// handed back to ui.js, which calls the same rules function as the ledger button.
// Public surface: constructor(canvas, config), draw(state, keeperId, t),
// pick(clientX, clientY), hot (hotspots with their meshes), hoverId, selectedId.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildScene } from './closeup3d.js';
import { environmentTexture, faceSceneToGroup, glowTexture } from './three-fx.js';
import { computeHotspots, shopSignature, slotLayout } from './shop-logic.js';

const VW = 1120, VH = 640;
const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
function rnd(i) { const x = Math.sin(i * 127.1 + 311.7 + 17.3) * 43758.5453; return x - Math.floor(x); }
function shade(hex, f) { const c = new THREE.Color(hex); c.multiplyScalar(f); return c; }

// One palette per keeper. Everything lit and coloured in the shop reads from here.
const LOOKS = {
  stall: { bg: 0x140f0d, fog: 0x1d1411, fogD: 0.02, wall: 0x4a2f24, wall2: 0x38231b, floor: 0x2b1f18, counter: 0x7c5433, counterDark: 0x4e3320, trim: 0xc59a54, accent: 0x9c3b34, wood: 0x6b4529, signBg: '#2c4a3a', signText: '#f5e0b3', hemiSky: 0xffd9b0, hemiGround: 0x2a1a12, hemiI: 0.66, keyCol: 0xffd7a2, keyI: 2.9, rimCol: 0xff9d6b, rimI: 1.3, exposure: 1.05, bloomS: 0.34, bloomT: 0.9, fire: 0 },
  apothecary: { bg: 0x0a0f0d, fog: 0x0f1a15, fogD: 0.024, wall: 0x243a2f, wall2: 0x1a2b22, floor: 0x1c211c, counter: 0x5d3f27, counterDark: 0x3a2718, trim: 0xc9a45c, accent: 0x6fc296, wood: 0x4d3420, signBg: '#153228', signText: '#f1e2b8', hemiSky: 0xd9f2df, hemiGround: 0x111a14, hemiI: 0.6, keyCol: 0xd8f0dc, keyI: 2.4, rimCol: 0x7fe0b0, rimI: 1.6, exposure: 1.04, bloomS: 0.44, bloomT: 0.82, fire: 0 },
  seedsman: { bg: 0x140e08, fog: 0x201810, fogD: 0.018, wall: 0x4a3926, wall2: 0x3a2c1d, floor: 0x2c2117, counter: 0x7d5c37, counterDark: 0x4d3620, trim: 0xd0a860, accent: 0xd9b36a, wood: 0x6a4a2b, signBg: '#3a2a14', signText: '#f6e4b6', hemiSky: 0xffe4bd, hemiGround: 0x241a10, hemiI: 0.66, keyCol: 0xffe0ae, keyI: 2.75, rimCol: 0xffb56b, rimI: 1.15, exposure: 1.06, bloomS: 0.3, bloomT: 0.92, fire: 0 },
  blacksmith: { bg: 0x0c0908, fog: 0x1a110d, fogD: 0.026, wall: 0x33261f, wall2: 0x261c17, floor: 0x1e1916, counter: 0x4a3323, counterDark: 0x2f2016, trim: 0xa98448, accent: 0xff8a3c, wood: 0x45301f, signBg: '#2a1c14', signText: '#ffd9a0', hemiSky: 0xffcf9e, hemiGround: 0x140c08, hemiI: 0.5, keyCol: 0xffc58a, keyI: 2.25, rimCol: 0xff7a2a, rimI: 2.2, exposure: 1.02, bloomS: 0.44, bloomT: 0.86, fire: 1 },
  graftworks: { bg: 0x071012, fog: 0x0d1c1e, fogD: 0.026, wall: 0x1d3335, wall2: 0x152628, floor: 0x171c1d, counter: 0x3f3c31, counterDark: 0x25241e, trim: 0xd9b46a, accent: 0x6fd6c2, wood: 0x3d3a30, signBg: '#123034', signText: '#d9fff4', hemiSky: 0xc8f2ea, hemiGround: 0x0c1416, hemiI: 0.58, keyCol: 0xc8f0e8, keyI: 2.3, rimCol: 0x5ce0cc, rimI: 1.9, exposure: 1.04, bloomS: 0.52, bloomT: 0.8, fire: 0 },
  patron: { bg: 0x100708, fog: 0x220e11, fogD: 0.02, wall: 0x4a1f26, wall2: 0x36151b, floor: 0x2a1518, counter: 0x5e3b25, counterDark: 0x3a2415, trim: 0xe6c57a, accent: 0xd9b46a, wood: 0x5c3a24, signBg: '#3c161c', signText: '#ffe6b0', hemiSky: 0xffe0c4, hemiGround: 0x1e0d10, hemiI: 0.62, keyCol: 0xffe2c0, keyI: 2.6, rimCol: 0xffb077, rimI: 1.35, exposure: 1.05, bloomS: 0.38, bloomT: 0.88, fire: 0 },
  fence: { bg: 0x06080c, fog: 0x0e131c, fogD: 0.036, wall: 0x252a35, wall2: 0x1a1e27, floor: 0x13161c, counter: 0x3a2b20, counterDark: 0x231913, trim: 0x9c8348, accent: 0xe0a34a, wood: 0x33261c, signBg: '#151a24', signText: '#e9d6a2', hemiSky: 0x9fb2d8, hemiGround: 0x0b0d12, hemiI: 0.44, keyCol: 0xa9b9da, keyI: 1.8, rimCol: 0xffa64a, rimI: 2.0, exposure: 0.98, bloomS: 0.52, bloomT: 0.82, fire: 0 },
};

// ---------- small constructors ----------
const std = (color, o = {}) => new THREE.MeshStandardMaterial({
  color, map: o.map || null, roughness: o.roughness == null ? 0.66 : o.roughness, metalness: o.metalness == null ? 0.05 : o.metalness,
  envMapIntensity: o.env == null ? 0.55 : o.env, emissive: o.emissive == null ? 0x000000 : o.emissive, emissiveIntensity: o.ei == null ? 0 : o.ei,
  transparent: !!o.transparent, opacity: o.opacity == null ? 1 : o.opacity, side: o.side == null ? THREE.FrontSide : o.side,
});
const brassMat = (c = 0xc39a52) => std(c, { metalness: 0.9, roughness: 0.3, env: 1.15 });
const ironMat = (c = 0x3b3e44) => std(c, { metalness: 0.85, roughness: 0.46, env: 0.8 });
const steelMat = () => std(0xc9cdd3, { metalness: 0.95, roughness: 0.22, env: 1.2 });
const glassMat = (c = 0x9fd6c8, opacity = 0.34) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.06, metalness: 0, transparent: true, opacity, envMapIntensity: 1.5, clearcoat: 0.85, depthWrite: false });
const glowMat = (c, ei = 1.5) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: ei, roughness: 0.4, metalness: 0, toneMapped: true });

function put(g, geo, mat, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false; g.add(m); return m;
}
const box = (g, w, h, d, mat, x, y, z, o = {}) => put(g, new THREE.BoxGeometry(w, h, d), mat, x, y, z, o);
const cyl = (g, r1, r2, h, mat, x, y, z, o = {}) => put(g, new THREE.CylinderGeometry(r1, r2, h, o.seg || 18), mat, x, y, z, o);
const ball = (g, r, mat, x, y, z, o = {}) => { const m = put(g, new THREE.SphereGeometry(r, o.seg || 18, Math.max(8, Math.round((o.seg || 18) * 0.7))), mat, x, y, z, o); if (o.sx || o.sy || o.sz) m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1); return m; };
const torus = (g, r, t, mat, x, y, z, o = {}) => put(g, new THREE.TorusGeometry(r, t, o.rs || 10, o.ts || 28, o.arc || TAU), mat, x, y, z, o);
function sprite(g, color, x, y, z, size, opacity = 0.6) {
  const mat = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const s = new THREE.Sprite(mat); s.position.set(x, y, z); s.scale.setScalar(size); s.renderOrder = 6; g.add(s); return s;
}
function tube(g, pts, r, mat, seg = 20, radial = 7) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, radial, false), mat); m.castShadow = true; g.add(m); return m;
}

// ---------- procedural canvas textures ----------
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
}
function signTexture(title, sub, look) {
  return canvasTex(1024, 216, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, look.signBg); grd.addColorStop(1, '#0c0a08');
    g.fillStyle = look.signBg; g.fillRect(0, 0, W, H); g.fillStyle = grd; g.globalAlpha = 0.5; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    for (let i = 0; i < 36; i++) { g.strokeStyle = `rgba(255,240,210,${0.018 + rnd(i) * 0.022})`; g.lineWidth = 1 + rnd(i + 5) * 1.4; g.beginPath(); const y = rnd(i + 3) * H; g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + (rnd(i) - 0.5) * 14, W * 0.65, y + (rnd(i + 2) - 0.5) * 14, W, y); g.stroke(); }
    g.strokeStyle = '#d8b46a'; g.lineWidth = 8; g.strokeRect(12, 12, W - 24, H - 24); g.lineWidth = 2; g.strokeRect(26, 26, W - 52, H - 52);
    for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) { g.fillStyle = '#d8b46a'; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y); g.lineTo(x, y + 12); g.lineTo(x - 12, y); g.closePath(); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = look.signText; g.font = '600 76px Georgia, "Times New Roman", serif'; g.fillText(title.toUpperCase(), W / 2, 88);
    g.fillStyle = '#d8b46a'; g.font = '600 29px "Segoe UI", Arial, sans-serif'; g.fillText(sub.toUpperCase(), W / 2, 158);
    g.fillStyle = 'rgba(216,180,106,0.6)'; g.fillRect(W / 2 - 150, 52, 60, 2); g.fillRect(W / 2 + 90, 52, 60, 2);
  });
}
function tagTexture(hs) {
  return canvasTex(384, 136, (g, W, H) => {
    const on = hs.enabled !== false;
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, on ? '#f5ebd0' : '#d2c9b7'); grd.addColorStop(1, on ? '#dcc9a2' : '#b4ab99');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = on ? '#7c5a2a' : '#77705f'; g.lineWidth = 9; g.strokeRect(4, 4, W - 8, H - 8);
    g.strokeStyle = 'rgba(120,88,42,0.45)'; g.lineWidth = 2; g.strokeRect(15, 15, W - 30, H - 30);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = on ? '#281a0c' : '#4c463c';
    g.font = '600 30px Georgia, "Times New Roman", serif';
    const words = String(hs.label || '').toUpperCase().split(/\s+/).filter(Boolean); const lines = [''];
    for (const w of words) { const next = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (lines.length < 2 && g.measureText(next).width > W - 46) lines.push(w); else lines[lines.length - 1] = next; }
    if (lines.length === 1) g.fillText(lines[0], W / 2, 48); else { g.fillText(lines[0], W / 2, 36); g.fillText(lines[1], W / 2, 68); }
    const sub = hs.price != null ? `${hs.price} ${hs.kind === 'favour' ? 'Favour' : 'sovereigns'}${hs.suffixText ? ' · ' + hs.suffixText : ''}` : (hs.priceText || '');
    g.font = '700 24px "Segoe UI", Arial, sans-serif'; g.fillStyle = on ? '#8a4b12' : '#6a6255';
    g.fillText(sub, W / 2, 106);
    if (!on) { g.fillStyle = 'rgba(40,30,20,0.14)'; g.fillRect(0, 0, W, H); }
  });
}
function stripedTexture(c1, c2, n = 14) {
  return canvasTex(1024, 256, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    const sw = W / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? c1 : c2; g.fillRect(i * sw, 0, sw + 1, H - 26);
      // a scalloped valance along the lower edge
      g.beginPath(); g.moveTo(i * sw, H - 28); g.quadraticCurveTo(i * sw + sw / 2, H + 6, (i + 1) * sw, H - 28); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.12)'; if (i % 2) g.fillRect(i * sw, 0, sw * 0.16, H - 26);
      g.fillStyle = 'rgba(255,255,255,0.07)'; if (!(i % 2)) g.fillRect(i * sw, 0, sw * 0.1, H - 26);
    }
  });
}
function brickTexture(bases, mortar, seed = 3) {
  return canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = mortar; g.fillRect(0, 0, W, H);
    const rows = 8, cols = 4, bh = H / rows, bw = W / cols;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh, b = bases[Math.floor(rnd(r * 17 + c * 5 + seed) * bases.length)];
      g.fillStyle = b; g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x + 3, y + 3, bw - 6, 3);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 3, y + bh - 7, bw - 6, 4);
      if (rnd(r * 31 + c * 7) > 0.6) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.beginPath(); g.arc(x + bw * rnd(r + c * 3), y + bh * rnd(r * 2 + c), 9 + rnd(r + c) * 14, 0, TAU); g.fill(); }
    }
  });
}
function wallpaperTexture(base, motif) {
  return canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 64) { g.fillStyle = 'rgba(255,220,180,0.055)'; g.fillRect(x, 0, 26, H); g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + 26, 0, 3, H); }
    g.strokeStyle = motif; g.lineWidth = 3;
    for (let y = 32; y < H; y += 96) for (let x = 45; x < W; x += 128) {
      g.beginPath(); g.moveTo(x, y - 22); g.quadraticCurveTo(x + 18, y - 6, x, y + 12); g.quadraticCurveTo(x - 18, y - 6, x, y - 22); g.stroke();
      g.beginPath(); g.arc(x, y - 6, 4, 0, TAU); g.stroke();
    }
  });
}
function bokehTexture() {
  return canvasTex(1024, 512, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#1b1430'); grd.addColorStop(0.55, '#4a2433'); grd.addColorStop(1, '#8a4a2a');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // rooftops and a distant church spire
    g.fillStyle = '#120c12';
    g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 32) g.lineTo(x, H * 0.68 - Math.sin(x * 0.011) * 26 - (x > 760 && x < 860 ? 60 : 0)); g.lineTo(W, H); g.fill();
    g.beginPath(); g.moveTo(800, H * 0.56); g.lineTo(822, H * 0.3); g.lineTo(844, H * 0.56); g.fill();
    // lantern lights and bokeh
    const cols = ['255,196,120', '255,160,96', '255,226,170', '255,120,110', '150,220,200'];
    for (let i = 0; i < 60; i++) { const x = rnd(i) * W, y = H * 0.3 + rnd(i + 50) * H * 0.55, r = 8 + rnd(i + 9) * 34, col = cols[Math.floor(rnd(i + 3) * cols.length)]; const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(${col},${0.5 + rnd(i + 7) * 0.35})`); rg.addColorStop(0.6, `rgba(${col},0.18)`); rg.addColorStop(1, `rgba(${col},0)`); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
    // soft out-of-focus street lanterns along the square below the rooftops
    for (let i = 0; i < 22; i++) { const x = 40 + rnd(i + 200) * (W - 80), y = H * 0.75 + rnd(i + 240) * 64, r = 5 + rnd(i + 300) * 6; const lg = g.createRadialGradient(x, y, 0, x, y, r * 2.6); lg.addColorStop(0, 'rgba(255,226,170,0.95)'); lg.addColorStop(0.35, 'rgba(255,190,110,0.55)'); lg.addColorStop(1, 'rgba(255,170,90,0)'); g.fillStyle = lg; g.beginPath(); g.arc(x, y, r * 2.6, 0, TAU); g.fill(); }
  });
}

// ---------- procedural models: base sits at local y = 0 ----------
const PALETTE_KINDS = { tonic: [0x9a5a22, 0x3e7a52], bottle: [0x3d7a58, 0x2f6a5a], spirit: [0x6fa8c8], salts: [0x3e6fae], serum: [0x66d08a], feed: [0xcaa66a], implant: [0xd9b46a, 0x6fd6c2] };
const PART_COLOURS = { chitin: 0x8a5a36, iridescent_wings: 0x5fb3da, venom_sacs: 0x8fcf5a, pheromone_glands: 0xe4c15a, silk: 0xe8e2d6, phosphorescent_dust: 0xa6f0d8, chitin_scrap: 0x6a4a30 };
const PART_GLOW = { venom_sacs: true, phosphorescent_dust: true, iridescent_wings: true, pheromone_glands: true };

function modelBottle(hs, cfg) {
  const g = new THREE.Group();
  const kind = hs.model, seed = hs.itemId || hs.label || '';
  let h = 0; for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 997;
  const cA = PALETTE_KINDS[kind] ? PALETTE_KINDS[kind][h % PALETTE_KINDS[kind].length] : 0x4a8a6a;
  if (kind === 'salts') {
    cyl(g, 0.13, 0.13, 0.3, std(0x2f5c9a, { metalness: 0.55, roughness: 0.35, env: 1.0 }), 0, 0.15, 0);
    torus(g, 0.132, 0.02, brassMat(), 0, 0.3, 0, { rx: Math.PI / 2 });
    cyl(g, 0.1, 0.1, 0.05, brassMat(), 0, 0.335, 0);
    cyl(g, 0.135, 0.135, 0.12, std(0xe9dfc4, { roughness: 0.85 }), 0, 0.16, 0);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; ball(g, 0.012, std(0x2a1c10), Math.cos(a) * 0.05, 0.375, Math.sin(a) * 0.05, { cast: false }); }
    return g;
  }
  if (kind === 'feed') {
    box(g, 0.34, 0.4, 0.22, std(0xc9a66c, { roughness: 0.92, env: 0.2 }), 0, 0.2, 0);
    box(g, 0.35, 0.05, 0.23, std(0x6f4a2a, { roughness: 0.9 }), 0, 0.4, 0);
    box(g, 0.2, 0.16, 0.012, std(0x3e7a52, { roughness: 0.8 }), 0, 0.2, 0.115);
    for (let i = 0; i < 3; i++) { cyl(g, 0.016, 0.022, 0.28, std(0x4f9a5a, { roughness: 0.7 }), -0.06 + i * 0.06, 0.54, 0.02, { rz: (i - 1) * 0.3, seg: 8 }); ball(g, 0.05, std(0x6fc27a, { roughness: 0.6 }), -0.1 + i * 0.1, 0.63 + (i === 1 ? 0.05 : 0), 0.03, { sy: 1.5, sx: 0.6 }); }
    return g;
  }
  if (kind === 'serum') {
    cyl(g, 0.09, 0.11, 0.42, glassMat(0x8fe0b0, 0.3), 0, 0.21, 0);
    cyl(g, 0.07, 0.085, 0.3, glowMat(0x58d88a, 1.3), 0, 0.18, 0);
    cyl(g, 0.06, 0.075, 0.12, glassMat(0x8fe0b0, 0.34), 0, 0.48, 0);
    cyl(g, 0.07, 0.07, 0.05, brassMat(), 0, 0.56, 0);
    sprite(g, 0x66e89a, 0, 0.25, 0.05, 0.9, 0.4);
    return g;
  }
  // glass bottle with a paper label and a cork; tonic / spirit / generic
  const tall = kind === 'spirit' ? 0.46 : kind === 'tonic' ? 0.4 : 0.36, r = kind === 'spirit' ? 0.125 : 0.15;
  cyl(g, r * 0.92, r, tall, std(cA, { metalness: 0.2, roughness: 0.12, env: 1.3, transparent: kind === 'spirit', opacity: kind === 'spirit' ? 0.82 : 1 }), 0, tall / 2, 0);
  cyl(g, r * 0.45, r * 0.92, 0.09, std(cA, { metalness: 0.2, roughness: 0.12, env: 1.3 }), 0, tall + 0.04, 0, { seg: 20 });
  cyl(g, r * 0.42, r * 0.42, 0.12, std(cA, { metalness: 0.2, roughness: 0.12, env: 1.3 }), 0, tall + 0.14, 0);
  cyl(g, r * 0.46, r * 0.46, 0.05, std(0xb98a5a, { roughness: 0.9 }), 0, tall + 0.22, 0);
  cyl(g, r * 1.01, r * 1.01, tall * 0.4, std(0xefe3c6, { roughness: 0.9, env: 0.2 }), 0, tall * 0.48, 0);
  cyl(g, r * 1.02, r * 1.02, 0.022, std(0x8a2f2a, { roughness: 0.8 }), 0, tall * 0.48, 0);
  if (kind === 'tonic') { const gl = sprite(g, 0xffb060, 0, tall * 0.48, 0.1, 0.7, 0.22); gl.material.opacity = 0.22; }
  return g;
}

function modelLamp() {
  const g = new THREE.Group(), brass = brassMat();
  cyl(g, 0.17, 0.2, 0.06, brass, 0, 0.03, 0);
  cyl(g, 0.035, 0.05, 0.18, brass, 0, 0.15, 0);
  cyl(g, 0.1, 0.12, 0.05, brass, 0, 0.25, 0);
  ball(g, 0.17, glowMat(0xffb85a, 1.5), 0, 0.44, 0, { seg: 24 });
  torus(g, 0.17, 0.016, brass, 0, 0.44, 0, { rx: Math.PI / 2 });
  torus(g, 0.11, 0.013, brass, 0, 0.56, 0, { rx: Math.PI / 2 });
  cyl(g, 0.05, 0.08, 0.09, brass, 0, 0.69, 0);
  torus(g, 0.05, 0.014, brass, 0, 0.76, 0);
  sprite(g, 0xffb050, 0, 0.44, 0.04, 1.5, 0.55);
  return g;
}
function modelTrap() {
  const g = new THREE.Group(), wood = std(0x6b4529, { roughness: 0.8 });
  box(g, 0.36, 0.05, 0.22, wood, 0, 0.025, 0.02);
  box(g, 0.36, 0.5, 0.04, wood, 0, 0.27, -0.08, { rx: -0.3 });
  box(g, 0.3, 0.38, 0.022, std(0xe6c454, { roughness: 0.8 }), 0, 0.27, -0.045, { rx: -0.3 });
  for (let i = 0; i < 7; i++) ball(g, 0.022, std(0x3a2a14, { roughness: 0.9 }), -0.09 + (i % 3) * 0.09, 0.14 + Math.floor(i / 3) * 0.11, -0.02 + Math.floor(i / 3) * 0.032, { cast: false, sy: 1.3 });
  return g;
}
function modelCoal() {
  const g = new THREE.Group(), dark = ironMat(0x2c2a28);
  cyl(g, 0.25, 0.18, 0.34, dark, 0, 0.17, 0, { seg: 20 });
  torus(g, 0.25, 0.022, ironMat(0x4a4640), 0, 0.34, 0, { rx: Math.PI / 2 });
  torus(g, 0.26, 0.016, ironMat(0x55504a), 0, 0.36, 0, { rx: Math.PI / 2, arc: Math.PI, rz: 0.2 });
  const coalMat = std(0x15141a, { roughness: 0.9, metalness: 0.2, env: 1.2, emissive: 0x331408, ei: 0.4 });
  for (let i = 0; i < 7; i++) { const m = put(g, new THREE.DodecahedronGeometry(0.085 + rnd(i) * 0.035), coalMat, (rnd(i + 1) - 0.5) * 0.3, 0.34 + rnd(i + 3) * 0.1, (rnd(i + 5) - 0.5) * 0.24, { rx: rnd(i) * 3, ry: rnd(i + 2) * 3 }); m.castShadow = true; }
  return g;
}
function modelTool(hs) {
  const g = new THREE.Group(), wood = std(0x7a5230, { roughness: 0.75 }), brass = brassMat(), steel = steelMat();
  box(g, 0.42, 0.07, 0.28, wood, 0, 0.035, 0);
  if (/tweezer/.test(hs.model)) {
    for (const s of [-1, 1]) box(g, 0.035, 0.62, 0.018, brass, s * 0.05, 0.4, 0.02, { rz: s * 0.07, rx: -0.1 });
    cyl(g, 0.05, 0.05, 0.03, brass, 0, 0.72, 0.02, { rx: Math.PI / 2 });
    box(g, 0.2, 0.06, 0.12, wood, 0, 0.11, 0.02);
  } else {
    cyl(g, 0.03, 0.036, 0.7, wood, 0.22, 0.38, 0.03, { rz: 0.34 });
    const ring = torus(g, 0.23, 0.03, brass, -0.09, 0.84, 0.03, { rz: 0.3 });
    put(g, new THREE.CircleGeometry(0.215, 28), new THREE.MeshStandardMaterial({ color: 0xe8e2d0, transparent: true, opacity: 0.34, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false }), -0.09, 0.84, 0.03, { rz: 0.3, cast: false });
    ring.castShadow = true;
    for (let i = 0; i < 3; i++) torus(g, 0.19 - i * 0.06, 0.007, std(0xd8cfae, { roughness: 0.9 }), -0.09, 0.84, 0.03, { rz: 0.3, cast: false });
  }
  return g;
}
function modelValve() {
  const g = new THREE.Group(), brass = brassMat(), iron = ironMat();
  box(g, 0.44, 0.16, 0.32, std(0x4a3323, { roughness: 0.8 }), 0, 0.08, 0);
  cyl(g, 0.07, 0.09, 0.34, iron, 0, 0.33, 0);
  cyl(g, 0.11, 0.11, 0.05, brass, 0, 0.38, 0);
  cyl(g, 0.12, 0.12, 0.06, iron, 0.2, 0.2, 0.02, { rz: Math.PI / 2 });
  // handwheel facing the visitor
  torus(g, 0.2, 0.036, brass, 0, 0.66, 0.03, { rx: -0.25 });
  for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; box(g, 0.4, 0.03, 0.028, brass, 0, 0.66, 0.03, { rz: a, rx: -0.25 }); }
  ball(g, 0.055, brass, 0, 0.66, 0.07);
  return g;
}
function modelImplant(hs) {
  const g = new THREE.Group(), brass = brassMat(), gold = brassMat(0xd8b46a), teal = glowMat(0x6fd6c2, 1.6);
  cyl(g, 0.2, 0.24, 0.08, std(0x2a2620, { roughness: 0.5, metalness: 0.6 }), 0, 0.04, 0);
  cyl(g, 0.11, 0.15, 0.1, brass, 0, 0.13, 0);
  ball(g, 0.19, gold, 0, 0.36, 0, { seg: 26 });
  torus(g, 0.195, 0.03, brass, 0, 0.36, 0, { rx: Math.PI / 2 });
  cyl(g, 0.075, 0.075, 0.05, ironMat(0x2a2a30), 0, 0.36, 0.165, { rx: Math.PI / 2 });
  ball(g, 0.05, teal, 0, 0.36, 0.2, { seg: 16 });
  torus(g, 0.26, 0.014, brass, 0, 0.36, 0, { rx: 1.2, rz: 0.3 });
  sprite(g, 0x6fe0cc, 0, 0.36, 0.22, 0.7, 0.32);
  if (/eye/.test(hs.itemId || '')) { torus(g, 0.09, 0.02, brass, 0, 0.59, 0, { rx: Math.PI / 2 }); ball(g, 0.05, teal, 0, 0.61, 0, { seg: 14 }); }
  if (/stem/.test(hs.itemId || '')) { cyl(g, 0.045, 0.06, 0.3, brass, 0, 0.68, 0, { rz: 0.3 }); torus(g, 0.07, 0.02, brass, -0.07, 0.84, 0, { rx: Math.PI / 2 }); }
  if (/weave/.test(hs.itemId || '')) { for (let i = 0; i < 4; i++) { const l = put(g, new THREE.CircleGeometry(0.075, 12), std(0x9a8a3a, { metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }), 0.2 * Math.cos(i * 1.57 + 0.4), 0.6 + (i % 2) * 0.08, 0.02 + 0.06 * Math.sin(i * 2.1), { rx: -0.6, rz: i * 1.3 }); l.scale.set(1, 1.5, 1); } cyl(g, 0.02, 0.03, 0.3, brass, 0, 0.6, 0, { rz: 0.2 }); }
  if (/heart/.test(hs.itemId || '')) { torus(g, 0.11, 0.035, ironMat(0x6a2a22), 0, 0.66, 0, { rx: Math.PI / 2 }); cyl(g, 0.03, 0.04, 0.14, brass, 0, 0.62, 0); sprite(g, 0xff7a5a, 0, 0.66, 0.05, 0.7, 0.3); }
  return g;
}
function modelPacket(hs, cfg) {
  const g = new THREE.Group();
  const black = hs.model === 'black_packet';
  const sp = hs.speciesId ? cfg.species[hs.speciesId] : null;
  const bloom = sp && sp.palette && sp.palette.bloom ? sp.palette.bloom : '#c8b078';
  const leaf = sp && sp.palette && sp.palette.leaf ? sp.palette.leaf : '#7a9a6a';
  if (black) {
    box(g, 0.4, 0.3, 0.05, std(0x1c1a20, { roughness: 0.85, env: 0.3 }), 0, 0.19, 0, { rx: -0.3 });
    box(g, 0.42, 0.07, 0.055, std(0x121116, { roughness: 0.85 }), 0, 0.175, 0.01, { rx: -0.3 });
    const seal = cyl(g, 0.055, 0.06, 0.03, std(0x8a1f24, { roughness: 0.4, metalness: 0.3, emissive: 0x3a0a0a, ei: 0.5 }), 0, 0.25, 0.035, { rx: -0.3 + Math.PI / 2 });
    void seal;
    ball(g, 0.036, std(0xa62a2a, { roughness: 0.4 }), 0, 0.25, 0.04, { sz: 0.5, cast: false });
    cyl(g, 0.085, 0.12, 0.12, std(0x40342a, { roughness: 0.85 }), 0, 0.06, 0);
  } else {
    box(g, 0.38, 0.5, 0.045, std(0xefe5cc, { roughness: 0.9, env: 0.2 }), 0, 0.27, 0, { rx: -0.22 });
    box(g, 0.3, 0.16, 0.02, std(bloom, { roughness: 0.85 }), 0, 0.3, 0.008, { rx: -0.22 });
    box(g, 0.3, 0.04, 0.022, std(leaf, { roughness: 0.85 }), 0, 0.19, 0.02, { rx: -0.22 });
    box(g, 0.3, 0.03, 0.022, std(0x6a4a2a, { roughness: 0.9 }), 0, 0.4, -0.003, { rx: -0.22 });
    cyl(g, 0.05, 0.06, 0.07, std(0xe6dcc2, { roughness: 0.9 }), 0, 0.035, 0.07);
    ball(g, 0.03, std(0x6a4a2a, { roughness: 0.95 }), 0.03, 0.075, 0.075, { cast: false });
  }
  return g;
}
function modelCurio(hs) {
  const g = new THREE.Group();
  const silver = std(0xc9ccd2, { metalness: 0.85, roughness: 0.22, env: 1.2 });
  cyl(g, 0.17, 0.19, 0.07, std(0x3a2a1c, { roughness: 0.6 }), 0, 0.035, 0);
  torus(g, 0.16, 0.02, brassMat(), 0, 0.07, 0, { rx: Math.PI / 2 });
  ball(g, 0.11, silver, 0, 0.19, 0, { sy: 1.15 });
  torus(g, 0.115, 0.02, brassMat(), 0, 0.24, 0, { rx: Math.PI / 2 });
  cyl(g, 0.03, 0.05, 0.07, brassMat(), 0, 0.33, 0);
  ball(g, 0.07, glowMat(0x9fe0ff, 0.8), 0, 0.42, 0, { seg: 14 });
  for (let i = 0; i < 4; i++) { ball(g, 0.035, brassMat(0xd8b46a), 0.16 * Math.cos(i * 1.57), 0.1, 0.16 * Math.sin(i * 1.57), { cast: false }); }
  void hs;
  return g;
}
function modelJar(hs) {
  const g = new THREE.Group();
  const partId = hs.act && hs.act.part || hs.id.replace(/^part:/, '');
  const col = PART_COLOURS[partId] || 0x8a8a6a, glow = !!PART_GLOW[partId];
  cyl(g, 0.135, 0.14, 0.42, glassMat(0xbfe2d4, 0.3), 0, 0.21, 0);
  const mat = glow ? glowMat(col, 1.0 + (rnd(partId.length) * 0.6)) : std(col, { roughness: 0.6, emissive: col, ei: 0.12 });
  cyl(g, 0.1, 0.105, 0.27, mat, 0, 0.16, 0);
  for (let i = 0; i < 4; i++) ball(g, 0.045 + rnd(i + partId.length) * 0.03, mat, Math.cos(i * 1.7) * 0.05, 0.2 + rnd(i + 2) * 0.12, Math.sin(i * 1.7) * 0.05, { cast: false });
  cyl(g, 0.15, 0.15, 0.05, brassMat(), 0, 0.445, 0);
  cyl(g, 0.1, 0.12, 0.03, brassMat(), 0, 0.485, 0);
  cyl(g, 0.143, 0.143, 0.1, std(0xf0e6cc, { roughness: 0.9 }), 0, 0.21, 0);
  if (glow) sprite(g, col, 0, 0.2, 0.05, 0.85, 0.34);
  return g;
}
function modelCutting() {
  const g = new THREE.Group();
  cyl(g, 0.12, 0.1, 0.22, glassMat(0xbfe2ec, 0.32), 0, 0.11, 0);
  cyl(g, 0.105, 0.09, 0.13, std(0x7fb8c8, { transparent: true, opacity: 0.55, roughness: 0.1, env: 1.2 }), 0, 0.08, 0);
  cyl(g, 0.012, 0.016, 0.42, std(0x4f8a54, { roughness: 0.7 }), 0.01, 0.38, 0, { rz: 0.1, seg: 8 });
  for (let i = 0; i < 4; i++) { const m = ball(g, 0.07, std(0x66ad6a, { roughness: 0.6 }), 0.05 * (i % 2 ? 1 : -1) * 1.4, 0.36 + i * 0.085, 0, { sx: 1.5, sy: 0.5, sz: 0.45, rz: (i % 2 ? -0.6 : 0.6) }); m.castShadow = true; }
  ball(g, 0.055, glowMat(0xffd27a, 0.7), 0.07, 0.63, 0, { seg: 12 });
  return g;
}
function modelScroll() {
  const g = new THREE.Group();
  const parch = std(0xe6d3a8, { roughness: 0.85, env: 0.2 }), ribbon = std(0x8a2030, { roughness: 0.6 });
  box(g, 0.5, 0.05, 0.26, std(0x4a3323, { roughness: 0.8 }), 0, 0.025, 0);
  for (const s of [-1, 1]) { box(g, 0.06, 0.16, 0.24, brassMat(), s * 0.18, 0.11, 0); const c = cyl(g, 0.09, 0.09, 0.07, brassMat(), s * 0.18, 0.2, 0, { rx: Math.PI / 2 }); void c; box(g, 0.05, 0.05, 0.2, brassMat(), s * 0.18, 0.185, 0); }
  const roll = put(g, new THREE.CylinderGeometry(0.07, 0.07, 0.5, 18), parch, 0, 0.27, 0, { rz: Math.PI / 2 });
  roll.castShadow = true;
  torus(g, 0.073, 0.02, ribbon, 0, 0.27, 0, { rz: Math.PI / 2, ry: Math.PI / 2 });
  cyl(g, 0.076, 0.076, 0.07, ribbon, 0.0, 0.27, 0, { rz: Math.PI / 2 });
  ball(g, 0.04, brassMat(0xe0b860), -0.06, 0.27, 0.075, { cast: false });
  box(g, 0.1, 0.2, 0.012, parch, 0.08, 0.13, 0.09, { rz: -0.5, rx: -0.3 });
  return g;
}
function modelCard() {
  const g = new THREE.Group(), gold = brassMat(0xd8b46a);
  box(g, 0.5, 0.06, 0.26, std(0x3a2415, { roughness: 0.7 }), 0, 0.03, 0);
  box(g, 0.48, 0.64, 0.04, std(0x2a1a10, { roughness: 0.6, metalness: 0.3 }), 0, 0.38, 0, { rx: -0.16 });
  for (const s of [-1, 1]) { box(g, 0.035, 0.64, 0.05, gold, s * 0.235, 0.38, 0.006, { rx: -0.16 }); box(g, 0.48, 0.035, 0.05, gold, 0, 0.38 + s * 0.3, 0.006 + s * 0.048, { rx: -0.16 }); }
  box(g, 0.4, 0.54, 0.012, std(0xf2e6c8, { roughness: 0.9, emissive: 0x40321a, ei: 0.25 }), 0, 0.38, 0.026, { rx: -0.16 });
  for (let i = 0; i < 5; i++) box(g, 0.28 - i * 0.018, 0.018, 0.006, std(0x5a4226, { roughness: 0.9 }), 0, 0.52 - i * 0.07, 0.038 - i * 0.011, { rx: -0.16, cast: false });
  const seal = cyl(g, 0.05, 0.05, 0.025, std(0x9a2424, { roughness: 0.4, metalness: 0.3, emissive: 0x3a0808, ei: 0.5 }), 0.11, 0.17, 0.075, { rx: Math.PI / 2 - 0.16 });
  void seal;
  sprite(g, 0xffd890, 0, 0.42, 0.08, 1.1, 0.3);
  return g;
}

// One keeper behind the counter: low-poly, warm, deliberately distinct silhouettes.
function buildKeeper(kind) {
  const g = new THREE.Group();
  if (kind === 'stall') return g;
  const C = {
    apothecary: { coat: 0x2d5a48, apron: 0xb09a6a, hair: 0x2a1c14, skin: 0xe9c7a6, hat: 'bun', extra: 'glasses' },
    seedsman: { coat: 0x6b4f2e, apron: 0x3f5a3a, hair: 0xcfcfcf, skin: 0xe6bf9c, hat: 'cap', extra: 'beard' },
    blacksmith: { coat: 0x4a2a1e, apron: 0x2a2420, hair: 0x2a1a12, skin: 0xd9a47c, hat: 'bald', extra: 'apron' },
    graftworks: { coat: 0x22343a, apron: 0x5a4a2c, hair: 0xb04a2a, skin: 0xe9cdb4, hat: 'coil', extra: 'monocle' },
    patron: { coat: 0x1f2433, apron: 0x8a2030, hair: 0x3a2a1c, skin: 0xeccfae, hat: 'tophat', extra: 'cravat' },
    fence: { coat: 0x1a1d25, apron: 0x11131a, hair: 0x0f1014, skin: 0x9a8f84, hat: 'hood', extra: 'none' },
  }[kind] || {};
  if (!C.coat) return g;
  const coat = std(C.coat, { roughness: 0.82, env: 0.3 }), skin = std(C.skin, { roughness: 0.7 }), hair = std(C.hair, { roughness: 0.85 });
  const dark = std(0x1a1512, { roughness: 0.8 });
  const body = new THREE.Group(); g.add(body);
  // torso, shoulders, apron
  cyl(body, 0.36, 0.47, 0.92, coat, 0, 1.5, 0, { seg: 22 });
  ball(body, 0.42, coat, 0, 2.0, 0, { sx: 1.12, sy: 0.5, sz: 0.72, seg: 20 });
  box(body, kind === 'blacksmith' ? 0.56 : 0.46, kind === 'blacksmith' ? 0.86 : 0.7, 0.06, std(C.apron, { roughness: 0.85, env: 0.25 }), 0, 1.42, 0.36);
  box(body, 0.3, 0.05, 0.07, std(0xd8b46a, { metalness: 0.8, roughness: 0.35 }), 0, 1.78, 0.365, { cast: false });
  // arms that rest on the counter
  for (const s of [-1, 1]) {
    cyl(body, 0.1, 0.085, 0.6, coat, s * 0.5, 1.78, 0.06, { rz: s * 0.42, seg: 14 });
    cyl(body, 0.08, 0.07, 0.56, coat, s * 0.44, 1.32, 0.3, { rx: -1.25, rz: s * 0.18, seg: 14 });
    ball(body, 0.085, kind === 'fence' ? dark : skin, s * 0.38, 1.22, 0.56, { sz: 1.15, seg: 14 });
  }
  // neck and head
  cyl(body, 0.1, 0.115, 0.14, skin, 0, 2.14, 0, { seg: 14 });
  const head = new THREE.Group(); head.position.set(0, 2.4, 0); body.add(head);
  ball(head, 0.235, skin, 0, 0, 0, { sx: 0.95, sy: 1.08, sz: 0.95, seg: 24 });
  ball(head, 0.036, skin, 0, -0.02, 0.225, { cast: false, sz: 1.2 });
  const eyeMat = std(kind === 'fence' ? 0xffc66a : 0x1a120c, { roughness: 0.4, emissive: kind === 'fence' ? 0xffb050 : 0x000000, ei: kind === 'fence' ? 1.2 : 0 });
  for (const s of [-1, 1]) ball(head, 0.027, eyeMat, s * 0.085, 0.035, 0.205, { cast: false, sz: 0.6 });
  // hair at the back and sides
  ball(head, 0.248, hair, 0, 0.035, -0.055, { sx: 1.0, sy: 0.96, sz: 0.98, seg: 20 });
  if (C.hat === 'bun') ball(head, 0.125, hair, 0, 0.24, -0.1, { seg: 16 });
  if (C.hat === 'cap') { ball(head, 0.27, hair, 0, 0.19, -0.01, { sx: 1.12, sy: 0.42, sz: 1.22, seg: 20 }); box(head, 0.3, 0.035, 0.2, hair, 0, 0.145, 0.22, { rx: 0.12 }); }
  if (C.hat === 'coil') for (const s of [-1, 1]) { ball(head, 0.13, hair, s * 0.2, 0.2, -0.06, { seg: 16 }); torus(head, 0.1, 0.02, brassMat(), s * 0.2, 0.16, -0.06, { rx: Math.PI / 2, cast: false }); }
  if (C.hat === 'tophat') { cyl(head, 0.2, 0.22, 0.34, dark, 0, 0.42, 0, { seg: 24 }); cyl(head, 0.34, 0.34, 0.03, dark, 0, 0.25, 0, { seg: 24 }); cyl(head, 0.205, 0.215, 0.07, std(0x8a2030, { roughness: 0.6 }), 0, 0.31, 0, { seg: 24 }); }
  if (C.hat === 'hood') { const hood = put(head, new THREE.ConeGeometry(0.38, 0.74, 20, 1, true), std(C.coat, { roughness: 0.9, side: THREE.DoubleSide }), 0, 0.2, -0.02, { rx: 0.1 }); hood.castShadow = true; ball(head, 0.3, std(0x141720, { roughness: 0.9 }), 0, 0.02, -0.08, { sz: 0.7, seg: 16 }); }
  if (C.extra === 'glasses') { for (const s of [-1, 1]) torus(head, 0.068, 0.013, brassMat(), s * 0.088, 0.035, 0.225, { cast: false, ts: 20, rs: 8 }); box(head, 0.06, 0.014, 0.014, brassMat(), 0, 0.04, 0.232, { cast: false }); }
  if (C.extra === 'monocle') { torus(head, 0.078, 0.017, brassMat(), 0.085, 0.035, 0.228, { cast: false, ts: 20 }); const lens = put(head, new THREE.CircleGeometry(0.066, 20), glowMat(0x6fd6c2, 1.5), 0.085, 0.035, 0.232, { cast: false }); void lens; sprite(head, 0x6fe0cc, 0.085, 0.035, 0.25, 0.45, 0.4); }
  if (C.extra === 'beard') { const b = put(head, new THREE.ConeGeometry(0.17, 0.36, 16), hair, 0, -0.24, 0.12, { rx: Math.PI + 0.18 }); b.castShadow = false; }
  if (C.extra === 'cravat') { ball(body, 0.105, std(0xf0e8d8, { roughness: 0.85 }), 0, 2.02, 0.3, { sx: 1.3, sy: 0.75, sz: 0.6, seg: 14 }); ball(body, 0.035, brassMat(0xe6c270), 0, 2.03, 0.365, { cast: false }); }
  g.userData.body = body; g.userData.head = head;
  return g;
}

// ---------- static world: shell + per-keeper dressing ----------
function addShell(g, look, openSky = false) {
  const wallMat = std(look.wall, { roughness: 0.86, env: 0.25 });
  // The stall stands outdoors in the dusk market square: no back wall, only the square behind it.
  if (!openSky) {
    box(g, 20, 8, 0.2, wallMat, 0, 4, -3.05);
    // wainscot and picture rail
    box(g, 20, 1.0, 0.08, std(look.wall2, { roughness: 0.8 }), 0, 0.5, -2.93);
    box(g, 20, 0.07, 0.16, std(look.trim, { metalness: 0.6, roughness: 0.42, env: 0.8 }), 0, 1.02, -2.9);
    box(g, 20, 0.22, 0.34, std(look.wall2, { roughness: 0.8 }), 0, 4.35, -2.88);
  }
  for (const s of [-1, 1]) {
    if (!openSky) {
      box(g, 0.3, 5.6, 0.26, std(look.wall2, { roughness: 0.8 }), s * 3.85, 2.8, -2.86);
      box(g, 0.38, 0.14, 0.34, std(look.trim, { metalness: 0.6, roughness: 0.4, env: 0.8 }), s * 3.85, 3.3, -2.84);
      box(g, 0.38, 0.14, 0.34, std(look.trim, { metalness: 0.6, roughness: 0.4, env: 0.8 }), s * 3.85, 0.86, -2.84);
    }
    box(g, 0.14, 6.0, 0.3, std(look.trim, { metalness: 0.55, roughness: 0.45, env: 0.7 }), s * 5.6, 3.0, -2.86);
  }
  // floor with a faint inlaid runner
  const floor = put(g, new THREE.PlaneGeometry(24, 16), std(look.floor, { roughness: 0.5, metalness: 0.22, env: 0.9 }), 0, 0, 1.5, { rx: -Math.PI / 2, cast: false });
  void floor;
  put(g, new THREE.PlaneGeometry(7.6, 2.2), std(look.accent, { roughness: 0.9, env: 0.15, transparent: true, opacity: 0.26 }), 0, 0.006, 1.55, { rx: -Math.PI / 2, cast: false });
}

function addCounter(g, look, solid = true) {
  const { counter, counterDark, trim } = look;
  const woodTop = std(counter, { roughness: 0.55, metalness: 0.06, env: 0.65 });
  const dark = std(counterDark, { roughness: 0.72, env: 0.4 });
  const trimMat = std(trim, { metalness: 0.8, roughness: 0.34, env: 1.0 });
  box(g, 6.9, 0.1, 1.72, woodTop, 0, 1.04, 0.04);
  box(g, 6.96, 0.035, 0.05, trimMat, 0, 0.985, 0.9);
  if (solid) {
    box(g, 6.5, 1.0, 1.42, dark, 0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const x = -2.44 + i * 1.63;
      box(g, 1.42, 0.62, 0.05, std(counter, { roughness: 0.62, metalness: 0.05, env: 0.5 }), x, 0.5, 0.72);
      box(g, 1.5, 0.05, 0.085, dark, x, 0.84, 0.715); box(g, 1.5, 0.05, 0.085, dark, x, 0.16, 0.715);
      box(g, 0.05, 0.7, 0.085, dark, x - 0.74, 0.5, 0.715); box(g, 0.05, 0.7, 0.085, dark, x + 0.74, 0.5, 0.715);
    }
    box(g, 6.7, 0.12, 0.1, trimMat, 0, 0.07, 0.73);
  } else {
    // trestle table: legs and stretchers
    for (const s of [-1, 1]) {
      for (const z of [-0.55, 0.62]) box(g, 0.12, 0.98, 0.12, dark, s * 2.86, 0.49, z, { rz: s * 0.05 });
      box(g, 0.1, 0.1, 1.22, dark, s * 2.86, 0.28, 0.03);
      box(g, 0.14, 0.14, 1.3, dark, s * 2.86, 0.86, 0.03);
    }
    box(g, 5.7, 0.09, 0.1, dark, 0, 0.3, 0.03);
    // runner cloth
    box(g, 1.1, 0.02, 1.75, std(look.accent, { roughness: 0.9, env: 0.2 }), 0.05, 1.1, 0.04);
    box(g, 1.12, 0.03, 0.07, std(0xe6c57a, { roughness: 0.8 }), 0.05, 1.1, 0.915);
    box(g, 1.12, 0.34, 0.03, std(look.accent, { roughness: 0.9 }), 0.05, 0.92, 0.93);
  }
}

function addLamps(g, look, refs) {
  for (const x of [-2.3, 2.3]) {
    cyl(g, 0.016, 0.016, 1.0, ironMat(0x2a2622), x, 4.04, 0.2, { cast: false });
    put(g, new THREE.ConeGeometry(0.4, 0.27, 26, 1, true), std(look.trim, { metalness: 0.8, roughness: 0.35, env: 1.0, side: THREE.DoubleSide }), x, 3.46, 0.2, { cast: false });
    cyl(g, 0.06, 0.09, 0.1, brassMat(), x, 3.6, 0.2, { cast: false });
    ball(g, 0.1, glowMat(0xffd9a0, 1.6), x, 3.36, 0.2, { cast: false, seg: 16 });
    const s = sprite(g, 0xffcf90, x, 3.33, 0.22, 1.5, 0.5); refs.glows.push({ sprite: s, base: 0.5, phase: x });
  }
}

function addSign(g, title, sub, look) {
  // The sign hangs just in front of the shelves rather than flat on the wall, so stock and
  // shelving sit behind its lettering instead of crossing through it.
  const tex = signTexture(title, sub, look), cy = 3.36, z = -2.3;
  const board = put(g, new THREE.PlaneGeometry(4.1, 0.86), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, cy, z);
  board.castShadow = false;
  const gold = std(look.trim, { metalness: 0.85, roughness: 0.3, env: 1.1 });
  box(g, 4.26, 0.06, 0.09, gold, 0, cy + 0.45, z - 0.02); box(g, 4.26, 0.06, 0.09, gold, 0, cy - 0.45, z - 0.02);
  box(g, 0.06, 0.9, 0.09, gold, -2.1, cy, z - 0.02); box(g, 0.06, 0.9, 0.09, gold, 2.1, cy, z - 0.02);
  for (const s of [-1, 1]) cyl(g, 0.014, 0.014, 0.5, ironMat(0x2a2622), s * 1.6, cy + 0.7, z - 0.02, { cast: false });
}

function themeApothecary(g, look, refs) {
  const shelfMat = std(0x3a2618, { roughness: 0.75 });
  const cols = [0x3f7d5a, 0x8a5a2a, 0x3b6f8c, 0x9c7b3a, 0x6a3d5a, 0x2f6a52, 0xb58a3a, 0x517a8c];
  for (let r = 0; r < 3; r++) {
    const y = 2.24 + r * 0.62;
    box(g, 6.6, 0.07, 0.34, shelfMat, 0, y, -2.72);
    box(g, 0.06, 0.24, 0.3, shelfMat, -3.2, y - 0.15, -2.75); box(g, 0.06, 0.24, 0.3, shelfMat, 3.2, y - 0.15, -2.75);
    for (let i = 0; i < 17; i++) {
      if (rnd(r * 40 + i * 3) < 0.14) continue;
      const h = 0.24 + rnd(r * 13 + i) * 0.22, rad = 0.055 + rnd(r + i * 7) * 0.035, x = -3.0 + i * 0.375 + (rnd(i + r * 5) - 0.5) * 0.06;
      // the hanging shop sign sits in front of the upper shelves: leave its lettering clear
      if (r >= 1 && Math.abs(x) < 2.25) continue;
      const col = cols[Math.floor(rnd(r * 7 + i * 11) * cols.length)];
      const bm = std(col, { roughness: 0.14, metalness: 0.18, env: 1.35, emissive: col, ei: rnd(r + i) > 0.78 ? 0.45 : 0.06 });
      cyl(g, rad * 0.9, rad, h, bm, x, y + 0.035 + h / 2, -2.72, { seg: 10, cast: false });
      cyl(g, rad * 0.4, rad * 0.9, 0.06, bm, x, y + 0.035 + h + 0.03, -2.72, { seg: 10, cast: false });
      cyl(g, rad * 0.42, rad * 0.42, 0.05, std(0xb98a5a, { roughness: 0.9 }), x, y + 0.035 + h + 0.085, -2.72, { seg: 8, cast: false });
    }
  }
  // copper alembic on a side cabinet
  box(g, 1.5, 2.0, 1.1, std(0x3a2618, { roughness: 0.75 }), -4.55, 1.0, -1.6);
  box(g, 1.66, 0.09, 1.26, std(look.counter, { roughness: 0.5, env: 0.6 }), -4.55, 2.04, -1.6);
  const copper = std(0xb06a3a, { metalness: 0.85, roughness: 0.3, env: 1.2 });
  ball(g, 0.52, copper, -4.55, 2.68, -1.6, { sy: 1.05, seg: 24 });
  cyl(g, 0.3, 0.42, 0.22, copper, -4.55, 2.26, -1.6);
  cyl(g, 0.16, 0.26, 0.3, copper, -4.55, 3.2, -1.6);
  tube(g, [[-4.55, 3.3, -1.6], [-4.5, 3.72, -1.6], [-4.1, 3.86, -1.5], [-3.72, 3.62, -1.4], [-3.6, 3.2, -1.35]], 0.075, copper, 28, 8);
  cyl(g, 0.07, 0.1, 0.16, copper, -3.6, 3.12, -1.35);
  ball(g, 0.07, glowMat(0x7fe8b8, 1.0), -3.6, 3.02, -1.35, { cast: false, seg: 12 });
  sprite(g, 0x7fe8b8, -3.6, 3.0, -1.3, 0.8, 0.32);
  // hanging herb bundles
  // dried herb bundles hang either side of the sign, clear of its lettering
  for (let i = 0; i < 6; i++) { const x = (i % 2 ? 1 : -1) * (2.5 + Math.floor(i / 2) * 0.62), len = 0.36 + rnd(i + 4) * 0.22; cyl(g, 0.008, 0.008, 0.42, std(0x6a5a3a), x, 4.06, -2.15, { cast: false, seg: 6 }); const b = put(g, new THREE.ConeGeometry(0.11, len, 8), std(i % 2 ? 0x4a7a4f : 0x7a6a3a, { roughness: 0.9 }), x, 3.85 - len / 2, -2.15, { rx: Math.PI }); b.castShadow = false; }
}

function themeSeedsman(g, look, refs) {
  const wood = std(0x5a3d24, { roughness: 0.75, env: 0.4 }), wood2 = std(0x6a4a2c, { roughness: 0.78, env: 0.4 }), wood3 = std(0x4a321e, { roughness: 0.78, env: 0.4 }), brass = brassMat();
  box(g, 6.8, 2.9, 0.4, std(0x3a2818, { roughness: 0.8 }), 0, 2.68, -2.74);
  const cols = 8, rows = 4;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = -2.975 + c * 0.85, y = 1.56 + r * 0.63, m = (r + c) % 3 === 0 ? wood2 : (r + c) % 3 === 1 ? wood : wood3;
    box(g, 0.78, 0.54, 0.07, m, x, y, -2.5, { cast: false });
    ball(g, 0.045, brass, x, y + 0.02, -2.44, { cast: false, seg: 12 });
    box(g, 0.3, 0.12, 0.012, std(0xe9dcc0, { roughness: 0.9 }), x, y - 0.10, -2.46, { cast: false });
    box(g, 0.02, 0.14, 0.02, std(0x3a2a14), x + (rnd(r * 9 + c) - 0.5) * 0.1, y - 0.09, -2.452, { cast: false });
  }
  box(g, 7.0, 0.12, 0.5, std(0x2f2014, { roughness: 0.8 }), 0, 4.18, -2.68);
  box(g, 7.0, 0.14, 0.56, std(look.trim, { metalness: 0.7, roughness: 0.4 }), 0, 1.2, -2.66);
  // brass counter scale on the left cabinet
  box(g, 1.3, 1.15, 1.0, std(0x4a321e, { roughness: 0.78 }), -4.6, 0.575, -1.5);
  box(g, 1.48, 0.08, 1.16, std(look.counter, { roughness: 0.5, env: 0.6 }), -4.6, 1.19, -1.5);
  cyl(g, 0.1, 0.16, 0.08, brass, -4.6, 1.27, -1.5);
  cyl(g, 0.045, 0.06, 0.9, brass, -4.6, 1.74, -1.5);
  box(g, 1.5, 0.05, 0.06, brass, -4.6, 2.18, -1.5, { rz: -0.06 });
  for (const s of [-1, 1]) {
    const px = -4.6 + s * 0.72, py = 2.18 - s * 0.045;
    for (const a of [0, 2.1, 4.2]) cyl(g, 0.008, 0.008, 0.44, brass, px + Math.cos(a) * 0.09, py - 0.21, -1.5 + Math.sin(a) * 0.09, { cast: false, seg: 5 });
    put(g, new THREE.CylinderGeometry(0.24, 0.13, 0.08, 20, 1, true), std(0xc9a45c, { metalness: 0.85, roughness: 0.3, env: 1.1, side: THREE.DoubleSide }), px, py - 0.45, -1.5, { cast: false });
    ball(g, 0.06, std(0x8a6a3a, { roughness: 0.9 }), px, py - 0.4, -1.5, { cast: false });
  }
  // paper packets in a crate on the right
  box(g, 1.2, 0.5, 0.9, std(0x5a3d24, { roughness: 0.8 }), 4.55, 0.25, -1.5);
  for (let i = 0; i < 5; i++) box(g, 0.32, 0.42, 0.05, std([0xe6d6ae, 0xd8b888, 0xc8b094, 0xefe0ba, 0xc9a66c][i], { roughness: 0.9 }), 4.2 + (i % 3) * 0.3, 0.7 + Math.floor(i / 3) * 0.05, -1.6 + (i % 2) * 0.25, { rz: (rnd(i) - 0.5) * 0.5, ry: rnd(i + 3) * 0.9 });
}

function themeBlacksmith(g, look, refs) {
  // dark stone wall and a glowing forge mouth behind the counter, left of the keeper
  const brick = std(0x8a7a6a, { map: brickTexture(['#3a2c24', '#33261f', '#42302a', '#2c211b', '#3f2a20'], '#150f0c', 7), roughness: 0.9, env: 0.2 });
  put(g, new THREE.PlaneGeometry(5.2, 3.2), brick, -2.6, 2.6, -2.9, { cast: false });
  box(g, 2.5, 1.35, 0.5, std(0x1a1310, { roughness: 0.9 }), -2.5, 1.55, -2.72);
  const emberMat = glowMat(0xff7a2a, 1.5);
  for (let i = 0; i < 14; i++) { const m = put(g, new THREE.DodecahedronGeometry(0.12 + rnd(i) * 0.08), emberMat, -3.4 + rnd(i + 2) * 1.8, 1.02 + rnd(i + 5) * 0.22, -2.44 + rnd(i + 9) * 0.1, { rx: rnd(i) * 3, ry: rnd(i + 1) * 3 }); m.castShadow = false; }
  const emberGlow = sprite(g, 0xff7a2a, -2.5, 1.3, -2.35, 2.3, 0.26); refs.embers = emberGlow;
  refs.fire = true;
  // hood and chimney above the forge
  put(g, new THREE.CylinderGeometry(0.5, 1.35, 0.8, 4), std(0x2a211c, { roughness: 0.85 }), -2.5, 2.6, -2.6, { rx: Math.PI, ry: Math.PI / 4 });
  box(g, 0.62, 1.6, 0.5, std(0x261d19, { roughness: 0.9 }), -2.5, 3.6, -2.72);
  // tool rack on the right wall
  box(g, 2.9, 1.1, 0.08, std(0x3a2a1e, { roughness: 0.8 }), 2.35, 3.0, -2.88);
  box(g, 3.0, 0.07, 0.12, std(look.trim, { metalness: 0.7, roughness: 0.4 }), 2.35, 3.56, -2.86);
  const iron = ironMat(), wood = std(0x6a4529, { roughness: 0.8 });
  for (let i = 0; i < 5; i++) {
    const x = 1.15 + i * 0.6, y = 3.0 + (i % 2 ? -0.08 : 0.06);
    cyl(g, 0.03, 0.035, 0.62, wood, x, y, -2.8, { rz: (rnd(i) - 0.5) * 0.2, seg: 8 });
    if (i % 2 === 0) box(g, 0.26, 0.13, 0.13, iron, x + (rnd(i) > 0.5 ? 0.06 : -0.06), y + 0.28, -2.8, { rz: (rnd(i) - 0.5) * 0.5 });
    else { for (const s of [-1, 1]) box(g, 0.045, 0.5, 0.03, iron, x + s * 0.06, y + 0.05, -2.8, { rz: s * 0.16 }); }
  }
  // anvil on a stump at the left edge
  cyl(g, 0.42, 0.5, 0.72, std(0x3a2a1c, { roughness: 0.9 }), -4.75, 0.36, -1.45);
  box(g, 0.95, 0.28, 0.42, iron, -4.75, 0.88, -1.45);
  box(g, 0.62, 0.16, 0.34, iron, -4.75, 1.08, -1.45);
  put(g, new THREE.ConeGeometry(0.17, 0.5, 12), iron, -4.2, 1.02, -1.45, { rz: -Math.PI / 2 });
  // chain and horseshoe on the wall
  torus(g, 0.22, 0.05, iron, 3.85, 2.2, -2.85, { arc: Math.PI * 1.45, rz: -0.9, cast: false });
  torus(g, 0.18, 0.045, iron, -0.4, 3.2, -2.86, { arc: Math.PI * 1.4, rz: 0.6, cast: false });
}

function themeGraftworks(g, look, refs) {
  const brass = brassMat(), brassD = brassMat(0x9a7a42), teal = glowMat(0x63dcc8, 1.5);
  // glass tank of glowing nutrient on the left
  box(g, 1.5, 0.9, 1.2, std(0x22262a, { roughness: 0.5, metalness: 0.5 }), -4.6, 0.45, -1.4);
  cyl(g, 0.56, 0.6, 0.16, brass, -4.6, 0.98, -1.4, { seg: 28 });
  cyl(g, 0.46, 0.46, 2.0, glassMat(0x9fe2da, 0.24), -4.6, 2.06, -1.4, { seg: 28 });
  cyl(g, 0.4, 0.4, 1.5, glowMat(0x3fbfae, 1.1), -4.6, 1.84, -1.4, { seg: 24 });
  cyl(g, 0.58, 0.52, 0.18, brass, -4.6, 3.14, -1.4, { seg: 28 });
  cyl(g, 0.12, 0.18, 0.3, brassD, -4.6, 3.38, -1.4);
  for (const y of [1.5, 2.1, 2.7]) torus(g, 0.475, 0.03, brassD, -4.6, y, -1.4, { rx: Math.PI / 2, ts: 32 });
  refs.bubbles = [];
  for (let i = 0; i < 12; i++) { const b = ball(g, 0.03 + rnd(i) * 0.03, glowMat(0x9ff5e6, 1.8), -4.6 + (rnd(i + 3) - 0.5) * 0.5, 1.2, -1.4 + (rnd(i + 7) - 0.5) * 0.5, { cast: false, seg: 8 }); refs.bubbles.push({ mesh: b, phase: rnd(i + 11), speed: 0.25 + rnd(i + 2) * 0.3 }); }
  sprite(g, 0x5fe0cc, -4.6, 2.0, -1.3, 2.2, 0.3);
  // pipework across the back wall
  const pipe = (pts) => tube(g, pts, 0.085, brassD, 30, 9);
  pipe([[-3.4, 3.95, -2.82], [-1.6, 3.95, -2.82], [-1.6, 3.3, -2.82], [0.4, 3.3, -2.82], [0.4, 3.95, -2.82], [3.4, 3.95, -2.82]]);
  pipe([[-3.4, 3.62, -2.84], [-0.6, 3.62, -2.84], [-0.6, 2.72, -2.84]]);
  for (const [x, y] of [[-2.5, 3.95], [1.4, 3.95], [-0.6, 2.78], [2.85, 3.95]]) { cyl(g, 0.13, 0.13, 0.09, brass, x, y, -2.82, { rx: Math.PI / 2, cast: false }); }
  // big gear on the right wall
  const gear = new THREE.Group(); gear.position.set(2.2, 2.75, -2.82); g.add(gear);
  torus(gear, 0.52, 0.09, brass, 0, 0, 0, { cast: false });
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; box(gear, 0.16, 0.16, 0.12, brass, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0, { rz: a, cast: false }); }
  for (let i = 0; i < 4; i++) box(gear, 1.0, 0.07, 0.07, brassD, 0, 0, 0, { rz: i * Math.PI / 4, cast: false });
  ball(gear, 0.14, brassD, 0, 0, 0.02, { cast: false });
  refs.gear = gear;
  // shelf of domed prosthetics on the right
  for (let r = 0; r < 2; r++) {
    const y = 1.98 + r * 0.72; box(g, 2.5, 0.06, 0.4, std(0x2a2c2e, { roughness: 0.5, metalness: 0.4 }), 4.05, y, -2.74);
    for (let i = 0; i < 3; i++) {
      const x = 3.25 + i * 0.8;
      cyl(g, 0.16, 0.18, 0.07, brass, x, y + 0.07, -2.72, { cast: false });
      const dome = put(g, new THREE.SphereGeometry(0.17, 18, 12, 0, TAU, 0, Math.PI / 2), glassMat(0xa8e6dc, 0.3), x, y + 0.1, -2.72, { cast: false });
      void dome;
      ball(g, 0.075, r + i === 1 ? teal : brass, x, y + 0.2, -2.72, { cast: false, seg: 12 });
    }
  }
}

function themePatron(g, look, refs) {
  const gold = brassMat(0xd8b46a), wood = std(0x3a1a1f, { roughness: 0.6, env: 0.5 });
  // damask wallpaper across the back wall
  put(g, new THREE.PlaneGeometry(11.5, 3.5), std(0xffffff, { map: wallpaperTexture('#4d2028', 'rgba(230,197,122,0.5)'), roughness: 0.9, env: 0.2 }), 0, 2.86, -2.94, { cast: false });
  // oval mirror on the right with a gold frame and drapes
  const mirrorMat = std(0xb8c4cc, { metalness: 0.95, roughness: 0.12, env: 1.5 });
  const oval = put(g, new THREE.CircleGeometry(0.62, 40), mirrorMat, 2.35, 2.75, -2.86, { ry: -0.32, cast: false }); oval.scale.set(0.78, 1.08, 1);
  torus(g, 0.66, 0.075, gold, 2.35, 2.75, -2.84, { ry: -0.32, cast: false }).scale.set(0.8, 1.1, 1);
  ball(g, 0.1, gold, 2.35, 3.52, -2.86, { cast: false, sz: 0.4 });
  for (const s of [-1, 1]) {
    const drape = put(g, new THREE.CylinderGeometry(0.2, 0.3, 2.7, 14), std(0x6a1826, { roughness: 0.92, env: 0.2 }), 2.35 + s * 0.82, 2.55, -2.72, { cast: false }); drape.scale.set(1, 1, 0.55);
    torus(g, 0.15, 0.035, gold, 2.35 + s * 0.82, 2.0, -2.72, { rx: Math.PI / 2, cast: false });
  }
  box(g, 3.0, 0.08, 0.1, gold, 2.35, 3.96, -2.8);
  // candelabra on the left cabinet
  box(g, 1.4, 1.2, 1.05, wood, -4.6, 0.6, -1.5);
  box(g, 1.56, 0.08, 1.2, std(look.counter, { roughness: 0.5, env: 0.6 }), -4.6, 1.24, -1.5);
  const cg = new THREE.Group(); cg.position.set(-4.6, 1.28, -1.5); g.add(cg);
  cyl(cg, 0.2, 0.26, 0.07, gold, 0, 0.035, 0, { seg: 22 }); cyl(cg, 0.045, 0.07, 0.72, gold, 0, 0.4, 0);
  ball(cg, 0.1, gold, 0, 0.78, 0);
  for (const s of [-1, 0, 1]) {
    const x = s * 0.34, y = 1.02 - Math.abs(s) * 0.1;
    tube(cg, [[0, 0.72, 0], [s * 0.18, 0.86, 0], [x, y - 0.14, 0], [x, y, 0]], 0.03, gold, 16, 6);
    cyl(cg, 0.05, 0.055, 0.06, gold, x, y + 0.02, 0, { seg: 14 });
    cyl(cg, 0.032, 0.038, 0.26, std(0xf0e6d0, { roughness: 0.8 }), x, y + 0.18, 0, { seg: 12 });
    ball(cg, 0.05, glowMat(0xffd27a, 2.2), x, y + 0.36, 0, { sy: 1.7, cast: false, seg: 12 });
    sprite(cg, 0xffc56a, x, y + 0.38, 0, 0.7, 0.55);
  }
  // tall vase with fern on the right side cabinet
  box(g, 1.3, 1.1, 1.0, wood, 4.55, 0.55, -1.5);
  box(g, 1.46, 0.08, 1.16, std(look.counter, { roughness: 0.5, env: 0.6 }), 4.55, 1.14, -1.5);
  cyl(g, 0.16, 0.28, 0.6, std(0x2f5a4c, { roughness: 0.3, env: 1.2 }), 4.55, 1.48, -1.5, { seg: 20 });
  torus(g, 0.17, 0.035, gold, 4.55, 1.77, -1.5, { rx: Math.PI / 2 });
  for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; const m = ball(g, 0.14, std(i % 2 ? 0x4f8a56 : 0x3f7a4a, { roughness: 0.7 }), 4.55 + Math.cos(a) * 0.24, 2.08 + (i % 3) * 0.08, -1.5 + Math.sin(a) * 0.16, { sx: 1.7, sy: 0.35, sz: 0.7, rz: Math.cos(a) * 0.7, cast: false }); void m; }
  // warm wall sconces
  for (const x of [-2.9, 0.1]) { ball(g, 0.08, glowMat(0xffd890, 2.0), x, 3.05, -2.72, { cast: false, seg: 12 }); sprite(g, 0xffc878, x, 3.05, -2.66, 1.1, 0.42); }
}

function themeFence(g, look, refs) {
  const brick = std(0x8a8a9a, { map: brickTexture(['#262b36', '#1f242e', '#2c3440', '#1b2028', '#323a48'], '#0b0e14', 11), roughness: 0.92, env: 0.25 });
  put(g, new THREE.PlaneGeometry(14, 6.2), brick, 0, 3.1, -3.0, { cast: false });
  // a deep recess with an iron grille, right of centre
  box(g, 3.9, 3.2, 0.36, std(0x0c0f15, { roughness: 0.95 }), 1.35, 2.35, -2.76);
  const iron = ironMat(0x30343c);
  for (let i = 0; i <= 10; i++) cyl(g, 0.045, 0.045, 3.1, iron, -0.45 + i * 0.36, 2.3, -2.5, { cast: false, seg: 8 });
  for (const y of [1.0, 2.0, 3.0, 3.72]) box(g, 3.9, 0.09, 0.09, iron, 1.35, y, -2.5, { cast: false });
  // hooded silhouette behind the grille
  const hood = new THREE.Group(); hood.position.set(0.6, 1.1, -2.68); g.add(hood);
  put(hood, new THREE.ConeGeometry(0.52, 1.7, 16, 1, true), std(0x10131a, { roughness: 0.95, side: THREE.DoubleSide }), 0, 0.85, 0, { cast: false });
  ball(hood, 0.26, std(0x0c0e14, { roughness: 0.95 }), 0, 0.98, 0.02, { cast: false, seg: 14 });
  for (const s of [-1, 1]) ball(hood, 0.03, glowMat(0xffc66a, 1.8), s * 0.085, 1.02, 0.235, { cast: false });
  // hanging lantern with a warm flame
  cyl(g, 0.014, 0.014, 0.9, iron, -2.0, 4.0, -0.4, { cast: false });
  const lg = new THREE.Group(); lg.position.set(-2.0, 3.48, -0.4); g.add(lg);
  box(lg, 0.26, 0.06, 0.26, iron, 0, 0.3, 0); box(lg, 0.24, 0.05, 0.24, iron, 0, -0.22, 0);
  for (const [x, z] of [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]]) box(lg, 0.025, 0.52, 0.025, iron, x, 0.04, z, { cast: false });
  ball(lg, 0.085, glowMat(0xffb45a, 2.2), 0, 0.02, 0, { cast: false, seg: 14 });
  put(lg, new THREE.ConeGeometry(0.2, 0.16, 4), iron, 0, 0.4, 0, { ry: Math.PI / 4 });
  refs.lantern = sprite(g, 0xffb050, -2.0, 3.5, -0.32, 2.4, 0.55);
  // crates and a barrel on the left
  box(g, 1.2, 0.95, 1.0, std(0x3a2c20, { roughness: 0.85 }), -4.35, 0.475, -1.45);
  box(g, 0.95, 0.8, 0.9, std(0x34271c, { roughness: 0.85 }), -4.5, 1.35, -1.5, { ry: 0.2 });
  cyl(g, 0.4, 0.44, 0.92, std(0x4a3324, { roughness: 0.8 }), -3.35, 0.46, -1.95, { seg: 20 });
  for (const y of [0.2, 0.72]) torus(g, 0.42, 0.03, iron, -3.35, y, -1.95, { rx: Math.PI / 2, cast: false });
  // a low fog bank on the cobbles
  const fogMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x7f93b8, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  for (const [x, z, s] of [[-2, 1.2, 7], [2.5, 0.6, 6], [0, -1.2, 8]]) { const m = put(g, new THREE.PlaneGeometry(s, 1.3), fogMat, x, 0.38, z, { cast: false, receive: false }); m.renderOrder = 5; }
}

function themeStall(g, look, refs) {
  // dusk market square with lantern bokeh behind the trestle
  const bg = put(g, new THREE.PlaneGeometry(17, 8), new THREE.MeshBasicMaterial({ map: bokehTexture(), toneMapped: false }), 0, 3.45, -3.4, { cast: false, receive: false });
  void bg;
  // striped awning sloping down toward the visitor
  const awnMat = new THREE.MeshStandardMaterial({ map: stripedTexture('#f0e2c2', '#9c3b34', 14), roughness: 0.85, side: THREE.DoubleSide, transparent: true, alphaTest: 0.02 });
  const awn = put(g, new THREE.PlaneGeometry(9.4, 2.15), awnMat, 0, 3.72, 0.42, { rx: -0.96, cast: false, receive: false }); void awn;
  for (const s of [-1, 1]) { cyl(g, 0.05, 0.06, 4.0, std(0x4a3323, { roughness: 0.8 }), s * 4.45, 2.0, 0.95, { cast: false }); ball(g, 0.09, brassMat(), s * 4.45, 4.0, 0.95, { cast: false }); }
  // bunting slung under the awning
  const cols = [0xc4473c, 0x3f8a7c, 0xe0b45a, 0xf0e2c2, 0x5a6fa8];
  for (let i = 0; i < 15; i++) {
    const t = i / 14, x = lerp(-4.2, 4.2, t), y = 2.86 - Math.sin(t * Math.PI) * 0.24;
    const flag = put(g, new THREE.CircleGeometry(0.15, 3), std(cols[i % cols.length], { roughness: 0.9, side: THREE.DoubleSide, env: 0.3 }), x, y, -1.9, { rz: Math.PI / 2 + 0.02 * (i % 3 - 1), cast: false });
    flag.scale.set(0.8, 1.25, 1);
  }
  // flower crates at the sides
  const crate = std(0x6b4529, { roughness: 0.85 }), leaf = std(0x4f8a56, { roughness: 0.75 });
  for (const [cx, ry] of [[-4.35, 0.2], [4.4, -0.18]]) {
    const cg = new THREE.Group(); cg.position.set(cx, 0, -1.3); cg.rotation.y = ry; g.add(cg);
    box(cg, 1.25, 0.72, 1.0, crate, 0, 0.36, 0); box(cg, 1.32, 0.07, 1.07, std(0x4a2f1c, { roughness: 0.85 }), 0, 0.72, 0);
    for (let i = 0; i < 7; i++) { const col = [0xd85a6a, 0xe8b04a, 0xc05a9a, 0xf0e0b0, 0x6a9ae0][i % 5]; ball(cg, 0.2, leaf, (rnd(i + cx) - 0.5) * 0.9, 0.82 + rnd(i + 2) * 0.08, (rnd(i + 5) - 0.5) * 0.7, { sx: 1.4, sy: 0.5, sz: 1.1, cast: false }); ball(cg, 0.085, std(col, { roughness: 0.6, emissive: col, ei: 0.15 }), (rnd(i + cx) - 0.5) * 0.86, 0.96 + rnd(i + 2) * 0.12, (rnd(i + 5) - 0.5) * 0.66, { seg: 10, cast: false, sy: 0.8 }); }
  }
  // hanging lanterns behind the stall (soft glow)
  for (const x of [-3.2, 0, 3.2]) { ball(g, 0.09, glowMat(0xffc16a, 2.0), x, 3.05, -2.6, { cast: false, seg: 12 }); sprite(g, 0xffb45a, x, 3.05, -2.5, 1.4, 0.5); }
}

const THEMES = { stall: themeStall, apothecary: themeApothecary, seedsman: themeSeedsman, blacksmith: themeBlacksmith, graftworks: themeGraftworks, patron: themePatron, fence: themeFence };

// ---------- particles in the light ----------
function buildDust(three) {
  const N = 150, pos = new Float32Array(N * 3), base = new Float32Array(N * 3), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    base[i * 3] = (rnd(i) - 0.5) * 11; base[i * 3 + 1] = 0.5 + rnd(i + 50) * 3.6; base[i * 3 + 2] = -2.2 + rnd(i + 90) * 4.4;
    pos[i * 3] = base[i * 3]; pos[i * 3 + 1] = base[i * 3 + 1]; pos[i * 3 + 2] = base[i * 3 + 2]; ph[i] = rnd(i + 7) * TAU;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffdfae, size: 0.035, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; three.add(pts);
  return { pts, base, ph, n: N };
}

function disposeDeep(group) {
  if (!group) return;
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    // sprite materials share one glow texture across the whole game: never dispose that
    for (const m of mats) { if (!m) continue; if (m.map && m.map.isTexture && !m.isSpriteMaterial) m.map.dispose(); m.dispose(); }
  });
}

// ---------- the renderer ----------
export class ThreeShopRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config;
    this.webgl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping; this.webgl.toneMappingExposure = 1.05;
    this.webgl.shadowMap.enabled = true; this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.setClearColor(0x090706, 1);
    this.three = new THREE.Scene();
    this.three.environment = environmentTexture(this.webgl);
    this.camera = new THREE.PerspectiveCamera(38, VW / VH, 0.1, 80);
    this.camera.position.set(0, 2.5, 6.75); this.camera.lookAt(0, 1.86, -0.2);

    this.hemi = new THREE.HemisphereLight(0xffe2c0, 0x1a130e, 0.62); this.three.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xffe0b8, 2.7);
    this.key.position.set(-4.4, 7.0, 6.4); this.key.target.position.set(0, 1.4, -0.4);
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -6.4, right: 6.4, top: 6.4, bottom: -2.6, near: 0.5, far: 26 });
    this.key.shadow.camera.updateProjectionMatrix(); this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.03; this.key.shadow.radius = 4;
    this.three.add(this.key, this.key.target);
    this.rim = new THREE.DirectionalLight(0xffb070, 1.2); this.rim.position.set(3.8, 4.4, -4.6); this.three.add(this.rim);
    this.counterLight = new THREE.PointLight(0xffd7a0, 16, 11, 2); this.counterLight.position.set(0, 3.05, 2.3); this.three.add(this.counterLight);
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 10, 2); this.fireLight.position.set(-2.5, 1.7, -1.9); this.three.add(this.fireLight);

    this.world = new THREE.Group(); this.three.add(this.world);
    this.itemLayer = new THREE.Group(); this.three.add(this.itemLayer);
    this.refs = { glows: [] };

    // hover / selection ring under the goods
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.022, 8, 56), this.ringMat); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.ring.renderOrder = 4; this.three.add(this.ring);

    this.dust = buildDust(this.three);
    this.raycaster = new THREE.Raycaster();

    this.composer = new EffectComposer(this.webgl);
    this.composer.addPass(new RenderPass(this.three, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(VW, VH), 0.36, 0.55, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.keeperId = null; this._sig = ''; this.hot = []; this.hitMeshes = [];
    this.hoverId = null; this.selectedId = null;
    this.pointerU = 0.5; this.pointerV = 0.5; this._camX = 0; this._camY = 2.5;
    this._switchAt = 0; this._lastT = 0; this._frames = 0;
    this._size = { w: 0, h: 0, dpr: 0 };
    this.reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width)), h = Math.max(180, Math.round(rect.height));
    const dpr = Math.min(1.6, window.devicePixelRatio || 1);
    if (this._size.w !== w || this._size.h !== h || this._size.dpr !== dpr) {
      this._size = { w, h, dpr };
      this.webgl.setPixelRatio(dpr); this.webgl.setSize(w, h, false);
      this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
  }

  _buildWorld(keeperId) {
    disposeDeep(this.world); this.world.clear();
    this.refs = { glows: [], bubbles: null, fire: false };
    const look = LOOKS[keeperId] || LOOKS.stall, cfg = this.config, k = cfg.shops.list[keeperId] || { name: 'The Arcade', keeper: '' };
    this.three.background = new THREE.Color(look.bg);
    this.three.fog = new THREE.FogExp2(look.fog, look.fogD);
    this.webgl.toneMappingExposure = look.exposure;
    this.hemi.color.setHex(look.hemiSky); this.hemi.groundColor.setHex(look.hemiGround); this.hemi.intensity = look.hemiI;
    this.key.color.setHex(look.keyCol); this.key.intensity = look.keyI;
    this.rim.color.setHex(look.rimCol); this.rim.intensity = look.rimI;
    this.counterLight.color.setHex(look.keyCol); this.counterLight.intensity = keeperId === 'fence' ? 9 : 15;
    this.fireLight.intensity = 0;
    this.bloom.strength = look.bloomS; this.bloom.threshold = look.bloomT;

    addShell(this.world, look, keeperId === 'stall');
    addCounter(this.world, look, keeperId !== 'stall');
    // a raised shelf for busy counters (more than seven things on offer)
    this.riser = null;
    (THEMES[keeperId] || themeStall)(this.world, look, this.refs);
    addLamps(this.world, look, this.refs);
    addSign(this.world, k.name, k.keeper || 'The Arcade', look);
    const keeper = buildKeeper(keeperId); keeper.position.set(0, 0, -1.82); this.world.add(keeper); this.keeperModel = keeper;
    if (this.refs.fire) this.fireLight.position.set(-2.5, 1.7, -1.8);
    this._sig = '';
  }

  _buildItems(state, hots) {
    disposeDeep(this.itemLayer); this.itemLayer.clear(); this.hitMeshes = []; this.hot = [];
    const cfg = this.config, look = LOOKS[this.keeperId] || LOOKS.stall;
    // riser shelf only when needed by the layout
    if (this.riser) { this.world.remove(this.riser); disposeDeep(this.riser); this.riser = null; }
    const slots = slotLayout(hots.length);
    if (slots.some((s) => s.zone === 'back')) {
      const rg = new THREE.Group();
      const wood = std(look.counter, { roughness: 0.55, env: 0.6 }), dark = std(look.counterDark, { roughness: 0.75 });
      box(rg, 6.2, 0.08, 0.62, wood, 0, 1.8, -0.72);
      box(rg, 6.26, 0.03, 0.04, std(look.trim, { metalness: 0.8, roughness: 0.34, env: 1.0 }), 0, 1.755, -0.41);
      box(rg, 0.1, 0.34, 0.5, dark, -2.95, 1.58, -0.74); box(rg, 0.1, 0.34, 0.5, dark, 2.95, 1.58, -0.74);
      box(rg, 0.08, 0.32, 0.4, dark, 0, 1.6, -0.76);
      rg.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.world.add(rg); this.riser = rg;
    }
    hots.forEach((hs, i) => {
      const slot = slots[i]; if (!slot) return;
      const wrap = new THREE.Group(); wrap.position.set(slot.x, slot.y, slot.z);
      let model = null;
      try { model = this._buildModel(hs, state, cfg); } catch (err) { model = null; }
      if (!model) model = modelBottle({ ...hs, model: 'bottle' }, cfg);
      model.traverse((o) => { if (o.isMesh) { o.castShadow = o.castShadow !== false; o.receiveShadow = true; } });
      if (hs.model === 'plant') { wrap.add(model); } else { const inner = new THREE.Group(); inner.add(model); inner.scale.setScalar(slot.scale); wrap.add(inner); }
      this.itemLayer.add(wrap);

      // the tent-card price tag standing in front of the goods
      const tagW = slot.tagW || 0.86, tagH = tagW * (136 / 384);
      const tagTex = tagTexture(hs);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(tagW, tagH), new THREE.MeshBasicMaterial({ map: tagTex, toneMapped: false }));
      if (slot.zone === 'front') { tag.position.set(slot.x, slot.y + 0.02 + tagH * 0.5 + 0.015, 0.66); tag.rotation.x = -0.42; }
      else { tag.position.set(slot.x, slot.y + 0.15, -0.4); tag.rotation.x = -0.16; }
      tag.renderOrder = 2; this.itemLayer.add(tag);

      // invisible hit volume around the goods and their tag
      const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.72, tagW + 0.06), slot.zone === 'front' ? 1.06 : 0.98, slot.zone === 'front' ? 1.08 : 0.9), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(slot.x, slot.y + (slot.zone === 'front' ? 0.52 : 0.46), slot.zone === 'front' ? 0.33 : -0.46);
      hit.userData.hotId = hs.id; this.itemLayer.add(hit); this.hitMeshes.push(hit);

      this.hot.push({ ...hs, x: slot.x, y: slot.y, z: slot.z, zone: slot.zone, tagW, group: wrap, tag, hit, phase: i * 1.73, _sc: 1, _lift: 0 });
    });
  }

  _buildModel(hs, state, cfg) {
    if (hs.model && hs.model.indexOf('tool:') === 0) return modelTool(hs);
    switch (hs.model) {
      case 'bottle': case 'tonic': case 'spirit': case 'salts': case 'serum': case 'feed': return modelBottle(hs, cfg);
      case 'lamp': return modelLamp();
      case 'trap': return modelTrap();
      case 'coal': return modelCoal();
      case 'valve': return modelValve();
      case 'implant': return modelImplant(hs);
      case 'curio': return modelCurio(hs);
      case 'jar': return modelJar(hs);
      case 'cutting': return modelCutting();
      case 'scroll': return modelScroll();
      case 'card': return modelCard();
      case 'black_packet': return /^favour:/.test(hs.id) ? modelScroll() : modelPacket(hs, cfg);
      case 'packet': return modelPacket(hs, cfg);
      case 'plant': {
        const sc = buildScene(state, cfg, hs.bedIndex, { room: true });
        if (!sc.faces.length) return null;
        const grp = faceSceneToGroup(sc, { scale: 1, cast: true, receive: true });
        const scale = Math.min(0.6, 1.12 / Math.max(1.3, sc.topY || 1.8));
        grp.scale.setScalar(scale);
        return grp;
      }
      default: return modelBottle({ ...hs, model: 'bottle' }, cfg);
    }
  }

  ensure(state, keeperId) {
    if (keeperId !== this.keeperId) { this.keeperId = keeperId; this._buildWorld(keeperId); this._switchAt = performance.now(); this.hoverId = null; this.selectedId = null; }
    const hots = computeHotspots(state, this.config, keeperId);
    const sig = shopSignature(hots);
    if (sig !== this._sig) { this._sig = sig; this._buildItems(state, hots); if (this.hoverId && !this.hot.some((h) => h.id === this.hoverId)) this.hoverId = null; if (this.selectedId && !this.hot.some((h) => h.id === this.selectedId)) this.selectedId = null; }
    return this.hot;
  }

  pick(clientX, clientY) {
    if (!this.hitMeshes.length) return null;
    const rect = this.canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1, ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const hits = this.raycaster.intersectObjects(this.hitMeshes, false);
    for (const h of hits) { const id = h.object.userData.hotId, e = this.hot.find((x) => x.id === id); if (e) return e; }
    return null;
  }

  draw(state, keeperId, t) {
    if (!state || !this.canvas || !this.canvas.isConnected) return;
    this._resize();
    const now = Number.isFinite(t) ? t : performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0.001, now - (this._lastT || now))); this._lastT = now;
    this.ensure(state, keeperId);
    const look = LOOKS[keeperId] || LOOKS.stall;

    // camera: a gentle lean toward the pointer, and a short dolly-in when arriving at a new shop
    const arrive = this.reduced ? 1 : smooth(clamp01((now * 1000 - this._switchAt) / 560));
    // (A very slight lean only: the counter must stay steady under the pointer so goods never slip out from under a click.)
    const px = (this.pointerU - 0.5) * 2, py = (this.pointerV - 0.5) * 2;
    const goalX = px * 0.06, goalY = 2.5 - py * 0.04;
    const ease = this.reduced || this._frames === 0 ? 1 : 1 - Math.exp(-dt * 3.2);
    this._camX += (goalX - this._camX) * ease; this._camY += (goalY - this._camY) * ease;
    this.camera.position.set(this._camX, this._camY, 6.75 + (1 - arrive) * 1.5);
    this.camera.lookAt(0, 1.86, -0.2);
    this.camera.updateMatrixWorld();

    // keeper breathes and glances about
    const km = this.keeperModel;
    if (km && km.userData.body) { km.userData.body.position.y = Math.sin(now * 1.1) * 0.012; km.userData.head.rotation.y = Math.sin(now * 0.55) * 0.1; km.userData.head.rotation.x = Math.sin(now * 0.9 + 1) * 0.03; km.rotation.y = Math.sin(now * 0.4) * 0.04; }

    // goods: hovered / selected goods lift a little and grow; available ones breathe gently
    const hoverId = this.hoverId, selId = this.selectedId;
    for (const e of this.hot) {
      const active = e.id === hoverId || e.id === selId;
      const targetSc = active ? 1.075 : 1;
      e._sc += (targetSc - e._sc) * Math.min(1, dt * 12);
      e._lift += ((active ? 0.05 : 0) - e._lift) * Math.min(1, dt * 12);
      const bob = (e.model === 'plant' || e.model === 'card' || !e.enabled) ? 0 : Math.sin(now * 1.5 + e.phase) * 0.012;
      e.group.position.set(e.x, e.y + e._lift + bob, e.z);
      e.group.scale.setScalar(e._sc);
      e.group.rotation.y = active ? Math.sin(now * 2.2 + e.phase) * 0.06 : 0;
    }
    // hover ring under the active goods (brass when actionable, wine when not)
    const act = this.hot.find((h) => h.id === hoverId) || this.hot.find((h) => h.id === selId);
    if (act) {
      const sc = (act.zone === 'back' ? 0.74 : 0.9) * (act.model === 'plant' ? 1.0 : 1.0);
      this.ring.visible = true; this.ring.position.set(act.x, act.y + 0.012, act.z + 0.02); this.ring.scale.set(sc, sc, 1);
      this.ringMat.color.setHex(act.enabled ? 0xffd28a : 0xc06972);
      this.ringMat.opacity = (act.enabled ? 0.68 : 0.55) + 0.2 * Math.sin(now * 4.2);
    } else this.ring.visible = false;

    // lamps, forge and glimmer
    for (const g of this.refs.glows || []) { const f = 0.86 + 0.08 * Math.sin(now * 4.6 + g.phase) + 0.05 * Math.sin(now * 12.1 + g.phase * 2); g.sprite.material.opacity = g.base * f; }
    if (this.refs.fire) {
      const flick = 0.78 + 0.16 * Math.sin(now * 9.3) + 0.1 * Math.sin(now * 17.7 + 1.1) + 0.06 * Math.sin(now * 27.1);
      this.fireLight.intensity = 7.5 * flick; this.fireLight.color.setHex(0xff7a2a);
      if (this.refs.embers) this.refs.embers.material.opacity = 0.2 + 0.1 * flick;
    } else if (keeperId === 'fence' && this.refs.lantern) { const f = 0.84 + 0.09 * Math.sin(now * 5.1) + 0.05 * Math.sin(now * 13.7 + 1.2); this.refs.lantern.material.opacity = 0.55 * f; this.counterLight.intensity = 8 + 1.6 * f; }
    if (this.refs.bubbles) for (const b of this.refs.bubbles) { const ph = (now * b.speed + b.phase) % 1; b.mesh.position.y = 1.16 + ph * 1.42; b.mesh.material.opacity = 1; const s = 0.7 + Math.sin(ph * Math.PI) * 0.6; b.mesh.scale.setScalar(s); }
    if (this.refs.gear) this.refs.gear.rotation.z = now * 0.25;

    // dust motes drifting in the lamplight
    const d = this.dust, arr = d.pts.geometry.attributes.position.array;
    for (let i = 0; i < d.n; i++) { const i3 = i * 3; arr[i3] = d.base[i3] + Math.sin(now * 0.2 + d.ph[i]) * 0.35; arr[i3 + 1] = d.base[i3 + 1] + Math.sin(now * 0.33 + d.ph[i] * 1.7) * 0.18; arr[i3 + 2] = d.base[i3 + 2] + Math.cos(now * 0.16 + d.ph[i] * 0.7) * 0.22; }
    d.pts.geometry.attributes.position.needsUpdate = true; d.pts.material.opacity = keeperId === 'fence' ? 0.26 : 0.46;

    this._frames++;
    this.composer.render();
  }
}
