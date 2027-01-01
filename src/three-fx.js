// Shared Three.js helpers: environment reflections, PBR face meshes built from
// the procedural low-poly scene, and additive glow sprites.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

let _envTexture = null;
export function environmentTexture(renderer) {
  if (_envTexture) return _envTexture;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  _envTexture = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return _envTexture;
}

let _glowTexture = null;
export function glowTexture() {
  if (_glowTexture) return _glowTexture;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.28, 'rgba(255,255,255,0.62)');
  grd.addColorStop(0.62, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  _glowTexture = new THREE.CanvasTexture(c);
  return _glowTexture;
}

function linearColor(r, g, b) {
  return new THREE.Color(r / 255, g / 255, b / 255).convertSRGBToLinear();
}

// Convert a closeup3d Scene (triangle soup with per-face colour and glow data)
// into a Three.js Group of merged meshes and additive sprites. Geometries are
// merged into one base mesh + one additive glow mesh per plant for low draw calls.
export function faceSceneToGroup(scene, { scale = 1, cast = true, receive = true, roughness = 0.74, metalness = 0.08 } = {}) {
  const group = new THREE.Group();
  const disposables = [];
  const pos = [], nor = [], col = [], gpos = [], gnor = [], gcol = [];
  const c = new THREE.Color();
  for (const f of scene.faces) {
    const [a, b, cc] = f.p, n = f.n;
    const glow = (f.em || 0) >= 0.35;
    c.setRGB(f.c[0] / 255, f.c[1] / 255, f.c[2] / 255).convertSRGBToLinear();
    const P = glow ? gpos : pos, N = glow ? gnor : nor, C = glow ? gcol : col;
    const bright = glow ? 1.15 : 1;
    P.push(a[0], a[1], a[2], b[0], b[1], b[2], cc[0], cc[1], cc[2]);
    N.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    C.push(c.r * bright, c.g * bright, c.b * bright, c.r * bright, c.g * bright, c.b * bright, c.r * bright, c.g * bright, c.b * bright);
  }
  const makeMesh = (P, N, C, material, order = 0) => {
    if (!P.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = cast && order === 0; mesh.receiveShadow = receive && order === 0; mesh.renderOrder = order;
    disposables.push(geo, material);
    return mesh;
  };
  const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, side: THREE.DoubleSide, envMapIntensity: 0.85 });
  const base = makeMesh(pos, nor, col, baseMat, 0);
  if (base) group.add(base);
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const glow = makeMesh(gpos, gnor, gcol, glowMat, 4);
  if (glow) { glow.castShadow = false; glow.receiveShadow = false; group.add(glow); }
  for (const gl of scene.glows || []) {
    const mat = new THREE.SpriteMaterial({ map: glowTexture(), color: linearColor(gl.c[0], gl.c[1], gl.c[2]).multiplyScalar(1.2), blending: THREE.AdditiveBlending, transparent: true, opacity: Math.min(0.88, Math.max(0.06, gl.a * 1.3)), depthWrite: false, depthTest: false, toneMapped: false });
    const spr = new THREE.Sprite(mat);
    spr.position.set(gl.p[0], gl.p[1], gl.p[2]);
    spr.scale.setScalar(Math.max(0.16, gl.r * 1.9));
    spr.renderOrder = 6;
    group.add(spr);
    disposables.push(mat);
  }
  group.scale.setScalar(scale);
  group.userData.dispose = () => { for (const d of disposables) { if (d && typeof d.dispose === 'function') d.dispose(); } };
  return group;
}

export function disposeGroup(group) {
  if (!group) return;
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { if (m.userData && m.userData.shared) continue; m.dispose(); }
    }
  });
}

// soft round canvas texture used for floor contact shadows, lamp halos etc.
export function softDiscTexture(inner = 'rgba(0,0,0,0.72)', outer = 'rgba(0,0,0,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grd.addColorStop(0, inner); grd.addColorStop(0.55, inner.replace(/[\d.]+\)$/, '0.38)')); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
