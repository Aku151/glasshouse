import * as THREE from 'three';
import { DESK_POS } from './tool-logic.js';
export { DESK_POS, bottlePositions, toolSpecs, toolActionFor, performToolAction } from './tool-logic.js';

// ---------- procedural desk & tool models ----------
const M = {
  brass: () => new THREE.MeshStandardMaterial({ color: 0xc39a52, metalness: 0.9, roughness: 0.26, envMapIntensity: 1.15 }),
  brassDark: () => new THREE.MeshStandardMaterial({ color: 0x6c512b, metalness: 0.82, roughness: 0.38, envMapIntensity: 0.95 }),
  copper: () => new THREE.MeshStandardMaterial({ color: 0xb56b3d, metalness: 0.86, roughness: 0.3, envMapIntensity: 1.1 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0xb9bec2, metalness: 0.92, roughness: 0.24, envMapIntensity: 1.2 }),
  wood: () => new THREE.MeshStandardMaterial({ color: 0x6a4528, metalness: 0.05, roughness: 0.62, envMapIntensity: 0.45 }),
  leather: () => new THREE.MeshStandardMaterial({ color: 0x6e4a2d, metalness: 0.08, roughness: 0.64, envMapIntensity: 0.45 }),
  rubber: () => new THREE.MeshStandardMaterial({ color: 0x2b2824, metalness: 0.05, roughness: 0.82, envMapIntensity: 0.25 }),
  cloth: () => new THREE.MeshStandardMaterial({ color: 0xd9d2bd, metalness: 0.0, roughness: 0.9, transparent: true, opacity: 0.46, side: THREE.DoubleSide, depthWrite: false }),
};

function tube(pts, radius, mat, segments = 24) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 8, false), mat); m.castShadow = true; return m;
}
function lathe(profile, mat, seg = 28) {
  return new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat);
}

function makeWateringCan() {
  const g = new THREE.Group(), copper = M.copper(), brass = M.brass(), dark = M.brassDark();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.275, 0.38, 30), copper); body.position.y = 0.19; body.castShadow = true; g.add(body);
  const foot = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.024, 10, 36), dark); foot.rotation.x = Math.PI / 2; foot.position.y = 0.03; g.add(foot);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.026, 10, 36), brass); band.rotation.x = Math.PI / 2; band.position.y = 0.39; g.add(band);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.215, 0.035, 28), copper); lid.position.y = 0.415; g.add(lid);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 10), brass); knob.position.y = 0.47; g.add(knob);
  g.add(tube([[0.21, 0.14, 0], [0.42, 0.23, 0.03], [0.62, 0.4, 0.05], [0.79, 0.48, 0.08]], 0.038, copper, 28));
  const rose = new THREE.Group(); rose.position.set(0.82, 0.5, 0.085); rose.rotation.z = -0.78; rose.rotation.x = 0.12;
  const roseBody = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.15, 0.13, 24, 1), copper); rose.add(roseBody);
  const roseFace = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24), new THREE.MeshStandardMaterial({ color: 0x8a4d29, metalness: 0.8, roughness: 0.36, side: THREE.DoubleSide })); roseFace.rotation.x = -Math.PI / 2; roseFace.position.y = 0.067; rose.add(roseFace);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, rr = i === 0 ? 0 : 0.095; const dot = new THREE.Mesh(new THREE.CircleGeometry(0.013, 8), new THREE.MeshBasicMaterial({ color: 0x2a1a10 })); dot.rotation.x = -Math.PI / 2; dot.position.set(Math.cos(a) * rr, 0.07, Math.sin(a) * rr); rose.add(dot); }
  g.add(rose);
  // lid handle over the top
  const topHandle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.021, 10, 28, Math.PI), brass); topHandle.position.set(-0.02, 0.42, 0); topHandle.rotation.z = 0.12; g.add(topHandle);
  // rear carry handle
  const rear = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 10, 30, Math.PI * 1.05), dark); rear.position.set(-0.26, 0.23, 0); rear.rotation.x = Math.PI / 2; rear.rotation.z = -0.3; g.add(rear);
  return g;
}

function makeMister() {
  const g = new THREE.Group(), brass = M.brass(), steel = M.steel();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x2f6b59, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.82, envMapIntensity: 1.25, clearcoat: 0.6 });
  const liquid = new THREE.MeshStandardMaterial({ color: 0x5d9b7c, transparent: true, opacity: 0.72, roughness: 0.2, metalness: 0.1 });
  const prof = [[0.09, 0], [0.145, 0.02], [0.15, 0.4], [0.12, 0.46], [0.068, 0.5], [0.062, 0.56]];
  const body = lathe(prof, glass, 28); body.castShadow = true; g.add(body);
  const juice = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.13, 0.25, 24), liquid); juice.position.y = 0.15; g.add(juice);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.055, 20), brass); collar.position.y = 0.575; g.add(collar);
  const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.09, 20), brass); pump.position.y = 0.63; g.add(pump);
  const spout = tube([[0.04, 0.62, 0], [0.14, 0.67, 0], [0.24, 0.66, 0.02]], 0.022, steel, 12); g.add(spout);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.055, 14), brass); nozzle.position.set(0.255, 0.66, 0.02); nozzle.rotation.z = Math.PI / 2; g.add(nozzle);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 12), M.rubber()); bulb.scale.set(1.15, 0.85, 1); bulb.position.set(-0.15, 0.57, 0); g.add(bulb);
  g.add(tube([[-0.07, 0.58, 0], [-0.11, 0.6, 0], [-0.15, 0.57, 0]], 0.02, brass, 8));
  return g;
}

function makeShears() {
  const g = new THREE.Group(), steel = M.steel(), brass = M.brass(), dark = M.brassDark();
  for (const sgn of [-1, 1]) {
    const arm = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.022, 0.075), steel); blade.position.set(0.16, 0, 0.012 * sgn); blade.castShadow = true; arm.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.15, 4), steel); tip.rotation.z = -Math.PI / 2; tip.scale.y = 0.32; tip.position.set(0.545, 0, 0.012 * sgn); arm.add(tip);
    const tang = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.05), dark); tang.position.set(-0.27, 0, 0); arm.add(tang);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.03, 10, 28), dark); ring.rotation.x = Math.PI / 2; ring.scale.set(1.12, 1, 0.85); ring.position.set(-0.48, 0, 0.04 * sgn); arm.add(ring);
    arm.rotation.y = sgn * 0.2; g.add(arm);
  }
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.055, 16), brass); pivot.position.y = 0.025; g.add(pivot);
  const screw = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 8), brass); screw.position.y = 0.055; g.add(screw);
  return g;
}

function makeSeedPouch() {
  const g = new THREE.Group(), leather = M.leather(), brass = M.brass(), dark = M.brassDark();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), leather); body.scale.set(1.14, 0.82, 0.9); body.position.set(-0.08, 0.16, 0); body.castShadow = true; g.add(body);
  const flap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), M.leather()); flap.scale.set(1.16, 0.55, 0.92); flap.position.set(-0.08, 0.23, 0.01); flap.rotation.x = 0.16; g.add(flap);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.025, 8, 28, Math.PI), dark); strap.position.set(-0.08, 0.15, 0.02); strap.rotation.x = -0.15; strap.scale.set(1.06, 1.1, 1); g.add(strap);
  const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.035, 14), brass); clasp.position.set(-0.08, 0.16, 0.2); clasp.rotation.x = Math.PI / 2; g.add(clasp);
  // brass seed scoop
  const scoop = new THREE.Group(); scoop.position.set(0.28, 0.075, 0.06); scoop.rotation.y = 0.5;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.065, 0.11, 20, 1, true), brass); cup.material.side = THREE.DoubleSide; scoop.add(cup);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.22, 10), dark); handle.rotation.z = Math.PI / 2; handle.position.set(0.16, 0.01, 0); scoop.add(handle);
  g.add(scoop);
  // golden seeds spilling from the scoop
  const seedMat = new THREE.MeshStandardMaterial({ color: 0xe8c56a, metalness: 0.35, roughness: 0.35, emissive: 0x3a2a0c, emissiveIntensity: 0.5 });
  for (let i = 0; i < 5; i++) { const sd = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), seedMat); sd.scale.set(1.1, 0.85, 0.8); sd.position.set(0.23 + (i % 3) * 0.075, 0.04, 0.16 + (i % 2) * 0.07); g.add(sd); }
  return g;
}

function makeNet() {
  const g = new THREE.Group(), wood = M.wood(), brass = M.brass(), dark = M.brassDark();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.62, 14), wood); handle.rotation.z = Math.PI / 2; handle.position.set(-0.32, 0.065, 0); handle.castShadow = true; g.add(handle);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.1, 16), brass); ferrule.rotation.z = Math.PI / 2; ferrule.position.set(0.03, 0.065, 0); g.add(ferrule);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.024, 10, 40), brass); hoop.position.set(0.34, 0.13, 0); hoop.rotation.x = 1.12; hoop.rotation.z = 0.12; hoop.castShadow = true; g.add(hoop);
  const bag = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.55, 22, 1, true), M.cloth()); bag.position.set(0.45, 0.105, 0.1); bag.rotation.z = -Math.PI / 2 - 0.22; bag.rotation.x = 0.1; g.add(bag);
  // fine net rings give the gauze texture presence without a texture file
  for (let i = 1; i <= 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.25 * (1 - i * 0.2), 0.006, 6, 30), M.cloth()); r.position.copy(bag.position); r.position.x += i * 0.12; r.rotation.y = Math.PI / 2; r.rotation.z = -0.22; g.add(r); }
  return g;
}

function makeTrowel() {
  const g = new THREE.Group(), wood = M.wood(), brass = M.brass(), steel = M.steel();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.052, 0.38, 14), wood); handle.rotation.z = Math.PI / 2; handle.position.set(-0.28, 0.07, 0); handle.castShadow = true; g.add(handle);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.12, 16), brass); ferrule.rotation.z = Math.PI / 2; ferrule.position.set(-0.035, 0.07, 0); g.add(ferrule);
  const blade = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 10), steel); blade.scale.set(1.55, 0.11, 0.85); blade.position.set(0.33, 0.075, 0); blade.rotation.z = -0.08; blade.castShadow = true; g.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.162, 0.32, 16), steel); tip.scale.z = 0.85; tip.rotation.z = -Math.PI / 2; tip.position.set(0.63, 0.082, 0); g.add(tip);
  return g;
}

const BOTTLE_LOOK = {
  tonic_restorative: { liquid: [156, 56, 44], glass: [70, 36, 30], jar: false },
  tonic_superior: { liquid: [202, 116, 42], glass: [86, 58, 30], jar: false },
  nutrient_feed: { liquid: [118, 128, 66], glass: [54, 62, 34], jar: true },
  growth_serum: { liquid: [70, 154, 122], glass: [34, 72, 64], jar: false },
  ward_poultice: { liquid: [188, 186, 156], glass: [100, 98, 82], jar: true },
  show_lure: { liquid: [188, 88, 128], glass: [84, 40, 62], jar: false },
  sticky_trap: { liquid: [52, 42, 32], glass: [36, 30, 24], jar: false, card: true },
};
function makeCabinetItem(itemId) {
  const g = new THREE.Group(), look = BOTTLE_LOOK[itemId] || { liquid: [170, 130, 80], glass: [60, 50, 40] };
  const liq = new THREE.Color(look.liquid[0] / 255, look.liquid[1] / 255, look.liquid[2] / 255), gl = new THREE.Color(look.glass[0] / 255, look.glass[1] / 255, look.glass[2] / 255);
  if (look.card) {
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.24), new THREE.MeshStandardMaterial({ color: 0x221a14, metalness: 0.15, roughness: 0.42, envMapIntensity: 0.5 })); card.position.y = 0.02; card.rotation.y = 0.28; card.castShadow = true; g.add(card);
    const shine = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.012, 0.19), new THREE.MeshStandardMaterial({ color: 0x4a3828, metalness: 0.35, roughness: 0.2, emissive: 0x24160a, emissiveIntensity: 0.35 })); shine.position.y = 0.044; shine.rotation.y = 0.28; g.add(shine);
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.03, 0.085), M.brass()); tab.position.set(-0.11, 0.055, -0.09); tab.rotation.y = 0.28; g.add(tab);
    return g;
  }
  const jar = look.jar;
  const prof = jar
    ? [[0.065, 0], [0.17, 0.025], [0.176, 0.3], [0.156, 0.38], [0.14, 0.4], [0.14, 0.45], [0.116, 0.47]]
    : [[0.034, 0], [0.148, 0.024], [0.164, 0.06], [0.164, 0.31], [0.148, 0.4], [0.07, 0.48], [0.062, 0.62], [0.074, 0.67], [0.062, 0.74]];
  const glassMat = new THREE.MeshPhysicalMaterial({ color: gl, metalness: 0.15, roughness: 0.12, transparent: true, opacity: 0.82, envMapIntensity: 1.2, clearcoat: 0.5 });
  const body = lathe(prof, glassMat, 20); body.castShadow = true; body.scale.setScalar(0.95); g.add(body);
  const liquidProf = jar ? [[0.12, 0.04], [0.15, 0.06], [0.15, 0.27]] : [[0.10, 0.04], [0.138, 0.075], [0.138, 0.29], [0.10, 0.35]];
  const liquid = lathe(liquidProf, new THREE.MeshStandardMaterial({ color: liq, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.85, envMapIntensity: 0.7 }), 18); liquid.scale.setScalar(0.92); g.add(liquid);
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(jar ? 0.125 : 0.068, jar ? 0.135 : 0.07, 0.075, 18), M.wood()); cork.position.y = (jar ? 0.48 : 0.75) * 0.95; cork.scale.setScalar(0.92); g.add(cork);
  const label = new THREE.Mesh(new THREE.CylinderGeometry((jar ? 0.173 : 0.163) * 0.96, (jar ? 0.173 : 0.163) * 0.96, 0.11, 16, 1, true, -0.55, 1.1), new THREE.MeshStandardMaterial({ color: 0xe6d8b8, roughness: 0.8, metalness: 0.02, side: THREE.DoubleSide })); label.position.y = (jar ? 0.19 : 0.2) * 0.95; g.add(label);
  return g;
}

export function createToolModel(spec, config) {
  switch (spec.kind) {
    case 'water': return makeWateringCan();
    case 'mist': return makeMister();
    case 'cutting': return makeShears();
    case 'seed': return makeSeedPouch();
    case 'net': return makeNet();
    case 'clear': return makeTrowel();
    case 'item': return makeCabinetItem(spec.itemId);
    default: return new THREE.Group();
  }
}

// ---- the wooden work desk ----
function makeWoodTexture() {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const planks = 5, ph = H / planks;
  g.fillStyle = '#2a1a10'; g.fillRect(0, 0, W, H);
  const bases = ['#5a3922', '#654129', '#57351f', '#6d472d', '#5e3b24'];
  for (let i = 0; i < planks; i++) {
    const y0 = i * ph;
    const grd = g.createLinearGradient(0, y0, 0, y0 + ph); grd.addColorStop(0, bases[i]); grd.addColorStop(0.5, bases[(i + 2) % 5]); grd.addColorStop(1, bases[i]);
    g.fillStyle = grd; g.fillRect(0, y0 + 2, W, ph - 4);
    // long grain lines
    for (let k = 0; k < 46; k++) {
      const yy = y0 + 6 + rndLocal(i * 19 + k) * (ph - 12), amp = 2 + rndLocal(k + i * 7) * 5, phs = rndLocal(k * 3 + i) * 6.28;
      g.strokeStyle = `rgba(${k % 3 ? '20,10,5' : '186,142,98'},${0.06 + rndLocal(k + 79 + i) * 0.1})`; g.lineWidth = 0.8 + rndLocal(k + 41) * 1.4;
      g.beginPath(); for (let x = 0; x <= W; x += 20) { const y = yy + Math.sin(x * 0.014 + phs) * amp + Math.sin(x * 0.043 + phs * 2) * amp * 0.3; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke();
    }
    // occasional knot
    for (let k = 0; k < 2; k++) { const kx = rndLocal(i * 31 + k + 3) * W, ky = y0 + ph * (0.3 + rndLocal(i + k * 7) * 0.4); for (let r = 12; r > 0; r -= 3) { g.strokeStyle = `rgba(22,11,6,${0.25 - r * 0.014})`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(kx, ky, r * 1.7, r * 0.72, 0.1, 0, Math.PI * 2); g.stroke(); } }
    // plank gap
    g.fillStyle = 'rgba(10,6,4,0.9)'; g.fillRect(0, y0 - 2, W, 4); g.fillStyle = 'rgba(220,180,130,0.08)'; g.fillRect(0, y0 + 2, W, 1.5);
    // butt joints
    const jx = ((i * 317 + 140) % W); g.fillStyle = 'rgba(10,6,4,0.8)'; g.fillRect(jx, y0, 3, ph);
  }
  // sheen streaks
  for (let i = 0; i < 10; i++) { const x = rndLocal(i + 90) * W; const grd = g.createLinearGradient(x, 0, x + 120, 0); grd.addColorStop(0, 'rgba(255,220,170,0)'); grd.addColorStop(0.5, 'rgba(255,220,170,0.045)'); grd.addColorStop(1, 'rgba(255,220,170,0)'); g.fillStyle = grd; g.fillRect(x, 0, 120, H); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}
function rndLocal(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

// The desk sits in world space beneath the pot: a broad walnut work surface,
// a dark green leather blotter with a golden border, and a brass front lip.
export function createDeskGroup() {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.58, metalness: 0.05, envMapIntensity: 0.4, color: 0xd4ba99 });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 9.2), woodMat); top.rotation.x = -Math.PI / 2; top.position.set(0, -0.012, 0.55); top.receiveShadow = true; g.add(top);
  // front apron and brass lip
  const apron = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.5, 0.1), new THREE.MeshStandardMaterial({ color: 0x3b2516, roughness: 0.62, metalness: 0.08, envMapIntensity: 0.3 })); apron.position.set(0, -0.27, 3.3); g.add(apron);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.035, 0.12), M.brass()); lip.position.set(0, -0.012, 3.25); g.add(lip);
  // leather desk pad with rounded ends (ellipse) under the pot and rings
  const pad = new THREE.Mesh(new THREE.CircleGeometry(1, 72), new THREE.MeshStandardMaterial({ color: 0x12322b, roughness: 0.52, metalness: 0.1, envMapIntensity: 0.55 })); pad.scale.set(2.82, 1.66, 1); pad.rotation.x = -Math.PI / 2; pad.position.set(0, -0.004, 0.06); pad.receiveShadow = true; g.add(pad);
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x9c7a42, metalness: 0.75, roughness: 0.4, envMapIntensity: 0.7 });
  const edge = new THREE.Mesh(new THREE.TorusGeometry(1, 0.008, 6, 96), edgeMat); edge.scale.set(2.75, 1.6, 0.7); edge.rotation.x = -Math.PI / 2; edge.position.set(0, 0.003, 0.06); g.add(edge);
  return g;
}
