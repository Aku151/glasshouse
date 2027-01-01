// Three.js conservatory room. Same public interface as the painted Canvas 2D
// ConservatoryRenderer (constructor(canvas, config), draw(state, selected, t),
// bedAt(clientX, clientY)) so ui.js can swap it in and fall back if WebGL fails.
// The room is a 3D diorama: iron-and-glass apse, real potted plants built by
// the close-up model builders, a riveted boiler, lamps, weather and PBR lighting.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as R from './rules.js';
import { buildScene } from './closeup3d.js';
import { DESK_JUNK, createDeskJunkModel } from './closeup-tools.js';
import { environmentTexture, faceSceneToGroup, disposeGroup, glowTexture, softDiscTexture } from './three-fx.js';

const VW = 1120, VH = 640;
const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;

const WEATHER_LOOK = {
  fair: { key: 2.45, keyCol: 0xffdfb4, hemi: 0.56, fill: 0.5, rim: 1.4, fog: null, exposure: 1.05, dust: 0.34, rain: 0, snow: 0, fire: 1.0, lamp: 1.0 },
  heatwave: { key: 3.15, keyCol: 0xffb469, hemi: 0.64, fill: 0.42, rim: 1.9, fog: [0xa8602a, 0.011], exposure: 1.13, dust: 0.26, rain: 0, snow: 0, fire: 0.9, lamp: 0.85 },
  frost: { key: 1.95, keyCol: 0xd3e6ff, hemi: 0.52, fill: 0.72, rim: 1.15, fog: [0xb8cad7, 0.015], exposure: 1.0, dust: 0.2, rain: 0, snow: 1, fire: 1.15, lamp: 1.15 },
  storm: { key: 1.45, keyCol: 0x9fb7d4, hemi: 0.44, fill: 0.62, rim: 0.9, fog: [0x1a2029, 0.019], exposure: 0.94, dust: 0.12, rain: 1, snow: 0, fire: 1.25, lamp: 1.25 },
  fog: { key: 1.85, keyCol: 0xf0dcb8, hemi: 0.6, fill: 0.5, rim: 0.9, fog: [0xb8b096, 0.026], exposure: 0.98, dust: 0.18, rain: 0, snow: 0, fire: 1.0, lamp: 1.0 },
  smog: { key: 1.65, keyCol: 0xd7ad76, hemi: 0.48, fill: 0.42, rim: 0.8, fog: [0x6f6047, 0.03], exposure: 0.96, dust: 0.14, rain: 0, snow: 0, fire: 1.05, lamp: 0.8 },
  gale: { key: 1.9, keyCol: 0xbfd0dc, hemi: 0.52, fill: 0.6, rim: 1.3, fog: [0x80979d, 0.014], exposure: 0.98, dust: 0.62, rain: 0.4, snow: 0, fire: 1.1, lamp: 1.0 },
};

function rnd(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function rndLocal(i) { return rnd(i); }
function mixHex(a, b, t) {
  const A = parseInt(a.replace('#', ''), 16), B = parseInt(b.replace('#', ''), 16);
  const r = Math.round(lerp((A >> 16) & 255, (B >> 16) & 255, t)), g = Math.round(lerp((A >> 8) & 255, (B >> 8) & 255, t)), bl = Math.round(lerp(A & 255, B & 255, t));
  return `rgb(${r},${g},${bl})`;
}

// ---------- procedural textures ----------
function makeSkyTexture(weatherId, cfg) {
  const w = cfg.weather.types[weatherId] || {};
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const top = w.skyTop || '#27333a', low = w.skyLow || '#b78f56';
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, top); grd.addColorStop(0.58, mixHex(top, low, 0.55)); grd.addColorStop(1, low);
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const dark = weatherId === 'storm' || weatherId === 'smog' || weatherId === 'gale';
  // sun or moon
  const sx = weatherId === 'heatwave' ? 620 : 700, sy = weatherId === 'heatwave' ? 135 : 150, sr = weatherId === 'heatwave' ? 54 : 34;
  const sunCol = weatherId === 'heatwave' ? '255,190,96' : weatherId === 'frost' || weatherId === 'storm' ? '205,222,242' : '255,226,164';
  const halo = g.createRadialGradient(sx, sy, 0, sx, sy, sr * 5.5);
  halo.addColorStop(0, `rgba(${sunCol},${dark ? 0.24 : 0.62})`); halo.addColorStop(0.3, `rgba(${sunCol},${dark ? 0.1 : 0.25})`); halo.addColorStop(1, `rgba(${sunCol},0)`);
  g.fillStyle = halo; g.fillRect(sx - sr * 6, sy - sr * 6, sr * 12, sr * 12);
  g.fillStyle = `rgba(${sunCol},${dark ? 0.5 : 0.92})`; g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
  if (weatherId === 'fair' || weatherId === 'gale') { g.fillStyle = 'rgba(40,48,50,0.28)'; g.beginPath(); g.arc(sx - 20, sy - 6, sr * 0.86, 0, TAU); g.fill(); } // soft crescent eclipse
  // clouds: layered soft ellipses
  const clouds = weatherId === 'storm' ? 20 : weatherId === 'heatwave' ? 4 : weatherId === 'fair' ? 10 : weatherId === 'frost' ? 9 : 13;
  for (let i = 0; i < clouds; i++) {
    const cx = rnd(i + 1.3) * W, cy = 40 + rnd(i + 9.1) * 250, rx = 70 + rnd(i + 4.7) * 150, ry = 18 + rnd(i + 7.7) * 30;
    const col = weatherId === 'heatwave' ? '255,214,150' : weatherId === 'frost' ? '220,231,243' : '235,226,208';
    const alpha = weatherId === 'storm' ? 0.24 + rnd(i + 2) * 0.22 : weatherId === 'gale' ? 0.16 + rnd(i + 2) * 0.14 : 0.1 + rnd(i + 2) * 0.12;
    for (let k = 0; k < 4; k++) {
      const dx = (rnd(i * 7 + k) - 0.5) * rx * 1.2, dy = (rnd(i * 11 + k) - 0.5) * ry, r = ry * (1.2 + rnd(i * 3 + k) * 0.8);
      const cg = g.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, r * 2.4);
      cg.addColorStop(0, `rgba(${col},${alpha})`); cg.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = cg; g.save(); g.translate(cx + dx, cy + dy); g.scale(1, 0.38); g.translate(-(cx + dx), -(cy + dy)); g.beginPath(); g.arc(cx + dx, cy + dy, r * 2.4, 0, TAU); g.fill(); g.restore();
    }
  }
  // hazy horizon veil for fog/smog
  if (weatherId === 'fog' || weatherId === 'smog') { const vg = g.createLinearGradient(0, 220, 0, H); vg.addColorStop(0, 'rgba(200,190,160,0)'); vg.addColorStop(0.6, 'rgba(200,190,160,0.34)'); vg.addColorStop(1, 'rgba(190,180,150,0.16)'); g.fillStyle = vg; g.fillRect(0, 200, W, H - 200); }
  // distant hills in three receding silhouettes
  const layers = [[0.56, 0.55], [0.66, 0.72], [0.76, 0.86]];
  layers.forEach(([base, dk], li) => {
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) { const y = H * base + Math.sin(x * 0.007 + li * 2.4) * (22 - li * 4) + Math.sin(x * 0.021 + li) * 9; g.lineTo(x, y); }
    g.lineTo(W, H); g.closePath();
    const col = mixHex(low, '#0c0a09', dk);
    g.fillStyle = col; g.fill();
    if (weatherId === 'frost') { g.strokeStyle = 'rgba(225,236,245,0.35)'; g.lineWidth = 2; g.stroke(); }
  });
  // a few bare tree silhouettes on the nearest ridge
  for (let i = 0; i < 6; i++) {
    const tx = 90 + i * 165 + rnd(i + 5) * 60, baseY = H * 0.77, th = 34 + rnd(i + 1) * 34;
    g.strokeStyle = `rgba(10,8,7,${0.52 + rnd(i) * 0.25})`; g.lineWidth = 2.2; g.beginPath(); g.moveTo(tx, baseY); g.lineTo(tx + (rnd(i + 2) - 0.5) * 10, baseY - th); g.stroke();
    for (let b = 0; b < 4; b++) { g.lineWidth = 1.3; g.beginPath(); g.moveTo(tx, baseY - th * (0.45 + b * 0.13)); g.lineTo(tx + (rnd(i * 3 + b) - 0.5) * 42, baseY - th * (0.72 + b * 0.1)); g.stroke(); }
  }
  // light tint over everything for unity with UI
  g.fillStyle = 'rgba(18,13,9,0.10)'; g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTileTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.fillStyle = '#0d0b09'; g.fillRect(0, 0, S, S);
  const cols = ['#1e1915', '#231c17', '#191512', '#211a15', '#1b1612', '#261e18'];
  const n = 4, sz = S / n;
  for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) {
    const cx = (i + (j % 2 ? 0.5 : 0)) * sz, cy = j * sz * 0.5;
    g.fillStyle = cols[Math.abs(i * 3 + j * 5) % cols.length];
    g.beginPath(); g.moveTo(cx, cy - sz * 0.5); g.lineTo(cx + sz * 0.5, cy); g.lineTo(cx, cy + sz * 0.5); g.lineTo(cx - sz * 0.5, cy); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(7,5,4,0.9)'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = 'rgba(236,203,136,0.055)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, cy - sz * 0.5 + 2); g.lineTo(cx + sz * 0.5 - 2, cy); g.stroke();
  }
  for (let i = 0; i < 900; i++) { const x = rnd(i) * S, y = rnd(i + 50) * S, a = 0.012 + rnd(i + 99) * 0.018; g.fillStyle = i % 3 ? `rgba(235,210,170,${a})` : `rgba(0,0,0,${a * 1.3})`; g.fillRect(x, y, 1 + rnd(i + 2) * 2, 1 + rnd(i + 4) * 2); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(7, 4.5); tex.anisotropy = 4;
  return tex;
}

function makeDialTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const grd = g.createRadialGradient(110, 95, 10, 128, 128, 126); grd.addColorStop(0, '#f6ecd2'); grd.addColorStop(0.75, '#d9c39a'); grd.addColorStop(1, '#8c7449');
  g.fillStyle = grd; g.beginPath(); g.arc(128, 128, 122, 0, TAU); g.fill();
  g.strokeStyle = '#2a1f14'; g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 108, 0, TAU); g.stroke();
  for (let i = 0; i <= 20; i++) { const a = Math.PI * 0.82 + (i / 20) * Math.PI * 1.36; const r0 = i % 5 === 0 ? 82 : 92, r1 = 102; g.lineWidth = i % 5 === 0 ? 4 : 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); g.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1); g.stroke(); }
  g.fillStyle = '#3c2c1b'; g.font = 'bold 22px Georgia, serif'; g.textAlign = 'center'; g.fillText('STEAM', 128, 176);
  g.font = '13px Georgia, serif'; g.fillStyle = '#6a5335'; g.fillText('lbs / sq in', 128, 194);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

// ---------- static room construction ----------
function tube(points, radius, mat, segments = 24) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, segments, radius, 6, false);
  const m = new THREE.Mesh(geo, mat); m.castShadow = false; m.receiveShadow = false; return m;
}
function arcPoints(cx, cy, z, r, a0, a1, n = 40) { const p = []; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]); } return p; }


// ---------- aged worktables, junk, ornament and ivy ----------
const ACTIVE_TABLE_H = 0.6;
const BG_TABLES = [
  { x: -3.65, z: -1.5, topY: 1.26, s: 1.0 }, { x: -2.05, z: -1.62, topY: 1.42, s: 1.06 },
  { x: -0.35, z: -1.52, topY: 1.3, s: 0.98 }, { x: 1.35, z: -1.62, topY: 1.44, s: 1.08 },
  { x: -2.85, z: -2.62, topY: 2.02, s: 1.06 }, { x: -1.15, z: -2.68, topY: 2.16, s: 1.12 },
  { x: 0.55, z: -2.62, topY: 2.04, s: 1.04 }, { x: 2.25, z: -2.68, topY: 2.18, s: 1.1 },
];
const _oldWoodCache = new Map();
function oldWoodTexture(seed) {
  const variant = ((seed % 4) + 4) % 4;
  if (_oldWoodCache.has(variant)) return _oldWoodCache.get(variant);
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const planks = 4, ph = H / planks, bases = ['#493223', '#533927', '#422c1e', '#5a3d29'];
  g.fillStyle = '#1e140d'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph, grd = g.createLinearGradient(0, y0, 0, y0 + ph);
    const a = bases[(i + variant) % 4], b = bases[(i + variant + 2) % 4];
    grd.addColorStop(0, a); grd.addColorStop(0.5, b); grd.addColorStop(1, a); g.fillStyle = grd; g.fillRect(0, y0 + 2, W, ph - 4);
    for (let k = 0; k < 26; k++) { const yy = y0 + 6 + rndLocal(i * 19 + k + variant * 7) * (ph - 12), amp = 2 + rndLocal(k + i * 5 + variant) * 4; g.strokeStyle = 'rgba(' + (k % 3 ? '16,9,5' : '186,142,98') + ',' + (0.06 + rndLocal(k + i + 3) * 0.1) + ')'; g.lineWidth = 0.8 + rndLocal(k + 13) * 1.2; g.beginPath(); for (let x = 0; x <= W; x += 22) { const y = yy + Math.sin(x * 0.016 + k + variant) * amp; if (!x) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = 'rgba(8,5,3,0.9)'; g.fillRect(0, y0 - 2, W, 4); g.fillStyle = 'rgba(210,170,120,0.07)'; g.fillRect(0, y0 + 2, W, 1.2);
    g.fillStyle = 'rgba(8,5,3,0.8)'; g.fillRect((i * 173 + variant * 91 + 60) % W, y0, 3, ph);
  }
  for (let i = 0; i < 6; i++) { const x = rndLocal(i * 7 + 30 + variant) * W, y = rndLocal(i * 11 + 5 + variant) * H, r = 16 + rndLocal(i + 4) * 30; g.strokeStyle = 'rgba(22,12,7,0.36)'; g.lineWidth = 3; g.beginPath(); g.ellipse(x, y, r, r * 0.78, rndLocal(i) * 3, 0, Math.PI * 2); g.stroke(); }
  for (let i = 0; i < 30; i++) { const x = rndLocal(i * 3 + 70 + variant) * W, y = rndLocal(i * 5 + 20 + variant) * H, len = 14 + rndLocal(i + 2) * 80, ang = (rndLocal(i + 8) - 0.5) * 1.1; g.strokeStyle = i % 3 ? 'rgba(230,200,160,0.1)' : 'rgba(8,5,3,0.24)'; g.lineWidth = 0.8 + rndLocal(i + 9); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len * 0.5); g.stroke(); }
  const sc = g.createRadialGradient(variant % 2 ? 20 : W - 20, variant % 2 ? H - 10 : 10, 2, variant % 2 ? 20 : W - 20, variant % 2 ? H - 10 : 10, 120); sc.addColorStop(0, 'rgba(7,4,3,0.62)'); sc.addColorStop(1, 'rgba(7,4,3,0)'); g.fillStyle = sc; g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; _oldWoodCache.set(variant, tex); return tex;
}
function createOldWorkTable(width, depth, topY, seed) {
  const g = new THREE.Group();
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x3d291b, metalness: 0.06, roughness: 0.72, envMapIntensity: 0.35 });
  const woodTop = new THREE.MeshStandardMaterial({ map: oldWoodTexture(seed), color: 0x9f876b, metalness: 0.05, roughness: 0.74, envMapIntensity: 0.3 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xa88545, metalness: 0.82, roughness: 0.38, envMapIntensity: 0.8 });
  const th = 0.085, top = new THREE.Mesh(new THREE.BoxGeometry(width, th, depth), woodTop); top.position.set(0, topY - th / 2, 0); top.castShadow = true; top.receiveShadow = true; g.add(top);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, th * 0.55, 0.035), woodDark); edge.position.set(0, topY - th * 0.55, depth / 2 + 0.01); g.add(edge);
  const legH = Math.max(0.2, topY - th), legGeo = new THREE.CylinderGeometry(0.045, 0.06, legH, 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const leg = new THREE.Mesh(legGeo, woodDark); leg.position.set(sx * (width / 2 - 0.11), legH / 2, sz * (depth / 2 - 0.1)); leg.rotation.z = sx * (rndLocal(seed * 3 + sx + sz) - 0.5) * 0.045; leg.castShadow = true; g.add(leg); }
  const apronH = 0.1, apronY = topY - th - apronH / 2 - 0.005;
  for (const sz of [-1, 1]) { const ap = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, apronH, 0.04), woodDark); ap.position.set(0, apronY, sz * (depth / 2 - 0.09)); g.add(ap); }
  for (const sx of [-1, 1]) { const ap = new THREE.Mesh(new THREE.BoxGeometry(0.04, apronH, depth - 0.18), woodDark); ap.position.set(sx * (width / 2 - 0.09), apronY, 0); g.add(ap); }
  const drawer = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.52, width * 0.38), apronH + 0.012, 0.035), woodTop); drawer.position.set(-width * 0.16, apronY, depth / 2 - 0.065); g.add(drawer);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 8), brass); knob.position.set(-width * 0.16, apronY, depth / 2 - 0.02); g.add(knob);
  if (topY > 0.8) { const brace = new THREE.Mesh(new THREE.BoxGeometry(width - 0.24, 0.04, 0.04), woodDark); brace.position.set(0, Math.min(0.35, topY * 0.28), 0); g.add(brace); const brace2 = brace.clone(); brace2.rotation.y = Math.PI / 2; brace2.scale.z = depth / Math.max(0.3, width - 0.24); g.add(brace2); }
  return g;
}
function createTableClutter(variant) {
  const g = new THREE.Group();
  const terracotta = new THREE.MeshStandardMaterial({ color: 0xa55939, roughness: 0.86, metalness: 0.03, envMapIntensity: 0.3 });
  const dirt = new THREE.MeshStandardMaterial({ color: 0x3c2a1c, roughness: 0.96, metalness: 0.02, envMapIntensity: 0.2 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x4a311e, roughness: 0.78, metalness: 0.05 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xcfbf9b, roughness: 0.92, side: THREE.DoubleSide });
  const rust = new THREE.MeshStandardMaterial({ color: 0x7c4d2a, roughness: 0.6, metalness: 0.5 });
  const v = variant % 8;
  if (v === 0) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.24, 18, 1, true), terracotta); pot.material.side = THREE.DoubleSide; pot.position.set(-0.12, 0.14, 0); pot.rotation.z = 0.16; pot.castShadow = true; g.add(pot);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.024, 8, 24), terracotta); rim.rotation.x = Math.PI / 2; rim.position.set(-0.12, 0.26, 0); rim.rotation.z = 0.16; g.add(rim);
    const spill = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 8), dirt); spill.scale.set(1.3, 0.2, 0.9); spill.position.set(0.16, 0.022, 0.05); g.add(spill);
    for (let i = 0; i < 5; i++) { const sh = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.19, 3), terracotta); sh.scale.y = 0.22; sh.rotation.y = i * 1.2; sh.rotation.z = Math.PI / 2; sh.position.set(0.1 + i * 0.045, 0.028, -0.12 + (i % 2) * 0.12); g.add(sh); }
  } else if (v === 1) {
    for (let i = 0; i < 4; i++) { const bk = new THREE.Mesh(new THREE.BoxGeometry(0.42 - i * 0.03, 0.065, 0.3 - i * 0.02), new THREE.MeshStandardMaterial({ color: [0x4e2a26, 0x233f39, 0x483b23, 0x2e3247][i], roughness: 0.86 })); bk.position.set(-0.08 + (i % 2) * 0.035, 0.045 + i * 0.068, 0); bk.rotation.y = 0.15 * (i % 2 ? 1 : -1) + i * 0.04; bk.castShadow = true; g.add(bk); }
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.09, 14), new THREE.MeshStandardMaterial({ color: 0xd5c6a5, roughness: 0.4, metalness: 0.05 })); cup.position.set(0.28, 0.05, -0.06); g.add(cup);
  } else if (v === 2) {
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x35493c, roughness: 0.16, metalness: 0.1, transparent: true, opacity: 0.8, envMapIntensity: 1.0 });
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06 - i * 0.005, 0.075, 0.23 - (i % 2) * 0.05, 12), glassMat); b.position.set(-0.2 + i * 0.15, 0.12, (i % 2) * 0.1 - 0.05); b.rotation.y = i; b.castShadow = true; g.add(b); const nk = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.1, 10), glassMat); nk.position.set(b.position.x, b.position.y + 0.16, b.position.z); g.add(nk); const ck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 10), darkWood); ck.position.set(b.position.x, b.position.y + 0.23, b.position.z); g.add(ck); }
  } else if (v === 3) {
    const twine = new THREE.MeshStandardMaterial({ color: 0x9c8054, roughness: 0.92 });
    for (let i = 0; i < 4; i++) { const coil = new THREE.Mesh(new THREE.TorusGeometry(0.19 - i * 0.025, 0.035, 8, 28), twine); coil.rotation.x = Math.PI / 2 + i * 0.07; coil.position.set(-0.14, 0.045 + i * 0.045, 0); g.add(coil); }
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.4, 10), darkWood); handle.rotation.z = Math.PI / 2; handle.position.set(0.19, 0.06, 0.12); g.add(handle);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 4), rust); blade.scale.z = 0.28; blade.rotation.z = -Math.PI / 2; blade.position.set(0.48, 0.08, 0.12); g.add(blade);
  } else if (v === 4) {
    for (let i = 0; i < 3; i++) { const tray = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.055, 0.3), new THREE.MeshStandardMaterial({ color: i === 1 ? 0x5e4632 : 0x4e3827, roughness: 0.86 })); tray.position.set(-0.18 + i * 0.18, 0.035 + i * 0.055, 0.02 * (i - 1)); tray.rotation.y = 0.1 * i; tray.castShadow = true; g.add(tray); for (let k = 0; k < 3; k++) { const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.12, 6), new THREE.MeshStandardMaterial({ color: 0x6e5a3b, roughness: 0.9 })); stem.position.set(-0.29 + i * 0.18 + k * 0.08, 0.12 + i * 0.05, 0.02 * (i - 1) - 0.04 + k * 0.05); stem.rotation.z = (k - 1) * 0.35; g.add(stem); } }
  } else if (v === 5) {
    for (let i = 0; i < 3; i++) { const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.24 - i * 0.03, 0.2 - i * 0.03, 0.035, 20), terracotta); dish.position.set(-0.12 + i * 0.1, 0.03 + i * 0.045, 0); dish.rotation.z = (i - 1) * 0.13; dish.castShadow = true; g.add(dish); }
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x3a5a62, roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.7, envMapIntensity: 1.0, side: THREE.DoubleSide })); bowl.position.set(0.26, 0.12, 0.03); bowl.rotation.z = 0.5; g.add(bowl);
  } else if (v === 6) {
    const burlap = new THREE.MeshStandardMaterial({ color: 0x8b7753, roughness: 0.96, side: THREE.DoubleSide });
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), burlap); sack.scale.set(1.25, 0.62, 0.92); sack.position.set(-0.08, 0.15, 0); sack.castShadow = true; g.add(sack);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.2, 12, 1, true), burlap); neck.position.set(0.17, 0.33, 0); neck.rotation.z = -0.7; g.add(neck);
    const fold = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.28, 3, 2), burlap); fold.rotation.x = -Math.PI / 2 + 0.1; fold.rotation.z = 0.3; fold.position.set(0.18, 0.03, 0.13); g.add(fold);
  } else {
    const lantern = new THREE.Group(); lantern.position.set(-0.15, 0, 0); g.add(lantern);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.05, 14), rust); base.position.y = 0.03; lantern.add(base);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.22, 8, 1, true), new THREE.MeshPhysicalMaterial({ color: 0x5c6352, roughness: 0.2, metalness: 0.4, transparent: true, opacity: 0.45, side: THREE.DoubleSide })); cage.position.y = 0.17; lantern.add(cage);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.1, 14), darkWood); cap.position.y = 0.33; lantern.add(cap);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 18), rust); loop.position.y = 0.41; lantern.add(loop);
    for (let i = 0; i < 3; i++) { const tool = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.5, 8), rust); tool.rotation.z = Math.PI / 2 + (i - 1) * 0.16; tool.position.set(0.15, 0.045 + i * 0.025, -0.05 + i * 0.06); g.add(tool); }
  }
  return g;
}

function buildIvy(scene) {
  const curves = [
    [[-5.12, 0.15, -3.2], [-5.02, 0.9, -3.2], [-4.86, 1.7, -3.2], [-4.5, 2.5, -3.2], [-3.85, 3.3, -3.2], [-2.95, 4.1, -3.2], [-1.9, 4.68, -3.2], [-0.8, 4.98, -3.2]],
    [[-0.8, 4.98, -3.2], [0.3, 4.92, -3.2], [1.4, 4.52, -3.2], [2.4, 3.82, -3.2], [3.25, 3.0, -3.2], [4.0, 2.1, -3.22], [4.84, 1.25, -3.24], [5.14, 0.35, -3.24]],
    [[-3.55, 3.5, -3.18], [-3.28, 3.05, -3.18], [-2.95, 2.72, -3.18], [-2.58, 2.42, -3.18], [-2.35, 1.95, -3.18]],
    [[2.4, 3.82, -3.18], [2.08, 3.28, -3.18], [1.68, 2.94, -3.18], [1.36, 2.4, -3.18], [1.12, 1.94, -3.18]],
    [[-5.12, 0.3, -3.18], [-4.62, 0.42, -3.18], [-4.15, 0.75, -3.18], [-3.8, 1.2, -3.18], [-3.55, 1.62, -3.18]],
  ];
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0); leaf.bezierCurveTo(0.075, 0.045, 0.085, 0.13, 0.02, 0.19); leaf.bezierCurveTo(-0.03, 0.15, -0.08, 0.075, 0, 0);
  const geo = new THREE.ShapeGeometry(leaf, 5); geo.translate(0, -0.095, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.03, side: THREE.DoubleSide, envMapIntensity: 0.5, emissive: 0x071108, emissiveIntensity: 0.35 });
  const placements = [], perCurve = [];
  const green = [0x2e5a35, 0x3d7043, 0x25482e, 0x527f4a, 0x1d3b27, 0x6a974f, 0x36633c];
  curves.forEach((cp, ci) => {
    const curve = new THREE.CatmullRomCurve3(cp.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const n = ci < 2 ? 58 : 28, pts = curve.getSpacedPoints(n), arr = [];
    for (let k = 0; k <= n; k++) {
      const p = pts[k], tan = k < n ? pts[k + 1].clone().sub(p).normalize() : curve.getTangent(1);
      const r1 = rndLocal(ci * 1000 + k * 13), r2 = rndLocal(ci * 700 + k * 7 + 3), r3 = rndLocal(ci * 333 + k * 17 + 5);
      arr.push({ p: [p.x + (r1 - 0.5) * 0.34 - tan.y * 0.14, p.y + (r2 - 0.5) * 0.3 + tan.x * 0.06, p.z + 0.06 + r3 * 0.24], rot: [0.2 + (r1 - 0.5) * 1.1, (r2 - 0.5) * 1.25, Math.atan2(tan.y, tan.x) - Math.PI / 2 + (r3 - 0.5) * 1.7], s: 0.62 + r1 * 0.85, c: green[(k + ci * 2) % green.length] });
    }
    perCurve.push(arr);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.018, 5, false), new THREE.MeshStandardMaterial({ color: ci < 2 ? 0x3e2b1b : 0x3d5a35, roughness: 0.82, metalness: 0.03, envMapIntensity: 0.3 }));
    stem.position.z = 0.0; scene.add(stem);
  });
  // Interleave the vines so early growth shows leaves along every branch, not just the first one.
  for (let round = 0, left = true; left; round++) { left = false; for (const arr of perCurve) { if (round < arr.length) { placements.push(arr[round]); left = true; } } }
  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  placements.forEach((pl, i) => { dummy.position.set(pl.p[0], pl.p[1], pl.p[2]); dummy.rotation.set(pl.rot[0], pl.rot[1], pl.rot[2]); dummy.scale.setScalar(pl.s); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); col.setHex(pl.c).convertSRGBToLinear(); mesh.setColorAt(i, col); });
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = Math.max(8, Math.floor(placements.length * 0.22));
  scene.add(mesh);
  return { mesh, count: placements.length, shown: mesh.count };
}
export { ACTIVE_TABLE_H, BG_TABLES, createOldWorkTable, createTableClutter };

function buildRoomEnvironment(scene, config, refs) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x211c18, metalness: 0.82, roughness: 0.44, envMapIntensity: 0.7 });
  const ironWarm = new THREE.MeshStandardMaterial({ color: 0x3a2c1e, metalness: 0.78, roughness: 0.4, envMapIntensity: 0.9, emissive: 0x130b04, emissiveIntensity: 0.5 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb9914c, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.1 });
  const brassDark = new THREE.MeshStandardMaterial({ color: 0x6f562d, metalness: 0.85, roughness: 0.36, envMapIntensity: 0.9 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xb0a69b, metalness: 0.12, roughness: 0.52, envMapIntensity: 0.3, map: makeTileTexture() });
  const room = new THREE.Group(); scene.add(room); refs.room = room;

  // polished tiled floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(42, 26), stone);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 0); floor.receiveShadow = true; room.add(floor);
  // low panelled apse wall under the glass
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1a1f1b, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.55 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.9, 1.72, 0.34), wallMat); plinth.position.set(0, 0.86, -3.62); plinth.receiveShadow = true; plinth.castShadow = true; room.add(plinth);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.075, 0.48), brassDark); rail.position.set(0, 1.71, -3.58); room.add(rail);
  for (let i = -5; i <= 5; i++) {
    const px = i * 1.06;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.52, 0.06), i % 2 === 0 ? brassDark : ironWarm); post.position.set(px, 0.86, -3.43); room.add(post);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.2, 0.035), new THREE.MeshStandardMaterial({ color: 0x202a24, roughness: 0.55, metalness: 0.25, envMapIntensity: 0.55 }));
    if (i < 5) { panel.position.set(px + 0.53, 0.86, -3.445); room.add(panel); }
  }
  // base skirting reflectors on the floor line
  const dustcap = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.09, 0.1), brass); dustcap.position.set(0, 0.02, -3.43); room.add(dustcap);

  // iron-and-glass apse tracery
  const Z = -3.5, CY = 1.68, RAD = 4.86;
  room.add(tube(arcPoints(0, CY, Z, RAD, 0, Math.PI, 56), 0.075, iron, 64));
  room.add(tube(arcPoints(0, CY, Z, RAD - 0.95, 0.08, Math.PI - 0.08, 44), 0.038, ironWarm, 48));
  room.add(tube(arcPoints(0, CY, Z, RAD - 2.15, 0.14, Math.PI - 0.14, 36), 0.034, ironWarm, 40));
  room.add(tube(arcPoints(0, CY, Z, 1.9, 0.2, Math.PI - 0.2, 28), 0.032, ironWarm, 32));
  for (const sx of [-5.36, 5.36]) {
    const side = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, CY + 0.1, 12), iron); side.position.set(sx, (CY + 0.1) / 2, Z); side.castShadow = true; room.add(side);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), brassDark); cap.position.set(sx, CY + 0.05, Z); room.add(cap);
  }
  for (const x of [-4.05, -2.72, -1.36, 0, 1.36, 2.72, 4.05]) {
    const topY = CY + Math.sqrt(Math.max(0, RAD * RAD - x * x));
    room.add(tube([[x, CY, Z], [x, topY, Z]], x === 0 ? 0.04 : 0.032, x === 0 ? brassDark : iron, 8));
  }
  for (const y of [2.95, 4.1, 5.05]) { const hw = Math.sqrt(Math.max(0, RAD * RAD - (y - CY) * (y - CY))); if (hw > 0.4) room.add(tube([[-hw, y, Z], [hw, y, Z]], 0.03, iron, 2)); }
  // short gilded finials at the crown
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), brass); crown.position.set(0, CY + RAD, Z); room.add(crown);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.42, 12), brass); finial.position.set(0, CY + RAD + 0.27, Z); room.add(finial);

  // ---- Victorian ornament: sunburst tracery, stained glass fan, scrollwork, cresting and rosettes ----
  const polar = (r, a, z = Z + 0.02) => [Math.cos(a) * r, CY + Math.sin(a) * r, z];
  for (const a of [Math.PI * 0.25, Math.PI * 0.34, Math.PI * 0.42, Math.PI * 0.58, Math.PI * 0.66, Math.PI * 0.75]) room.add(tube([polar(1.95, a), polar(RAD - 0.06, a)], 0.026, ironWarm, 2));
  // stained-glass fan in the arch crown (translucent, faintly luminous panes between lead cames)
  const glassCols = [0xb56f24, 0x1f6b64, 0x6e2134, 0xb8832f, 0x1f6b64, 0x6e2134];
  for (let k = 0; k < 6; k++) {
    const a0 = Math.PI * (0.23 + k * 0.09) + 0.035, a1 = Math.PI * (0.23 + (k + 1) * 0.09) - 0.035;
    const pane = new THREE.Mesh(new THREE.RingGeometry(RAD - 0.9, RAD - 0.12, 20, 1, a0, a1 - a0), new THREE.MeshPhysicalMaterial({ color: glassCols[k], roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.4, emissive: glassCols[k], emissiveIntensity: 0.24, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.9 }));
    pane.position.z = Z + 0.035; room.add(pane);
    const lead = new THREE.Mesh(new THREE.TorusGeometry(RAD - 0.12, 0.022, 6, 26, a1 - a0), ironWarm); lead.rotation.z = a0; lead.position.z = Z + 0.045; room.add(lead);
    const lead2 = new THREE.Mesh(new THREE.TorusGeometry(RAD - 0.9, 0.022, 6, 26, a1 - a0), ironWarm); lead2.rotation.z = a0; lead2.position.z = Z + 0.045; room.add(lead2);
  }
  // brass cresting along the outer arch
  for (let k = 0; k <= 14; k++) {
    const a = Math.PI * (0.22 + k * 0.04), p = polar(RAD + 0.03, a, Z);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.26, 8), brass); spike.position.set(p[0], p[1] + 0.08, p[2]); spike.rotation.z = a - Math.PI / 2; room.add(spike);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), brass); bead.position.set(p[0], p[1], p[2]); room.add(bead);
  }
  // rosette bosses at the spring points
  for (const sx of [-1, 1]) {
    const ros = new THREE.Group(); ros.position.set(sx * 4.86, CY + 0.05, Z - 0.06); room.add(ros);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 24), brass); disc.rotation.x = Math.PI / 2; ros.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.03, 8, 28), brassDark); ros.add(ring);
    const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10), new THREE.MeshStandardMaterial({ color: 0x2d8f86, metalness: 0.45, roughness: 0.18, emissive: 0x11443e, emissiveIntensity: 0.7, envMapIntensity: 1.2 })); jewel.position.z = 0.04; ros.add(jewel);
  }
  // wrought-iron scrollwork climbing the spandrels
  const spiral = (cx, cy, sc, dir) => { const p = []; for (let k = 0; k <= 22; k++) { const t = k / 22, a = t * Math.PI * 2.4, r = sc * (1 - t * 0.82); p.push([cx + dir * Math.cos(a) * r, cy + Math.sin(a) * r, Z - 0.02]); } return p; };
  for (const [cx, cy, sc, dir] of [[-3.95, 2.05, 0.72, 1], [-3.62, 3.25, 0.58, -1], [3.95, 2.05, 0.72, -1], [3.62, 3.25, 0.58, 1], [-1.35, 4.85, 0.44, 1], [1.35, 4.85, 0.44, -1]]) room.add(tube(spiral(cx, cy, sc, dir), 0.034, brassDark, 36));
  // lower arcade filigree: small gilded arches along the wall top
  for (let k = -2; k <= 2; k++) { const cx = k * 1.95; room.add(tube(arcPoints(cx, 1.74, Z + 0.08, 0.42, 0, Math.PI, 12), 0.028, brassDark, 16)); const kn = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), brass); kn.position.set(cx, 1.77, Z + 0.1); room.add(kn); }

  // living ivy: stems climb the apse and leaves unfurl as days pass
  refs.ivy = buildIvy(scene);

  // ---- pendant lamps ----
  refs.lamps = [];
  const lampPositions = [[-3.95, 4.85, -0.95, 1.0], [2.55, 4.95, -1.25, 0.95], [-0.55, 5.15, -2.15, 0.75]];
  lampPositions.forEach(([lx, ly, lz, sc], idx) => {
    const g = new THREE.Group(); g.position.set(lx, ly, lz); room.add(g);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 7.3 - ly, 6), brassDark); rod.position.y = (7.3 - ly) / 2 + 0.17 * sc; g.add(rod);
    const shadeMat = new THREE.MeshStandardMaterial({ color: idx === 1 ? 0x24382f : 0x2d2a20, metalness: 0.7, roughness: 0.36, envMapIntensity: 0.9, side: THREE.DoubleSide });
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.36 * sc, 0.28 * sc, 24, 1, true), shadeMat); shade.position.y = 0.03; g.add(shade);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * sc, 0.09 * sc, 0.1 * sc, 16), brass); collar.position.y = 0.18 * sc; g.add(collar);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.105 * sc, 16, 12), bulbMat); bulb.position.y = -0.04; g.add(bulb);
    const sprMat = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.0, 0.72, 0.36), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
    const spr = new THREE.Sprite(sprMat); spr.position.y = -0.03; spr.scale.setScalar(1.12 * sc); g.add(spr);
    const light = new THREE.PointLight(0xffbd72, 10.5 * sc, 9, 1.8); light.position.y = -0.1; g.add(light);
    refs.lamps.push({ light, spr, bulbMat, base: 10.5 * sc, baseOp: 0.62, phase: idx * 2.1 });
  });

  // ---- boiler ----
  const boiler = new THREE.Group(); boiler.position.set(4.95, 0, -1.85); boiler.rotation.y = -0.27; boiler.scale.setScalar(1.08); room.add(boiler); refs.boiler = boiler;
  const steel = new THREE.MeshStandardMaterial({ color: 0x2c3439, metalness: 0.86, roughness: 0.34, envMapIntensity: 1.0 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x1b2024, metalness: 0.8, roughness: 0.42, envMapIntensity: 0.85 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 1.02), steelDark); base.position.y = 0.11; base.castShadow = true; base.receiveShadow = true; boiler.add(base);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.53, 0.56, 1.6, 40, 1), steel); body.position.y = 1.02; body.castShadow = true; body.receiveShadow = true; boiler.add(body);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.53, 32, 16, 0, TAU, 0, Math.PI / 2), steel); dome.scale.y = 0.62; dome.position.y = 1.82; dome.castShadow = true; boiler.add(dome);
  for (const y of [0.36, 0.92, 1.48]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.555, 0.028, 10, 56), brass); band.rotation.x = Math.PI / 2; band.position.y = y; boiler.add(band); }
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; for (const y of [0.66, 1.22]) { const rv = new THREE.Mesh(new THREE.SphereGeometry(0.033, 8, 6), brass); rv.position.set(Math.sin(a) * 0.553, y, Math.cos(a) * 0.553); boiler.add(rv); } }
  // firebox door & glow
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.1), brassDark); doorFrame.position.set(0, 0.56, 0.54); boiler.add(doorFrame);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.31, 0.06), steelDark); door.position.set(0, 0.56, 0.59); boiler.add(door);
  refs.fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a30, toneMapped: false });
  for (let i = 0; i < 4; i++) { const bar = new THREE.Mesh(new THREE.BoxGeometry(0.037, 0.27, 0.035), refs.fireMat); bar.position.set(-0.15 + i * 0.1, 0.56, 0.628); boiler.add(bar); }
  const fireSprMat = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.0, 0.42, 0.13), blending: THREE.AdditiveBlending, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false });
  refs.fireSpr = new THREE.Sprite(fireSprMat); refs.fireSpr.position.set(0, 0.56, 0.72); refs.fireSpr.scale.setScalar(1.25); boiler.add(refs.fireSpr);
  refs.fireLight = new THREE.PointLight(0xff7a2c, 9, 6.5, 1.9); refs.fireLight.position.set(0, 0.6, 1.0); boiler.add(refs.fireLight);
  // pressure gauge
  const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.185, 40), new THREE.MeshBasicMaterial({ map: makeDialTexture(), toneMapped: false })); gaugeFace.position.set(0, 1.38, 0.57); boiler.add(gaugeFace);
  const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 10, 48), brass); gaugeRim.position.set(0, 1.38, 0.585); boiler.add(gaugeRim);
  const needlePivot = new THREE.Group(); needlePivot.position.set(0, 1.38, 0.595); boiler.add(needlePivot);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.145, 0.012), new THREE.MeshBasicMaterial({ color: 0x1c120b, toneMapped: false })); needle.position.y = 0.058; needlePivot.add(needle);
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), brass); hub.position.z = 0.012; needlePivot.add(hub);
  refs.needle = needlePivot;
  // pipes and capper
  boiler.add(tube([[0.33, 1.95, 0], [0.45, 2.35, -0.25], [0.7, 2.58, -0.7], [1.4, 2.62, -1.0], [2.6, 2.62, -1.0]], 0.045, brass, 32));
  boiler.add(tube([[-0.35, 1.2, -0.2], [-0.62, 1.3, -0.3], [-0.7, 2.1, -0.5], [-0.95, 2.62, -0.9]], 0.036, brassDark, 24));
  boiler.add(tube([[0.22, 2.0, 0.1], [0.5, 2.4, 0.1], [0.85, 2.48, 0.0]], 0.028, brass, 20));
  const whistle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.16, 14), brass); whistle.position.set(0.88, 2.53, 0.0); boiler.add(whistle);
  for (const [x, y, z] of [[-0.4, 0.2, 0.44], [0.4, 0.2, 0.44]]) { const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 6), brassDark); bolt.position.set(x, y, z); boiler.add(bolt); }

  // long low brass instrument rail on the back wall for Victorian flavour
  const railBar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 0.08), brassDark); railBar.position.set(-2.55, 1.94, -3.35); room.add(railBar);
  for (const x of [-4.05, -2.55, -1.05]) { const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.06), brassDark); bracket.position.set(x, 1.83, -3.37); room.add(bracket); }
  // glass cloche and brass watering can silhouette on the left plinth top
  const cloche = new THREE.Group(); cloche.position.set(-4.45, 1.78, -3.2); room.add(cloche);
  const domeGlass = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 12, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xbfd4cf, transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0.1, envMapIntensity: 1.4 })); domeGlass.position.y = 0.0; cloche.add(domeGlass);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), brass); knob.position.y = 0.235; cloche.add(knob);
}

function buildParticleSystems(scene, refs) {
  // dust motes
  const N = 190, pos = new Float32Array(N * 3), phases = [];
  for (let i = 0; i < N; i++) { pos[i * 3] = (rnd(i) - 0.5) * 12; pos[i * 3 + 1] = 0.4 + rnd(i + 11) * 5.4; pos[i * 3 + 2] = -3.2 + rnd(i + 23) * 6.0; phases.push(rnd(i + 51) * TAU); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd28c, size: 0.038, map: glowTexture(), transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false }));
  scene.add(dust); refs.dust = dust; refs.dustBase = pos.slice(); refs.dustPhases = phases;
  // rain
  const RN = 650, rpos = new Float32Array(RN * 3), rsp = [];
  for (let i = 0; i < RN; i++) { rpos[i * 3] = (rnd(i + 2) - 0.5) * 13; rpos[i * 3 + 1] = rnd(i + 9) * 8; rpos[i * 3 + 2] = -3.8 + rnd(i + 17) * 7.2; rsp.push(5.5 + rnd(i + 31) * 4); }
  const rgeo = new THREE.BufferGeometry(); rgeo.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
  const rain = new THREE.Points(rgeo, new THREE.PointsMaterial({ color: 0xb8d5e6, size: 0.042, map: glowTexture(), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false })); rain.visible = false; scene.add(rain); refs.rain = rain; refs.rainSpeeds = rsp;
  // snow
  const SN = 420, spos = new Float32Array(SN * 3), sph = [];
  for (let i = 0; i < SN; i++) { spos[i * 3] = (rnd(i + 4) - 0.5) * 13; spos[i * 3 + 1] = rnd(i + 13) * 8; spos[i * 3 + 2] = -3.8 + rnd(i + 29) * 7.4; sph.push(rnd(i + 43) * TAU); }
  const sgeo = new THREE.BufferGeometry(); sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
  const snow = new THREE.Points(sgeo, new THREE.PointsMaterial({ color: 0xf2f7ff, size: 0.07, map: glowTexture(), transparent: true, opacity: 0.8, depthWrite: false, sizeAttenuation: true, toneMapped: false })); snow.visible = false; scene.add(snow); refs.snow = snow; refs.snowPhases = sph;
}

function bayLayout(n) {
  if (n <= 1) return [{ x: -1.55, z: -0.1, s: 0.94 }];
  if (n === 2) return [{ x: -2.35, z: -0.15, s: 0.88 }, { x: 0.82, z: -0.15, s: 0.88 }];
  if (n === 3) return [{ x: -3.05, z: -0.2, s: 0.78 }, { x: -0.85, z: -0.2, s: 0.78 }, { x: 1.35, z: -0.2, s: 0.78 }];
  if (n === 4) return [{ x: -3.35, z: -0.25, s: 0.7 }, { x: -1.36, z: -0.25, s: 0.7 }, { x: 0.62, z: -0.25, s: 0.7 }, { x: 2.6, z: -0.25, s: 0.7 }];
  const backXs = [-3.35, -1.38, 0.6, 2.58];
  const out = backXs.map((x) => ({ x, z: -0.7, s: 0.58 }));
  const m = n - 4;
  const frontXs = m === 1 ? [-1.5] : m === 2 ? [-2.35, 0.55] : m === 3 ? [-2.95, -0.35, 2.25] : [-3.3, -1.3, 0.7, 2.7];
  for (let i = 0; i < m; i++) out.push({ x: frontXs[i], z: 1.08, s: 0.52 });
  return out;
}

function roomBaySignature(state, config, i) {
  const p = state.beds[i] && state.beds[i].plant; if (!p) return 'empty';
  let glow = 0; for (const j of [i - 1, i + 1]) { const q = R.livingPlant(state.beds[j]); if (q && config.species[q.species].tags.includes('glow')) glow = 1; }
  return [p.species, p.id, p.growth.toFixed(2), Math.round(p.vigour), Math.round(p.severity), p.dead ? 1 : 0, Math.round(p.moisture), p.cultivar && p.cultivar.name, p.cultivar && p.cultivar.generation, glow].join('|');
}

export class ThreeRoomRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config;
    this.webgl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping; this.webgl.toneMappingExposure = 1.08;
    this.webgl.shadowMap.enabled = true; this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.setClearColor(0x0d0a08, 1);
    this.three = new THREE.Scene();
    this.three.environment = environmentTexture(this.webgl);
    this.camera = new THREE.PerspectiveCamera(39, VW / VH, 0.1, 90);
    this.camera.position.set(0, 3.62, 8.8); this.camera.lookAt(0, 1.95, -0.5);
    // Camera glide: wherever the visitor walks (a table, a workbench, the overview),
    // the camera eases toward that framing instead of cutting.
    this._camPos = new THREE.Vector3(0, 3.62, 8.8); this._camLook = new THREE.Vector3(0, 1.95, -0.5);
    this._frames = 0; this.focus = null; this._focusSig = 'overview'; this._hoverTable = null;
    this.tableSpots = [];

    this.key = new THREE.DirectionalLight(0xffdfb4, 3.0);
    this.key.position.set(-5.2, 8.4, 6.4); this.key.target.position.set(0, 1.6, -0.4);
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -7.2, right: 7.2, top: 7.2, bottom: -4.2, near: 0.5, far: 28 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.key.shadow.bias = -0.0005; this.key.shadow.normalBias = 0.03; this.key.shadow.radius = 4;
    this.three.add(this.key, this.key.target);
    this.fill = new THREE.DirectionalLight(0x88aacc, 0.62); this.fill.position.set(5.2, 4.2, 5.2); this.three.add(this.fill);
    this.rim = new THREE.DirectionalLight(0xffb066, 1.5); this.rim.position.set(1.8, 4.8, -5.2); this.three.add(this.rim);
    this.hemi = new THREE.HemisphereLight(0xffe4c0, 0x1a120c, 0.62); this.three.add(this.hemi);

    this.refs = {};
    buildRoomEnvironment(this.three, config, this.refs);
    buildParticleSystems(this.three, this.refs);

    // Aged tables: eight spare old tables on two rising rows behind the growing benches.
    // Every pickable group carries userData.roomHit so a true depth-tested ray can tell
    // which visible table (or foreground plant) lies under the pointer.
    this.clutterLayer = new THREE.Group(); this.three.add(this.clutterLayer);
    this.bgTableLayer = new THREE.Group(); this.three.add(this.bgTableLayer);
    this.activeTableLayer = new THREE.Group(); this.three.add(this.activeTableLayer);
    this._raycaster = new THREE.Raycaster();
    this.bgTables = BG_TABLES.map((t, i) => {
      const table = createOldWorkTable(1.42 * t.s, 0.84 * t.s, t.topY, i * 5 + 3); table.position.set(t.x, 0, t.z); table.rotation.y = (i % 2 ? 0.07 : -0.06);
      table.userData.roomHit = { kind: 'table', index: i }; this.bgTableLayer.add(table);
      const clutter = createTableClutter(i); clutter.scale.setScalar(t.s * 0.93); clutter.position.set(t.x, t.topY + 0.015, t.z + 0.03); clutter.rotation.y = (i % 2 ? -0.15 : 0.12);
      clutter.userData.roomHit = { kind: 'table', index: i }; this.clutterLayer.add(clutter);
      return { index: i, x: t.x, z: t.z, topY: t.topY, s: t.s, clutter };
    });
    this.activeTables = []; this.activeClutters = []; this._tableCount = -1;
    this.clutterSpots = []; this._ivyShown = -1;
    this.bayLayer = new THREE.Group(); this.three.add(this.bayLayer);
    this.bays = []; this.bedRects = [];
    // selected-bay highlight ring
    this.highlight = new THREE.Group(); this.three.add(this.highlight);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe2b56a, transparent: true, opacity: 0.68, toneMapped: false });
    this.highlightRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.023, 10, 96), ringMat); this.highlightRing.rotation.x = Math.PI / 2; this.highlightRing.position.y = 0.04; this.highlight.add(this.highlightRing);
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffbf60, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.highlightGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), glowMat); this.highlightGlow.rotation.x = -Math.PI / 2; this.highlightGlow.position.y = 0.03; this.highlight.add(this.highlightGlow);
    this.highlight.visible = false;

    // Walk-to-table markers: a thin brass ellipse over the framed table and a soft hover ring.
    const markMat = (opacity) => new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.focusMark = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 8, 72), markMat(0.6)); this.focusMark.rotation.x = -Math.PI / 2; this.focusMark.renderOrder = 3; this.focusMark.visible = false; this.three.add(this.focusMark);
    this.hoverMark = new THREE.Mesh(new THREE.TorusGeometry(1, 0.02, 8, 72), markMat(0.78)); this.hoverMark.rotation.x = -Math.PI / 2; this.hoverMark.renderOrder = 4; this.hoverMark.visible = false; this.three.add(this.hoverMark);
    this.focusLight = new THREE.PointLight(0xffd2a0, 0, 6, 2); this.focusLight.position.set(0, 3, 0); this.three.add(this.focusLight);

    // post-processing: bloom makes lamps, embers and glowing plants feel alive
    this.composer = new EffectComposer(this.webgl);
    this.composer.addPass(new RenderPass(this.three, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(VW, VH), 0.36, 0.55, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.skyCache = {}; this.weather = null;
    this._size = { w: 0, h: 0, dpr: 0 };
    this._lastT = 0; this._v = new THREE.Vector3();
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

  // ---------- walking the room: overview, an old worktable, or a growing workbench ----------
  setFocus(focus) {
    const sig = focus && focus.kind ? `${focus.kind}:${focus.index}` : 'overview';
    if (sig === this._focusSig) return;
    this._focusSig = sig;
    this.focus = focus && focus.kind ? { kind: focus.kind, index: focus.index } : null;
  }

  setHover(hover) {
    this._hoverTable = hover && hover.kind ? { kind: hover.kind, index: hover.index } : null;
  }

  _camGoal(focus, aspect) {
    // On tall or narrow screens, pull the camera back so the framed subject still fits.
    const narrow = Math.max(1, 1.55 / Math.max(0.45, aspect || 1.6));
    if (focus && focus.kind === 'table' && BG_TABLES[focus.index]) {
      const t = BG_TABLES[focus.index];
      const look = new THREE.Vector3(t.x * 0.88, t.topY + 0.02, t.z + 0.02);
      const side = Math.max(-0.85, Math.min(0.85, look.x * 0.14));
      // A fairly steep look down onto the worktop, so foreground pots and plants slide
      // out of the lower frame and the junk-strewn table fills the view.
      const off = new THREE.Vector3(side, 3.0, 2.1).multiplyScalar(Math.pow(narrow, 0.85));
      return { pos: look.clone().add(off), look };
    }
    if (focus && focus.kind === 'bay' && this.layout && this.layout[focus.index]) {
      const L = this.layout[focus.index];
      const look = new THREE.Vector3(L.x * 0.92, 1.42, L.z - 0.02);
      const side = Math.max(-0.8, Math.min(0.8, look.x * 0.17));
      const off = new THREE.Vector3(side, 2.35, 5.05).multiplyScalar(Math.pow(narrow, 0.8));
      return { pos: look.clone().add(off), look };
    }
    const look = new THREE.Vector3(0, 1.95, -0.5);
    const off = new THREE.Vector3(0, 1.67, 9.3);
    if (narrow > 1) { off.multiplyScalar(Math.pow(narrow, 0.7)); look.y += 0.25; look.z -= 0.35; }
    return { pos: look.clone().add(off), look };
  }

  _updateCamera(dt) {
    const goal = this._camGoal(this.focus, this.camera.aspect);
    const reduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const snap = this._frames === 0 || reduce;
    if (snap) { this._camPos.copy(goal.pos); this._camLook.copy(goal.look); }
    else { const k = 1 - Math.exp(-Math.min(0.05, Math.max(0.001, dt)) * 4.8); this._camPos.lerp(goal.pos, k); this._camLook.lerp(goal.look, k); }
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
    this.camera.updateMatrixWorld();
  }

  _placeTableMark(mesh, target, mul = 1) {
    if (!target) return false;
    if (target.kind === 'table') {
      const t = BG_TABLES[target.index]; if (!t) return false;
      mesh.position.set(t.x, t.topY + 0.018, t.z + 0.02);
      mesh.scale.set(0.78 * t.s * mul, 0.47 * t.s * mul, 1);
      return true;
    }
    if (target.kind === 'bay' && this.layout && this.layout[target.index]) {
      const L = this.layout[target.index], { w, d } = this._tableDims(target.index);
      mesh.position.set(L.x, ACTIVE_TABLE_H + 0.016, L.z);
      mesh.scale.set(w * 0.51 * mul, d * 0.51 * mul, 1);
      return true;
    }
    return false;
  }

  _updateTableMarkers(now) {
    if (this._placeTableMark(this.hoverMark, this._hoverTable)) {
      this.hoverMark.visible = true; this.hoverMark.material.opacity = 0.62 + 0.18 * Math.sin(now * 4.5);
    } else this.hoverMark.visible = false;
    let lightGoal = 0, lx = 0, ly = 3, lz = 0;
    if (this._placeTableMark(this.focusMark, this.focus, 1.025)) {
      this.focusMark.visible = true; this.focusMark.material.opacity = 0.48 + 0.15 * Math.sin(now * 2.4);
      if (this.focus.kind === 'table') { const t = BG_TABLES[this.focus.index]; lx = t.x; ly = t.topY + 1.3; lz = t.z + 0.9; lightGoal = 2.2; }
      else { const L = this.layout[this.focus.index]; lx = L.x; ly = 2.1; lz = L.z + 1.0; lightGoal = 2.1; }
    } else this.focusMark.visible = false;
    this.focusLight.position.set(lx, ly, lz);
    this.focusLight.intensity += (lightGoal - this.focusLight.intensity) * Math.min(1, 0.14);
  }

  _applyWeather(weatherId, cfg) {
    if (this.weather === weatherId) return;
    this.weather = weatherId;
    const look = WEATHER_LOOK[weatherId] || WEATHER_LOOK.fair;
    if (!this.skyCache[weatherId]) this.skyCache[weatherId] = makeSkyTexture(weatherId, cfg);
    this.three.background = this.skyCache[weatherId];
    this.key.intensity = look.key; this.key.color.setHex(look.keyCol);
    this.hemi.intensity = look.hemi; this.fill.intensity = look.fill; this.rim.intensity = look.rim;
    this.webgl.toneMappingExposure = look.exposure;
    if (look.fog) this.three.fog = new THREE.FogExp2(look.fog[0], look.fog[1]); else this.three.fog = null;
    if (this.refs.rain) this.refs.rain.visible = look.rain > 0.05;
    if (this.refs.snow) this.refs.snow.visible = look.snow > 0.05;
    if (this.refs.dust) this.refs.dust.material.opacity = Math.max(0.16, look.dust * 0.95);
    this.look = look;
  }

  _bayLayout(n) {
    const base = bayLayout(n);
    this.layout = base;
    this.bays.length = base.length;
    this._ensureActiveTables(n);
  }

  // Workbench size for bay i: never wider than the gap to the next bench on its row,
  // so the three- and four-bay layouts do not have old tables intersecting at the edges.
  _tableDims(i) {
    const L = this.layout[i], n = this.layout.length;
    let spacing = 99;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const M = this.layout[j];
      if (Math.abs(M.z - L.z) < 0.5) spacing = Math.min(spacing, Math.abs(M.x - L.x));
    }
    return { w: Math.min(3.05 * L.s, spacing * 0.92), d: 1.78 * L.s };
  }

  // Old workbenches under the growing pots, plus a little cleanable junk on each.
  _ensureActiveTables(n) {
    if (this._tableCount === n) return;
    this._tableCount = n;
    for (const t of this.activeTables) { this.activeTableLayer.remove(t); disposeGroup(t); }
    for (const c of this.activeClutters) { this.clutterLayer.remove(c); disposeGroup(c); }
    this.activeTables = []; this.activeClutters = [];
    for (let i = 0; i < n; i++) {
      const L = this.layout[i], { w, d } = this._tableDims(i);
      const table = createOldWorkTable(w, d, ACTIVE_TABLE_H, i * 3 + 11);
      table.position.set(L.x, 0, L.z); table.rotation.y = ((i % 3) - 1) * 0.018;
      table.userData.roomHit = { kind: 'bay', index: i };
      this.activeTableLayer.add(table); this.activeTables.push(table);
      const g = new THREE.Group(); g.position.set(L.x, ACTIVE_TABLE_H, L.z); g.userData.roomHit = { kind: 'bay', index: i };
      const j1 = createDeskJunkModel(0); j1.position.set(-(w / 2 - 0.36), 0.012, d / 2 - 0.25); j1.rotation.y = 0.7; j1.scale.setScalar(0.9 * L.s); g.add(j1);
      const j2 = createDeskJunkModel(2); j2.position.set(w / 2 - 0.4, 0.012, d / 2 - 0.25); j2.rotation.y = -0.55; j2.scale.setScalar(0.92 * L.s); g.add(j2);
      this.clutterLayer.add(g); this.activeClutters.push(g);
    }
  }

  _updateClutter(state) {
    const cleanedGroups = state.room && state.room.tables ? state.room.tables : [];
    for (const t of this.bgTables) t.clutter.visible = !cleanedGroups[t.index];
    const desks = (state.room && state.room.desks) || {};
    for (let i = 0; i < this.activeClutters.length; i++) {
      const flags = desks[i] || [];
      const anyLeft = DESK_JUNK.some((_, k) => !flags[k]);
      this.activeClutters[i].visible = anyLeft;
    }
  }

  _updateIvy(state) {
    const ivy = this.refs.ivy; if (!ivy) return;
    let growth = 0; for (const bed of state.beds) { const p = R.livingPlant(bed); if (p) growth += clamp01(p.growth / 100); }
    const progress = clamp01(0.24 + state.day * 0.03 + growth * 0.09);
    const show = Math.max(8, Math.floor(ivy.count * progress));
    if (show !== this._ivyShown) { ivy.mesh.count = show; this._ivyShown = show; }
  }

  _ensureBays(state, selected) {
    const s = state, cfg = this.config, n = s.beds.length;
    if (!this.layout || this.layout.length !== n) this._bayLayout(n);
    for (let i = 0; i < n; i++) {
      const L = this.layout[i], sig = roomBaySignature(s, cfg, i) + `|${L.x}|${L.z}|${L.s}`;
      let bay = this.bays[i];
      if (!bay || bay.sig !== sig) {
        if (bay && bay.group) { this.bayLayer.remove(bay.group); disposeGroup(bay.group); }
        const sc = buildScene(s, cfg, i, { room: true });
        const group = faceSceneToGroup(sc, { scale: L.s, cast: true, receive: true });
        group.position.set(L.x, ACTIVE_TABLE_H, L.z);
        group.userData.roomHit = { kind: 'bay', index: i };
        this.bayLayer.add(group);
        bay = { sig, group, height: ACTIVE_TABLE_H + Math.max(1.55, sc.topY) * L.s, x: L.x, z: L.z, s: L.s };
        this.bays[i] = bay;
      }
    }
    // selected highlight ring
    const sb = this.bays[selected];
    if (sb) {
      this.highlight.visible = true; this.highlight.position.set(sb.x, 0, sb.z);
      const rr = 1.56 * sb.s; this.highlightRing.scale.set(rr, rr, rr); this.highlightGlow.scale.set(rr * 0.82, rr * 0.82, 1);
    } else this.highlight.visible = false;
  }

  _updateWeatherFx(t, dt) {
    const refs = this.refs, look = this.look || WEATHER_LOOK.fair;
    // dust motes drift slowly; wind speed follows the weather
    if (refs.dust) {
      const arr = refs.dust.geometry.attributes.position.array, base = refs.dustBase, ph = refs.dustPhases, wind = look.dust * 2.2;
      for (let i = 0; i < ph.length; i++) {
        const i3 = i * 3;
        arr[i3] = base[i3] + Math.sin(t * 0.22 + ph[i]) * (0.3 + wind * 0.25) + (wind * 0.28) * Math.sin(t * 0.09 + i);
        arr[i3 + 1] = base[i3 + 1] + Math.sin(t * 0.35 + ph[i] * 1.7) * (0.16 + wind * 0.08);
        arr[i3 + 2] = base[i3 + 2] + Math.cos(t * 0.18 + ph[i] * 0.7) * 0.28;
      }
      refs.dust.geometry.attributes.position.needsUpdate = true;
    }
    // rain
    if (refs.rain && look.rain > 0.05) {
      const arr = refs.rain.geometry.attributes.position.array, sp = refs.rainSpeeds, wind = look.rain * 1.5;
      for (let i = 0; i < sp.length; i++) {
        const i3 = i * 3;
        arr[i3 + 1] -= sp[i] * dt; arr[i3] += wind * dt;
        if (arr[i3 + 1] < 0.02) { arr[i3 + 1] = 7.8 + rnd(i + Math.floor(t * 2)) * 1.2; arr[i3] = (rnd(i + 2) - 0.5) * 13; }
        if (arr[i3 + 2] > 3.8) arr[i3 + 2] = -3.5;
      }
      refs.rain.geometry.attributes.position.needsUpdate = true;
      refs.rain.material.opacity = 0.25 + look.rain * 0.34;
    }
    // snow
    if (refs.snow && look.snow > 0.05) {
      const arr = refs.snow.geometry.attributes.position.array, ph = refs.snowPhases;
      for (let i = 0; i < ph.length; i++) {
        const i3 = i * 3;
        arr[i3 + 1] -= (0.32 + rnd(i) * 0.3) * dt; arr[i3] += Math.sin(t * 0.7 + ph[i]) * 0.26 * dt; arr[i3 + 2] += Math.cos(t * 0.5 + ph[i]) * 0.1 * dt;
        if (arr[i3 + 1] < 0.04) { arr[i3 + 1] = 7.4 + rnd(i + 6) * 1.2; arr[i3] = (rnd(i + 4) - 0.5) * 13; arr[i3 + 2] = -3.6 + rnd(i + 29) * 7.2; }
      }
      refs.snow.geometry.attributes.position.needsUpdate = true;
      refs.snow.material.opacity = 0.5 + look.snow * 0.32;
    }
  }
  _updateBoiler(state, t) {
    const refs = this.refs, pressure = clamp01((state.boiler ? state.boiler.pressure : 52) / 100), coal = clamp01((state.boiler ? state.boiler.coal : 0) / 12);
    const flick = 0.86 + 0.1 * Math.sin(t * 9.1) + 0.06 * Math.sin(t * 17.3 + 1.2);
    if (refs.needle) refs.needle.rotation.z = lerp(2.15, -1.15, pressure);
    if (refs.fireMat) { const c = new THREE.Color(); c.setRGB(lerp(0.65, 1.0, 0.35 + pressure * 0.65), lerp(0.16, 0.48, pressure), lerp(0.04, 0.12, pressure)); refs.fireMat.color.copy(c).multiplyScalar(0.7 + 0.3 * flick); }
    if (refs.fireSpr) refs.fireSpr.material.opacity = (0.28 + pressure * 0.35 + coal * 0.08) * flick;
    if (refs.fireLight) refs.fireLight.intensity = (5.5 + pressure * 8.5 + coal * 2) * flick;
  }

  _computeBedRects() {
    const rects = [];
    for (let i = 0; i < this.bays.length; i++) {
      const b = this.bays[i]; if (!b) continue;
      const r = 1.22 * b.s, h = b.height, pad = 0.1;
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const x of [b.x - r, b.x + r]) for (const y of [0, h]) for (const z of [b.z - r, b.z + r + pad]) {
        this._v.set(x, y, z).project(this.camera);
        const px = (this._v.x * 0.5 + 0.5) * VW, py = (-this._v.y * 0.5 + 0.5) * VH;
        if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
      rects.push({ index: i, x: minX - 4, y: minY - 4, w: maxX - minX + 8, h: maxY - minY + 8 });
    }
    this.bedRects = rects;
  }

  bedAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * VW / rect.width, y = (clientY - rect.top) * VH / rect.height;
    for (let k = this.bedRects.length - 1; k >= 0; k--) { const r = this.bedRects[k]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.index; }
    return -1;
  }

  _computeClutterSpots() {
    const w = this._size.w, h = this._size.h; if (!w || !h) { this.clutterSpots = []; return; }
    const focal = (h / 2) / Math.tan((this.camera.fov * Math.PI) / 360);
    const proj = (x, y, z, r) => { this._v.set(x, y, z); const d = this._v.distanceTo(this.camera.position); this._v.project(this.camera); return { x: (this._v.x * 0.5 + 0.5) * w, y: (-this._v.y * 0.5 + 0.5) * h, px: Math.max(16, (r * focal) / Math.max(1, d)) }; };
    const spots = [];
    for (const t of this.bgTables) { if (!t.clutter.visible) continue; const p = proj(t.x, t.topY + 0.19, t.z + 0.05, 0.52 * t.s); spots.push({ kind: 'table', index: t.index, ...p }); }
    for (let i = 0; i < this.activeClutters.length; i++) {
      if (!this.activeClutters[i].visible) continue;
      const L = this.layout[i], { w: tw, d: td } = this._tableDims(i);
      for (const sx of [-1, 1]) { const p = proj(L.x + sx * (tw / 2 - 0.38), ACTIVE_TABLE_H + 0.2, L.z + td / 2 - 0.2, 0.4 * L.s); spots.push({ kind: 'bay', index: i, ...p }); }
    }
    this.clutterSpots = spots;
  }

  clutterAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect(), x = clientX - rect.left, y = clientY - rect.top;
    let best = null;
    for (const sp of this.clutterSpots) { const d = Math.hypot(x - sp.x, y - sp.y) / Math.max(12, sp.px); if (d <= 1.06 && (!best || d < best.d)) best = { ...sp, d }; }
    return best;
  }

  // Projected hit circles for the eight old tables and the growing workbenches, so a
  // click (or hover) anywhere on a table can walk the camera over to it.
  _computeTableSpots() {
    const w = this._size.w, h = this._size.h; if (!w || !h) { this.tableSpots = []; return; }
    const focal = (h / 2) / Math.tan((this.camera.fov * Math.PI) / 360);
    const proj = (x, y, z, r) => {
      this._v.set(x, y, z); const depth = this._v.distanceTo(this.camera.position); this._v.project(this.camera);
      return { x: (this._v.x * 0.5 + 0.5) * w, y: (-this._v.y * 0.5 + 0.5) * h, px: Math.max(16, (r * focal) / Math.max(1, depth)), depth, inFront: this._v.z < 1 };
    };
    const spots = [];
    for (const t of this.bgTables) { const p = proj(t.x, t.topY - 0.02, t.z + 0.05, 0.74 * t.s); if (p.inFront) spots.push({ kind: 'table', index: t.index, ...p }); }
    for (let i = 0; i < this.activeTables.length; i++) {
      const L = this.layout[i], { w: tw, d: td } = this._tableDims(i);
      const p = proj(L.x, ACTIVE_TABLE_H - 0.04, L.z + 0.05, Math.min(tw * 0.46, td * 0.7)); if (p.inFront) spots.push({ kind: 'bay', index: i, ...p });
    }
    this.tableSpots = spots;
  }

  tableAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect(), x = clientX - rect.left, y = clientY - rect.top;
    let best = null;
    for (const sp of this.tableSpots) {
      const d = Math.hypot(x - sp.x, y - sp.y) / Math.max(14, sp.px);
      if (d > 1) continue;
      if (!best || d < best.d - 0.02 || (Math.abs(d - best.d) <= 0.02 && sp.depth < best.depth)) best = { ...sp, d };
    }
    return best;
  }

  // Depth-tested pick against the real meshes. Returns the visible table or foreground
  // plant under the pointer, or null when the click lands on floor, wall or boiler.
  pickTable(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1, ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this._raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const roots = [this.bgTableLayer, this.activeTableLayer, this.bayLayer, this.clutterLayer].filter(Boolean);
    const hits = this._raycaster.intersectObjects(roots, true);
    for (const h of hits) {
      let o = h.object, hidden = false, tag = null;
      while (o) {
        if (o.visible === false) { hidden = true; break; }
        if (!tag && o.userData && o.userData.roomHit) tag = o.userData.roomHit;
        o = o.parent;
      }
      if (hidden || !tag) continue;
      return { kind: tag.kind, index: tag.index, distance: h.distance };
    }
    return null;
  }

  draw(state, selected, t, focus) {
    if (!state || !this.canvas || !this.canvas.isConnected) return;
    this._resize();
    this.setFocus(focus);
    const now = Number.isFinite(t) ? t : performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0.001, now - (this._lastT || now))); this._lastT = now;
    this._applyWeather(state.weather, this.config);
    this._ensureBays(state, selected);
    this._updateClutter(state);
    this._updateIvy(state);
    const look = this.look || WEATHER_LOOK.fair;
    this._updateBoiler(state, now);
    this._updateWeatherFx(now, dt);
    this._updateCamera(dt);

    // lamps breathe warm light; storm lightning briefly flashes
    const refs = this.refs;
    if (refs.lamps) refs.lamps.forEach((l) => {
      const f = 0.9 + 0.06 * Math.sin(now * 4.7 + l.phase) + 0.035 * Math.sin(now * 11.3 + l.phase * 2);
      l.light.intensity = l.base * look.lamp * f; l.spr.material.opacity = l.baseOp * look.lamp * f;
    });
    let lightning = 0;
    if (this.weather === 'storm') { const ph = now % 6.7; if (ph < 0.16) lightning = Math.sin(ph / 0.16 * Math.PI) * 2.6; else if (ph > 0.28 && ph < 0.38) lightning = Math.sin((ph - 0.28) / 0.1 * Math.PI) * 1.3; }
    this.hemi.intensity = look.hemi + lightning * 0.55; this.key.intensity = look.key + lightning;
    if (this.refs.boiler) this.refs.boiler.rotation.z = 0;
    // highlight ring pulse
    if (this.highlight.visible) { this.highlightRing.material.opacity = 0.56 + 0.18 * Math.sin(now * 2.6); this.highlightGlow.material.opacity = 0.095 + 0.04 * Math.sin(now * 2.6); }

    this._computeBedRects();
    this._computeClutterSpots();
    this._computeTableSpots();
    this._updateTableMarkers(now);
    this._frames++;
    this.composer.render();
  }
}
