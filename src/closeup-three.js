// Three.js implementation of the 3D close-up. It keeps the same small public
// interface as the Canvas 2D fallback in closeup3d.js (ensure, hotspots,
// projectedHotspots, pick, triggerFx, startClosing, draw, hoverId, targets),
// so the overlay in ui.js drives either renderer unchanged.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildScene, sceneSignature } from './closeup3d.js';
import { environmentTexture, faceSceneToGroup, disposeGroup, glowTexture, softDiscTexture } from './three-fx.js';
import { toolSpecs, toolActionFor, createToolModel, createDeskGroup, DESK_JUNK, createDeskJunkModel } from './closeup-tools.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function makeBackdropTexture() {
  const c = document.createElement('canvas'); c.width = 1536; c.height = 1024;
  const g = c.getContext('2d');
  const bg = g.createRadialGradient(768, 430, 30, 768, 520, 900);
  bg.addColorStop(0, '#40301f'); bg.addColorStop(0.42, '#241a11'); bg.addColorStop(1, '#0b0806');
  g.fillStyle = bg; g.fillRect(0, 0, 1536, 1024);
  // glasshouse rib shadows behind the stage
  g.save(); g.globalAlpha = 0.22; g.strokeStyle = '#c9a45c'; g.lineWidth = 3;
  const cx = 768, base = 960, archR = 690;
  for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(cx, base, archR * (0.62 + k * 0.16), Math.PI * 1.08, Math.PI * 1.92); g.stroke(); }
  g.globalAlpha = 0.12; g.lineWidth = 2;
  for (const k of [-2, -1, 1, 2]) { g.beginPath(); g.moveTo(cx + k * 170, 60); g.lineTo(cx + k * 92, base); g.stroke(); }
  g.restore();
  // warm pool of gaslight
  const halo = g.createRadialGradient(cx, 420, 20, cx, 440, 700);
  halo.addColorStop(0, 'rgba(214,170,96,0.24)'); halo.addColorStop(0.5, 'rgba(201,164,92,0.07)'); halo.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = halo; g.fillRect(0, 0, 1536, 1024);
  // a few broad soft gaslight bokeh pools, kept subtle
  for (let i = 0; i < 14; i++) {
    const x = 120 + ((i * 389) % 1300), y = 90 + ((i * 227) % 700), r = 46 + ((i * 53) % 110);
    const b = g.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, 'rgba(240,200,130,0.035)'); b.addColorStop(1, 'rgba(240,200,130,0)');
    g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ThreeCloseupRenderer {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config;
    this.webgl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.webgl.setClearColor(0x0d0a08, 1);
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.28;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;

    this.three = new THREE.Scene();
    this.background = makeBackdropTexture();
    this.three.background = this.background;
    this.three.environment = environmentTexture(this.webgl);
    this.camera = new THREE.PerspectiveCamera(37, 1, 0.1, 80);

    // lights: warm key with soft shadows, amber rim, cool fill, top hemisphere
    this.key = new THREE.DirectionalLight(0xffe8c8, 4.4);
    this.key.position.set(-3.6, 6.4, 5.2); this.key.target.position.set(0, 1.9, 0);
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.left = -4.5; this.key.shadow.camera.right = 4.5; this.key.shadow.camera.top = 5.5; this.key.shadow.camera.bottom = -2.5;
    this.key.shadow.camera.near = 0.5; this.key.shadow.camera.far = 20; this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.025; this.key.shadow.radius = 4;
    this.three.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xffc07a, 2.3); rim.position.set(2.4, 4.2, -4.6); this.three.add(rim);
    const fill = new THREE.DirectionalLight(0xa9c6e0, 1.15); fill.position.set(4.5, 2.6, 4.2); this.three.add(fill);
    this.three.add(new THREE.HemisphereLight(0xfff0d8, 0x4a3828, 1.0));
    const warm = new THREE.PointLight(0xffc27a, 9, 9, 1.6); warm.position.set(0.5, 2.6, 2.2); this.three.add(warm);

    this.root = new THREE.Group(); this.three.add(this.root); // rotates to turn the plant
    this.modelGroup = null;
    this.scene = null; this.lastSig = ''; this.bedIndex = -1;

    // Tool-desk mode: a world-fixed walnut workbench, bottle row and hand tools.
    this.toolMode = true; this.selectedTool = null; this.toolModels = new Map(); this.toolLayer = new THREE.Group(); this.three.add(this.toolLayer);
    this.pointerIn = false; this.pointerX = 0; this.pointerY = 0; this.heldAnim = null;
    this.deskGroup = createDeskGroup(); this.three.add(this.deskGroup);
    this.junkLayer = new THREE.Group(); this.three.add(this.junkLayer); // cleanable clutter on the old desk
    // held tools float in camera space at the pointer, lit by a small warm hand-light
    const handLight = new THREE.PointLight(0xffe2b4, 2.6, 3.2, 1.8); handLight.position.set(0.35, 0.45, 0.25); this.camera.add(handLight);
    this.three.add(this.camera);

    // floor: contact shadow + engraved brass ring (not rotated)
    const shadowMat = new THREE.MeshBasicMaterial({ map: softDiscTexture(), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 4.2), shadowMat);
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.006; this.three.add(shadow);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x8a6c3f, metalness: 0.8, roughness: 0.42, emissive: 0x1a1208, emissiveIntensity: 0.4 });
    for (const [rad, tube, op] of [[1.52, 0.011, 0.34], [1.86, 0.007, 0.2]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad, tube, 8, 96), ringMat.clone()); ring.material.transparent = true; ring.material.opacity = op;
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.012; this.three.add(ring);
    }

    // post-processing: ACES output + gentle bloom for gas glow and emissive petals
    this.composer = new EffectComposer(this.webgl);
    this.composer.addPass(new RenderPass(this.three, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1024, 768), 0.34, 0.55, 0.88);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // pointer state shared with ui.js
    this.yaw = 0; this.targetYaw = 0; this.pitch = 0.18; this.targetPitch = 0.18;
    // View controls: the plant sits on a turntable, the camera can be raised or lowered,
    // and the whole close-up can be zoomed in on the pot and leaves.
    this.zoom = 1; this.targetZoom = 1; this.zoomMin = 0.65; this.zoomMax = 1.6;
    this.yawLimit = Math.PI; this.pitchMin = -0.05; this.pitchMax = 0.68;
    this.spinYaw = 0; this.spinPitch = 0; this._lastNow = 0;
    this.openAt = performance.now(); this.closingAt = null;
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.projectedHotspots = []; this.hoverId = null; this.cssW = 1; this.cssH = 1;
    this._size = { w: 0, h: 0, dpr: 0 };
    this._hoverRing = null; this._fx = null; this._fxPoints = null;
    this._tmp = new THREE.Vector3();
  }

  get hotspots() { return this.scene ? this.scene.hotspots : []; }
  clampOrbit(yaw, pitch) {
    return {
      yaw: Math.max(-this.yawLimit, Math.min(this.yawLimit, yaw)),
      pitch: Math.max(this.pitchMin, Math.min(this.pitchMax, pitch)),
    };
  }
  orbitTo(yaw, pitch) { const o = this.clampOrbit(yaw, pitch); this.targetYaw = o.yaw; this.targetPitch = o.pitch; }
  nudgeOrbit(dYaw, dPitch) { this.spinYaw = 0; this.spinPitch = 0; this.orbitTo(this.targetYaw + dYaw, this.targetPitch + dPitch); }
  impulseOrbit(vYaw, vPitch) {
    if (this.reduced) return;
    this.spinYaw = Math.max(-3.4, Math.min(3.4, vYaw));
    this.spinPitch = Math.max(-1.4, Math.min(1.4, vPitch));
  }
  stopOrbit() { this.spinYaw = 0; this.spinPitch = 0; }
  clampZoom(z) { return Math.max(this.zoomMin, Math.min(this.zoomMax, z)); }
  setZoom(z) { this.targetZoom = this.clampZoom(z); return this.targetZoom; }
  zoomBy(f) { this.targetZoom = this.clampZoom(this.targetZoom * f); return this.targetZoom; }
  resetView() { this.targetYaw = 0; this.targetPitch = 0.18; this.targetZoom = 1; this.stopOrbit(); }
  startClosing() { if (!this.closingAt) this.closingAt = performance.now(); }

  // The tool-first hotspot set: desk tools (world-fixed) + targets on the
  // plant/pot/pests (which turn with the plant). Replaces the direct-action
  // hotspots from the procedural builder for this renderer only.
  _buildHotspots(state, bedIndex, sc) {
    const cfg = this.config, p = state.beds[bedIndex] && state.beds[bedIndex].plant; if (!p) return [];
    const specs = toolSpecs(state, cfg, bedIndex), out = [];
    for (const t of specs) {
      out.push({ id: `tool:${t.id}`, kind: 'tool', toolId: t.id, itemId: t.itemId, label: t.name, where: 'On the desk — click to pick up', enabled: t.enabled, reason: t.reason, anchor: t.anchor, r: t.r, priority: 12, frame: 'world', tool: t });
    }
    const cleaned = (state.room && state.room.desks && state.room.desks[bedIndex]) || [];
    DESK_JUNK.forEach((j, idx) => { if (!cleaned[idx]) out.push({ id: `junk:${idx}`, kind: 'junk', junkIndex: idx, label: j.name, where: 'Clutter on the desk — click to tidy away', enabled: true, priority: 11, anchor: [j.x, 0.1, j.z], r: j.r, frame: 'world' }); });
    const h = clamp01(p.growth / 100), size = 0.62 + 0.48 * Math.pow(h, 0.8);
    const baseY = 1.13;
    if (p.dead) {
      out.push({ id: 'target:husk', kind: 'target', target: 'husk', baseLabel: 'The dead husk', label: 'The dead husk', where: 'Pick up a tool from the desk first', enabled: false, priority: 10, anchor: [0, baseY + 0.85 * Math.max(0.55, size), 0.12], r: 0.8 * Math.max(0.55, size) + 0.1, frame: 'model' });
      return out;
    }
    const target = (suffix, obj) => out.push({ kind: 'target', where: 'Pick up a tool from the desk first', enabled: false, ...obj, id: `target:${suffix}` });
    target('pot', { target: 'pot', baseLabel: 'The pot and soil', label: 'The pot and soil', priority: 2, anchor: [0, 0.74, 0.95], r: 0.66, frame: 'model' });
    target('plant', { target: 'plant', baseLabel: 'The leaves', label: 'The leaves', priority: 3, anchor: [0, baseY + 1.05 * size, 0.2 * size], r: 0.56 * size + 0.22, frame: 'model' });
    const bloomY = baseY + (p.growth + 1e-9 >= 100 ? 2.24 : p.growth >= 60 ? 1.82 : 1.5) * size;
    target('bloom', { target: 'bloom', baseLabel: p.growth + 1e-9 >= 100 ? 'The blooms' : 'The growing tips', label: p.growth + 1e-9 >= 100 ? 'The blooms' : 'The growing tips', priority: 4, anchor: [0, bloomY, 0.08], r: 0.42 * size + 0.18, frame: 'model' });
    const anchorsBase = [[0.46, baseY + 1.06 * size, 0.4], [-0.43, baseY + 0.94 * size, 0.42], [0.08, baseY + 1.44 * size, 0.36], [-0.12, baseY + 0.68 * size, 0.46]];
    (p.pests || []).filter((x) => x.count > 0).forEach((pe, idx) => {
      const def = cfg.pests.list[pe.pestId], a = anchorsBase[idx % 4], label = `${def.name} cluster`;
      target(`pest:${pe.pestId}`, { target: 'pest', pestId: pe.pestId, baseLabel: label, label, priority: 8, anchor: [a[0], a[1] + 0.02, a[2] + 0.08], r: 0.24 * Math.max(0.8, size) + 0.06, frame: 'model' });
    });
    return out;
  }

  _rebuildToolModels(toolHotspots) {
    for (const m of this.toolModels.values()) {
      this.toolLayer.remove(m.desk); disposeGroup(m.desk);
      if (m.held.parent) m.held.parent.remove(m.held); disposeGroup(m.held);
    }
    this.toolModels.clear();
    for (const hs of toolHotspots) {
      const spec = hs.tool, pos = hs.anchor;
      const desk = createToolModel(spec, this.config);
      desk.position.set(pos[0], 0.0, pos[2]); desk.rotation.y = spec.rot || 0; desk.scale.setScalar(spec.scale || 1);
      this.toolLayer.add(desk);
      const inner = createToolModel(spec, this.config); inner.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(inner); const ctr = box.getCenter(new THREE.Vector3()); inner.position.sub(ctr);
      const wrap = new THREE.Group(); wrap.add(inner); wrap.visible = false; wrap.userData.baseScale = spec.kind === 'item' ? 0.28 : 0.25;
      wrap.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      const parts = { arms: [], bulb: null, rose: null };
      wrap.traverse((o) => { if (o.userData.role === 'arm') parts.arms.push({ mesh: o, sgn: o.userData.sgn }); else if (o.userData.role === 'bulb') parts.bulb = o; else if (o.userData.role === 'rose') parts.rose = o; });
      wrap.userData.parts = parts;
      this.camera.add(wrap);
      this.toolModels.set(spec.id, { desk, held: wrap, spec });
    }
  }

  triggerHeld(kind) { this.heldAnim = { kind, start: performance.now(), dur: kind === 'water' ? 1150 : kind === 'mist' ? 1000 : kind === 'net' ? 700 : 800 }; }

  ensure(state, bedIndex) {
    const sig = sceneSignature(state, this.config, bedIndex);
    if (sig !== this.lastSig || !this.scene || this.bedIndex !== bedIndex) {
      const sc = buildScene(state, this.config, bedIndex, { noProps: true });
      this.scene = sc; this.lastSig = sig; this.bedIndex = bedIndex;
      sc.hotspots = this._buildHotspots(state, bedIndex, sc);
      if (this.modelGroup) { this.root.remove(this.modelGroup); disposeGroup(this.modelGroup); this.modelGroup = null; }
      if (sc.faces.length) { this.modelGroup = faceSceneToGroup(sc, { cast: true, receive: true }); this.root.add(this.modelGroup); }
      this._rebuildToolModels(sc.hotspots.filter((h) => h.kind === 'tool'));
      this._rebuildJunk(state, bedIndex);
      if (this.selectedTool && !sc.hotspots.some((h) => h.kind === 'tool' && h.toolId === this.selectedTool)) this.selectedTool = null;
    }
    return this.scene;
  }

  _rebuildJunk(state, bedIndex) {
    for (const child of [...this.junkLayer.children]) { this.junkLayer.remove(child); disposeGroup(child); }
    const cleaned = (state.room && state.room.desks && state.room.desks[bedIndex]) || [];
    DESK_JUNK.forEach((j, idx) => { if (!cleaned[idx]) this.junkLayer.add(createDeskJunkModel(idx)); });
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (this.cssW ? this.cssW / rect.width : 1), y = (clientY - rect.top) * (this.cssH ? this.cssH / rect.height : 1);
    let best = null;
    for (const hs of this.projectedHotspots) {
      const raw = Math.hypot(x - hs.x, y - hs.y) / Math.max(12, hs.px);
      if (raw > 1.12) continue;
      const score = raw - (hs.priority || 0) * 0.004;
      if (!best || score < best.score) best = { ...hs, d: raw, score };
    }
    return best;
  }

  triggerFx(type, anchor, color) {
    const r = Math.sin((performance.now() || 1) * 12.9898) * 43758.5453;
    const parts = [], n = type === 'mist' ? 34 : type === 'water' ? 26 : 18;
    for (let i = 0; i < n; i++) {
      const rr = Math.abs(Math.sin((i + 1) * 127.1 + r * 311.7));
      parts.push({ a: rr * Math.PI * 2, off: (rr * 7.13) % 1, sp: 0.55 + ((rr * 3.7) % 1) * 0.7, dx: rr - 0.5, dz: ((rr * 13.7) % 1) - 0.5, sz: 0.6 + ((rr * 5.3) % 1) * 0.7 });
    }
    const dur = type === 'mist' ? 1900 : type === 'water' ? 1500 : 1250;
    this._fx = { type, anchor: anchor || [0, 1.4, 0.2], color: color || [150, 220, 225], start: performance.now(), dur, parts };
    if (!this._fxPoints) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(34 * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(34 * 3), 3));
      const mat = new THREE.PointsMaterial({ size: 0.1, map: glowTexture(), vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, alphaTest: 0.01, toneMapped: false });
      this._fxPoints = new THREE.Points(geo, mat); this._fxPoints.frustumCulled = false; this._fxPoints.renderOrder = 7; this._fxPoints.visible = false; this.root.add(this._fxPoints);
    }
  }

  _updateFx(now) {
    const fx = this._fx, pts = this._fxPoints; if (!pts) return;
    if (!fx) { pts.visible = false; return; }
    const age = (now - fx.start) / fx.dur;
    if (age >= 1) { this._fx = null; pts.visible = false; return; }
    pts.visible = true;
    const pos = pts.geometry.attributes.position.array, col = pts.geometry.attributes.color.array;
    const colLin = new THREE.Color(fx.color[0] / 255, fx.color[1] / 255, fx.color[2] / 255).convertSRGBToLinear();
    const n = fx.parts.length, base = fx.anchor;
    for (let i = 0; i < n; i++) {
      const p = fx.parts[i], tt = clamp01((age + p.off * 0.34) / 0.92);
      let x, y, z;
      if (fx.type === 'water') { x = base[0] + p.dx * 1.2; y = base[1] + 2.5 * (1 - tt) + 0.15; z = base[2] + p.dz * 0.8 + 0.25; }
      else if (fx.type === 'mist') { x = base[0] + Math.cos(p.a) * (0.25 + tt * 1.25) * p.sp; y = base[1] + 0.2 + tt * 0.8 + p.dz * 0.7; z = base[2] + Math.sin(p.a) * (0.25 + tt * 1.1) * p.sp + 0.2; }
      else { x = base[0] + p.dx * tt * 1.5; y = base[1] + Math.sin(tt * Math.PI) * 0.7 + tt * 0.14 + p.dz * 0.3 * tt; z = base[2] + p.dz * tt * 0.8 + 0.15; }
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      col[i * 3] = colLin.r; col[i * 3 + 1] = colLin.g; col[i * 3 + 2] = colLin.b;
    }
    pts.geometry.attributes.position.needsUpdate = true; pts.geometry.attributes.color.needsUpdate = true;
    pts.material.opacity = Math.max(0, 1 - age) * (fx.type === 'mist' ? 0.58 : 1.0);
    pts.material.size = (fx.type === 'mist' ? 0.27 : 0.13) * (0.8 + age * 0.55);
  }

  _updateHoverRing() {
    const stage = document.getElementById('closeup-stage'); if (!stage) return;
    if (!this._hoverRing || !this._hoverRing.isConnected) {
      let d = document.getElementById('closeup-hover-ring');
      if (!d) { d = document.createElement('div'); d.id = 'closeup-hover-ring'; d.className = 'closeup-hover-ring'; d.style.display = 'none'; stage.appendChild(d); }
      this._hoverRing = d;
    }
    const hs = this.projectedHotspots.find((h) => h.id === this.hoverId);
    if (!hs) { this._hoverRing.style.display = 'none'; return; }
    const size = Math.max(38, hs.px * 1.92);
    this._hoverRing.style.display = 'block'; this._hoverRing.style.left = `${hs.x}px`; this._hoverRing.style.top = `${hs.y}px`;
    this._hoverRing.style.width = this._hoverRing.style.height = `${size}px`;
    this._hoverRing.classList.toggle('off', !hs.enabled);
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width)), h = Math.max(240, Math.round(rect.height));
    const dpr = Math.min(1.75, window.devicePixelRatio || 1);
    if (this._size.w !== w || this._size.h !== h || this._size.dpr !== dpr) {
      this._size = { w, h, dpr };
      this.cssW = w; this.cssH = h;
      this.webgl.setPixelRatio(dpr); this.webgl.setSize(w, h, false);
      this.composer.setPixelRatio(dpr); this.composer.setSize(w, h);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
  }

  draw(state, bedIndex, now, closing) {
    if (!this.canvas || !this.canvas.isConnected) return;
    this._resize();
    if (closing) { if (!this.closingAt) this.closingAt = now; } else this.closingAt = null;
    // Coasting after a flick of the drag, then ease the turntable and camera toward their targets.
    const vdt = Math.min(0.05, Math.max(0.001, (now - (this._lastNow || now)) / 1000)); this._lastNow = now;
    if (!this.reduced && (Math.abs(this.spinYaw) > 0.004 || Math.abs(this.spinPitch) > 0.004)) {
      this.targetYaw = Math.max(-this.yawLimit, Math.min(this.yawLimit, this.targetYaw + this.spinYaw * vdt));
      this.targetPitch = Math.max(this.pitchMin, Math.min(this.pitchMax, this.targetPitch + this.spinPitch * vdt));
      const decay = Math.exp(-vdt * 4.4); this.spinYaw *= decay; this.spinPitch *= decay;
      if (Math.abs(this.targetYaw) >= this.yawLimit) this.spinYaw = 0;
      if (this.targetPitch <= this.pitchMin || this.targetPitch >= this.pitchMax) this.spinPitch = 0;
    } else { this.spinYaw = 0; this.spinPitch = 0; }
    this.yaw += (this.targetYaw - this.yaw) * 0.18;
    this.pitch += (this.targetPitch - this.pitch) * 0.16;
    this.zoom += (this.targetZoom - this.zoom) * 0.16;
    const sc = this.ensure(state, bedIndex);
    if (!sc.faces.length) return;
    this.root.rotation.y = this.yaw;

    // camera: object-per-turn on root, camera raised by pitch. The distance is
    // pulled back a little more than before so the whole tool desk is in view.
    const openT = this.reduced ? 1 : easeOut(clamp01((now - this.openAt) / 680));
    const fitDist = (5.45 + clamp01((sc.topY - 1.3) * 0.45) * 1.55) * 1.36;
    const finalDist = fitDist / Math.max(0.3, this.zoom);
    let dist = THREE.MathUtils.lerp(14.2, finalDist, openT);
    if (closing) { const ct = clamp01((now - this.closingAt) / (this.reduced ? 40 : 390)); dist = THREE.MathUtils.lerp(finalDist, 14.2, smooth(ct)); }
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.camera.position.set(0, sc.centerY + sp * dist, cp * dist);
    this.camera.lookAt(0, sc.centerY, 0);
    this.camera.updateMatrixWorld();

    this._updateFx(now);

    // project anchors & radii to CSS pixels with the live camera
    const w = this.cssW, h = this.cssH, focalPx = (h / 2) / Math.tan((this.camera.fov * Math.PI) / 360);
    const projected = [], selected = this.selectedTool || null;
    for (const hs of sc.hotspots) {
      if (hs.kind === 'tool' && hs.toolId === selected) continue; // the held tool is no longer on the desk
      const v = this._tmp.set(hs.anchor[0], hs.anchor[1], hs.anchor[2]);
      if (hs.frame !== 'world') v.applyAxisAngle(Y_AXIS, this.yaw);
      const vv = v.clone(), d = vv.distanceTo(this.camera.position);
      vv.project(this.camera);
      if (vv.z < -1 || vv.z > 1) continue;
      let label = hs.label, where = hs.where, enabled = hs.enabled, reason = hs.reason || '';
      if (hs.kind === 'target') {
        // A target only becomes an action when a compatible tool is in hand.
        if (!selected) { label = hs.baseLabel; where = 'Pick up a tool from the desk first'; enabled = false; reason = 'Click a tool on the desk to pick it up first.'; }
        else {
          const toolHs = sc.hotspots.find((x) => x.kind === 'tool' && x.toolId === selected);
          if (toolHs) {
            const act = toolActionFor(toolHs.tool, hs, state, this.config, bedIndex);
            if (act.ok) { label = act.label; where = `${hs.baseLabel} · ${toolHs.tool.name}`; enabled = true; reason = ''; }
            else { label = hs.baseLabel; where = `${toolHs.tool.name} will not do here`; enabled = false; reason = act.reason || 'That tool will not work here.'; }
          }
        }
      }
      projected.push({ id: hs.id, kind: hs.kind, toolId: hs.toolId, itemId: hs.itemId, pestId: hs.pestId || null, junkIndex: hs.junkIndex, target: hs.target || null, frame: hs.frame || 'model', anchor: hs.anchor, label, where, enabled, reason, priority: hs.priority, x: (vv.x * 0.5 + 0.5) * w, y: (-vv.y * 0.5 + 0.5) * h, px: Math.max(14, (hs.r * focalPx) / Math.max(1, d)) });
    }
    this.projectedHotspots = projected.sort((a, b) => b.priority - a.priority);
    this._updateHoverRing();

    // the picked-up tool floats in hand beside the floating glove
    const selModel = selected ? this.toolModels.get(selected) : null;
    for (const [id, m] of this.toolModels) { m.desk.visible = !(selModel && id === selected); m.held.visible = false; }
    if (selModel && this.pointerIn) {
      const d = 2.25, halfH = Math.tan((this.camera.fov * Math.PI) / 360) * d, halfW = halfH * this.camera.aspect;
      let x = ((this.pointerX / w) * 2 - 1) * halfW + 0.055, y = -((this.pointerY / h) * 2 - 1) * halfH - 0.085;
      selModel.held.position.set(x, y, -d); selModel.held.visible = true;
      let rx = 0.16, ry = -0.48, rz = 0.18, scale = selModel.held.userData.baseScale;
      let animKind = null, tt = 0, wig = 0;
      if (this.heldAnim) {
        animKind = this.heldAnim.kind; tt = clamp01((now - this.heldAnim.start) / this.heldAnim.dur); wig = Math.sin(tt * Math.PI);
        if (tt >= 1) { this.heldAnim = null; animKind = null; }
      }
      // Pour by tipping the spout (+x) DOWN through a clockwise tilt; the can lifts a little and
      // leans over the pot instead of waving its spout in the air.
      if (animKind === 'water') { const pour = Math.sin(Math.min(1, tt * 1.15) * Math.PI); rz -= pour * 1.3; rx -= pour * 0.14; x -= pour * 0.1; y += pour * 0.02; }
      else if (animKind === 'mist') { rx -= wig * 0.22; x -= wig * 0.08; y += wig * 0.02; scale *= 1 - 0.035 * Math.sin(tt * Math.PI * 6); }
      else if (animKind === 'cutting') { rz -= wig * 0.18; ry += wig * 0.5; x += wig * 0.09; y -= wig * 0.05; }
      else if (animKind === 'seed') { rz -= wig * 0.85; rx += wig * 0.2; x += wig * 0.08; y += Math.abs(Math.sin(tt * Math.PI * 5)) * 0.025; }
      else if (animKind === 'net') { ry += wig * 1.9; rz += Math.sin(tt * Math.PI * 2) * 0.65; x += wig * 0.16; y += Math.sin(tt * Math.PI) * 0.1; }
      else if (animKind === 'item') { const tip = Math.sin(Math.min(1, tt * 1.2) * Math.PI); rz += tip * 0.92; rx += tip * 0.35; x += tip * 0.11; y -= tip * 0.02; }
      else if (animKind === 'clear') { const scrape = Math.sin(tt * Math.PI * 3); rx += wig * 0.45; x += scrape * 0.11; y -= Math.max(0, Math.sin(tt * Math.PI * 2)) * 0.06; }
      selModel.held.position.set(x, y, -d);
      selModel.held.rotation.set(rx, ry, rz); selModel.held.scale.setScalar(scale);
      // articulated tool parts: shears open/snip, mister bulb squeezes, watering-can rose wobbles as it pours
      const parts = selModel.held.userData.parts || {};
      for (const arm of parts.arms) { const snip = animKind === 'cutting' ? Math.pow(Math.sin(tt * Math.PI * 3), 2) : 0; arm.mesh.rotation.y = arm.sgn * (0.2 - 0.195 * snip); }
      if (parts.bulb) { const sq = animKind === 'mist' ? Math.pow(Math.sin(tt * Math.PI * 3), 2) : 0; parts.bulb.scale.set(1.15 * (1 - 0.28 * sq), 0.85 * (1 + 0.12 * sq), 1); }
      if (parts.rose) { const pour = animKind === 'water' ? Math.sin(Math.min(1, tt * 1.15) * Math.PI) : 0; parts.rose.rotation.z = -0.78 - pour * 0.12 + pour * Math.sin(tt * Math.PI * 6) * 0.045; }
    }

    this.composer.render();
  }
}
