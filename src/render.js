// The conservatory, painted on a 2D canvas.
// Everything here is presentation: it reads state, never changes it.

const W = 1120, H = 640;

// ---------- colour helpers ----------
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b); t = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}
function shade(c, amt) {
  const m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(c);
  let r, g, b;
  if (m) { r = +m[1]; g = +m[2]; b = +m[3]; } else { [r, g, b] = hexToRgb(c); }
  const f = (x) => Math.max(0, Math.min(255, Math.round(x + 255 * amt)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function rgba(hex, a) { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function rnd(i, t) { const x = Math.sin(i * 127.1 + t * 1.37) * 43758.5453; return x - Math.floor(x); }
function ease(t) { return t * t * (3 - 2 * t); }

const ROMANS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

export class ConservatoryRenderer {
  constructor(canvas, config) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.config = config;
    this.bedRects = [];
    this.boilerMood = 0;
  }

  // Which bay did the pointer touch? Returns index or -1. Foreground rows win.
  bedAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * W / rect.width;
    const y = (clientY - rect.top) * H / rect.height;
    for (let k = this.bedRects.length - 1; k >= 0; k--) {
      const r = this.bedRects[k];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.index;
    }
    return -1;
  }

  positions(n) {
    const out = [];
    if (n <= 4) {
      const xs = n === 1 ? [360] : n === 2 ? [235, 570] : n === 3 ? [150, 390, 630] : [120, 315, 510, 705];
      const base = n === 1 ? 560 : 552;
      const scale = n === 1 ? 1.2 : n === 2 ? 1.1 : n === 3 ? 0.98 : 0.9;
      xs.forEach((x, i) => out.push({ x, base, scale, row: 0 }));
    } else {
      const xs = [140, 340, 540, 740];
      for (let i = 0; i < Math.min(4, n); i++) out.push({ x: xs[i], base: 448, scale: 0.66, row: 0 });
      for (let i = 4; i < n; i++) out.push({ x: xs[i - 4] + 10, base: 588, scale: 0.82, row: 1 });
    }
    return out;
  }

  draw(state, selected, t) {
    const g = this.ctx, c = this.canvas, cfg = this.config;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = c.clientWidth || W;
    const bw = Math.max(320, Math.round(cssW * dpr));
    const bh = Math.round(bw * H / W);
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    const s = bw / W;
    g.setTransform(s, 0, 0, s, 0, 0);
    const w = cfg.weather.types[state.weather];

    this.drawSky(g, state, w, t);
    this.drawFrame(g, t);
    this.drawWeatherInside(g, state, w, t);
    this.drawFloor(g, t);
    this.drawBeds(g, state, selected, t);
    this.drawBoiler(g, state, t);
    this.drawLampsAndDust(g, state, w, t);
    this.drawVignette(g, w, t);
  }

  // ---------- outside world, seen through the glass ----------
  drawSky(g, state, w, t) {
    g.save();
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, 500); g.lineTo(0, 500); g.closePath();
    g.clip();
    const grad = g.createLinearGradient(0, 0, 0, 480);
    grad.addColorStop(0, w.skyTop || '#2e3b3f');
    grad.addColorStop(0.62, w.skyLow || '#b78f56');
    grad.addColorStop(1, '#221a13');
    g.fillStyle = grad; g.fillRect(0, 0, W, 500);

    const id = state.weather;
    // celestial body
    if (id === 'heatwave') {
      const sx = 760, sy = 150;
      const sun = g.createRadialGradient(sx, sy, 8, sx, sy, 190);
      sun.addColorStop(0, 'rgba(255,240,190,0.98)'); sun.addColorStop(0.18, 'rgba(255,196,90,0.8)');
      sun.addColorStop(0.5, 'rgba(230,120,40,0.25)'); sun.addColorStop(1, 'rgba(230,120,40,0)');
      g.fillStyle = sun; g.fillRect(sx - 200, sy - 200, 400, 400);
      // heat haze bands
      g.strokeStyle = 'rgba(255,210,140,0.10)'; g.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        for (let x = 420; x <= 1100; x += 20) {
          const y = 250 + i * 22 + Math.sin(x * 0.02 + t * 0.8 + i) * 3;
          if (x === 420) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
    } else if (id === 'frost') {
      const mx = 230, my = 120;
      const moon = g.createRadialGradient(mx, my, 4, mx, my, 120);
      moon.addColorStop(0, 'rgba(235,244,250,0.95)'); moon.addColorStop(0.25, 'rgba(180,205,225,0.45)'); moon.addColorStop(1, 'rgba(150,180,210,0)');
      g.fillStyle = moon; g.fillRect(mx - 130, my - 130, 260, 260);
      g.fillStyle = 'rgba(238,246,252,0.9)'; g.beginPath(); g.arc(mx, my, 26, 0, Math.PI * 2); g.fill();
    } else if (id === 'storm') {
      const cyc = (t % 6.5) / 6.5;
      const fl = Math.exp(-Math.pow((cyc - 0.55) / 0.025, 2)) + 0.6 * Math.exp(-Math.pow((cyc - 0.60) / 0.04, 2));
      if (fl > 0.02) { g.fillStyle = `rgba(200,215,240,${Math.min(0.55, fl * 0.5)})`; g.fillRect(0, 0, W, 500); }
    } else if (id === 'fair') {
      const sx = 300, sy = 110;
      const glow = g.createRadialGradient(sx, sy, 10, sx, sy, 220);
      glow.addColorStop(0, 'rgba(255,236,190,0.55)'); glow.addColorStop(0.3, 'rgba(240,200,130,0.2)'); glow.addColorStop(1, 'rgba(240,200,130,0)');
      g.fillStyle = glow; g.fillRect(sx - 240, sy - 240, 480, 480);
    }

    // clouds
    const cloudCount = id === 'storm' || id === 'gale' ? 7 : id === 'fog' || id === 'smog' ? 5 : id === 'heatwave' ? 0 : 3;
    for (let i = 0; i < cloudCount; i++) {
      const speed = id === 'gale' ? 46 : id === 'storm' ? 24 : 5;
      const cx = ((i * 273 + t * speed) % (W + 300)) - 150;
      const cy = 70 + rnd(i, 1) * 150;
      const cw = 120 + rnd(i, 2) * 150;
      const col = id === 'fog' || id === 'smog' ? 'rgba(210,200,180,0.13)' : id === 'storm' ? 'rgba(20,24,32,0.55)' : 'rgba(255,245,225,0.10)';
      g.fillStyle = col;
      g.beginPath(); g.ellipse(cx, cy, cw, 26 + rnd(i, 3) * 16, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(cx + cw * 0.3, cy - 12, cw * 0.55, 20, 0, 0, Math.PI * 2); g.fill();
    }

    // distant garden and neighbouring roofs
    g.fillStyle = 'rgba(16,20,20,0.75)';
    g.beginPath(); g.moveTo(0, 430);
    for (let x = 0; x <= W; x += 28) {
      const y = 430 - Math.abs(Math.sin(x * 0.011 + 1.3)) * 46 - Math.sin(x * 0.031) * 10;
      g.lineTo(x, y);
    }
    g.lineTo(W, 500); g.lineTo(0, 500); g.closePath(); g.fill();
    // bare trees
    g.strokeStyle = 'rgba(12,14,14,0.8)'; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const bx = 90 + i * 185 + rnd(i, 4) * 60; const sway = Math.sin(t * (id === 'gale' ? 2.4 : 0.7) + i) * (id === 'gale' ? 7 : 2);
      const trunk = 70 + rnd(i, 5) * 55;
      g.lineWidth = 5; g.beginPath(); g.moveTo(bx, 450); g.quadraticCurveTo(bx + sway * 0.4, 450 - trunk * 0.6, bx + sway, 450 - trunk); g.stroke();
      g.lineWidth = 2.2;
      for (let b = 0; b < 4; b++) {
        const ang = -0.9 + b * 0.55 + rnd(i * 4 + b, 6) * 0.3;
        const sx = bx + sway * 0.7, sy = 450 - trunk * (0.55 + b * 0.1);
        g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + Math.cos(ang) * 22, sy + Math.sin(ang) * 22, sx + Math.cos(ang) * 40 + sway * 0.5, sy + Math.sin(ang) * 40); g.stroke();
      }
    }
    // greenhouse reflections on the glass
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(255,240,210,0.035)';
    g.beginPath(); g.moveTo(120, 0); g.lineTo(300, 0); g.lineTo(120, 500); g.lineTo(-60, 500); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(480, 0); g.lineTo(560, 0); g.lineTo(380, 500); g.lineTo(300, 500); g.closePath(); g.fill();
    g.restore();
  }

  archPath(g) {
    // the great arched glazing of the back wall
    g.beginPath();
    g.moveTo(18, 478);
    g.lineTo(18, 300);
    g.bezierCurveTo(24, 120, 300, 22, 560, 22);
    g.bezierCurveTo(820, 22, 1096, 120, 1102, 300);
    g.lineTo(1102, 478);
    g.closePath();
  }

  drawFrame(g, t) {
    const cfg = this.config;
    // iron frame surrounding the glass
    g.save();
    // outer dark wall above/around the arch
    g.strokeStyle = '#120f0c'; g.lineWidth = 20; this.archPath(g); g.stroke();
    g.strokeStyle = '#3a2e1f'; g.lineWidth = 3; this.archPath(g); g.stroke();

    // glazing bars clipped to the arch
    g.save(); this.archPath(g); g.clip();
    g.strokeStyle = 'rgba(18,14,11,0.86)'; g.lineWidth = 6;
    for (let x = 92; x < W; x += 92) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 490); g.stroke(); }
    g.lineWidth = 4;
    for (const y of [118, 218, 318, 418]) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    // fan ribs in the arch crown
    g.lineWidth = 4;
    for (let i = -4; i <= 4; i++) {
      g.beginPath(); g.moveTo(560, 250); g.quadraticCurveTo(560 + i * 70, 120, 560 + i * 150, 0); g.stroke();
    }
    // brass beading beside iron
    g.strokeStyle = 'rgba(201,164,92,0.28)'; g.lineWidth = 1.4;
    for (let x = 92; x < W; x += 92) { g.beginPath(); g.moveTo(x + 4, 0); g.lineTo(x + 4, 490); g.stroke(); }
    // grime gathering at the foot of the panes
    const grime = g.createLinearGradient(0, 360, 0, 480);
    grime.addColorStop(0, 'rgba(20,16,10,0)'); grime.addColorStop(1, 'rgba(20,16,10,0.55)');
    g.fillStyle = grime; g.fillRect(0, 360, W, 130);
    g.restore();

    // iron pilasters at the edges
    for (const x of [18, 1102]) {
      const pg = g.createLinearGradient(x - 12, 0, x + 12, 0);
      pg.addColorStop(0, '#0f0d0b'); pg.addColorStop(0.5, '#3d3226'); pg.addColorStop(1, '#14100d');
      g.fillStyle = pg; g.fillRect(x - 13, 300, 26, 180);
      g.fillStyle = 'rgba(201,164,92,0.5)';
      for (let y = 316; y < 480; y += 26) { g.beginPath(); g.arc(x, y, 2.1, 0, Math.PI * 2); g.fill(); }
    }
    // roof ridge bosses
    g.fillStyle = 'rgba(201,164,92,0.55)';
    for (let i = 0; i < 7; i++) { const x = 200 + i * 120; const y = 22 + Math.pow((x - 560) / 270, 2) * 66; g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }

  drawWeatherInside(g, state, w, t) {
    const id = state.weather;
    g.save();
    this.archPath(g); g.clip();
    if (id === 'storm') {
      g.strokeStyle = 'rgba(190,210,235,0.4)'; g.lineWidth = 1.6;
      for (let i = 0; i < 46; i++) {
        const sp = 780 + rnd(i, 1) * 380, x0 = ((rnd(i, 2) * (W + 300) + t * 160) % (W + 300)) - 150, y0 = ((rnd(i, 3) * 520 + t * sp) % 540) - 20;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 - 10, y0 + 24); g.stroke();
      }
      const cyc = (t % 6.5) / 6.5; const fl = Math.exp(-Math.pow((cyc - 0.55) / 0.025, 2));
      if (fl > 0.02) { g.fillStyle = `rgba(205,220,245,${Math.min(0.35, fl * 0.3)})`; g.fillRect(0, 0, W, 500); }
    } else if (id === 'gale') {
      g.strokeStyle = 'rgba(220,235,235,0.18)'; g.lineWidth = 2;
      for (let i = 0; i < 16; i++) {
        const y = 60 + i * 26 + Math.sin(t * 2 + i) * 6; const x = ((t * (260 + i * 12) + i * 173) % (W + 300)) - 150;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 40, y - 10, x + 90, y + 2); g.stroke();
      }
      for (let i = 0; i < 14; i++) {
        const x = ((rnd(i, 7) * (W + 200) + t * (190 + rnd(i, 8) * 140)) % (W + 200)) - 100;
        const y = 150 + rnd(i, 9) * 280 + Math.sin(t * 3 + i) * 18;
        g.fillStyle = `rgba(150,110,60,${0.35 + rnd(i, 10) * 0.3})`;
        g.save(); g.translate(x, y); g.rotate(t * 3 + i); g.beginPath(); g.ellipse(0, 0, 5, 2, 0, 0, Math.PI * 2); g.fill(); g.restore();
      }
    } else if (id === 'fog') {
      for (let i = 0; i < 5; i++) {
        const x = ((i * 240 + t * (8 + i * 2)) % (W + 400)) - 200; const y = 220 + i * 42;
        const fg = g.createRadialGradient(x, y, 10, x, y, 250); fg.addColorStop(0, 'rgba(215,210,190,0.26)'); fg.addColorStop(1, 'rgba(215,210,190,0)');
        g.fillStyle = fg; g.fillRect(x - 260, y - 170, 520, 340);
      }
      g.fillStyle = 'rgba(190,186,165,0.14)'; g.fillRect(0, 0, W, 500);
    } else if (id === 'smog') {
      g.fillStyle = 'rgba(60,45,25,0.24)'; g.fillRect(0, 0, W, 500);
      for (let i = 0; i < 26; i++) {
        const x = ((rnd(i, 11) * W + Math.sin(t * 0.3 + i) * 30 + t * 6) % W); const y = 60 + rnd(i, 12) * 380 + ((t * 8 + i * 20) % 60);
        g.fillStyle = `rgba(20,16,12,${0.12 + rnd(i, 13) * 0.16})`; g.beginPath(); g.arc(x, y, 1.4 + rnd(i, 14) * 2.4, 0, Math.PI * 2); g.fill();
      }
    } else if (id === 'heatwave') {
      g.fillStyle = 'rgba(255,150,60,0.10)'; g.fillRect(0, 0, W, 500);
      const hg = g.createLinearGradient(0, 260, 0, 480); hg.addColorStop(0, 'rgba(255,170,80,0)'); hg.addColorStop(1, 'rgba(255,150,60,0.16)');
      g.fillStyle = hg; g.fillRect(0, 260, W, 240);
    } else if (id === 'frost') {
      g.strokeStyle = 'rgba(225,242,252,0.5)'; g.lineWidth = 1.3;
      for (let i = 0; i < 7; i++) { this.frostFern(g, 70 + i * 168, 468, 34 + rnd(i, 15) * 26, i % 2 ? -1 : 1); }
      g.fillStyle = 'rgba(180,210,235,0.08)'; g.fillRect(0, 0, W, 500);
    }
    g.restore();
  }

  frostFern(g, x, y, len, dir) {
    const branch = (x0, y0, ang, l, depth) => {
      if (depth <= 0 || l < 3) return;
      const x1 = x0 + Math.cos(ang) * l, y1 = y0 + Math.sin(ang) * l;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      branch(x1, y1, ang - 0.5, l * 0.55, depth - 1);
      branch(x1, y1, ang + 0.5, l * 0.55, depth - 1);
    };
    branch(x, y, -Math.PI / 2 + dir * 0.25, len, 4);
  }

  drawFloor(g, t) {
    // the tiled floor below the staging
    const grad = g.createLinearGradient(0, 470, 0, H);
    grad.addColorStop(0, '#1b1511'); grad.addColorStop(0.4, '#241a13'); grad.addColorStop(1, '#0d0a08');
    g.fillStyle = grad; g.fillRect(0, 470, W, H - 470);
    // perspective tile lines
    g.strokeStyle = 'rgba(201,164,92,0.10)'; g.lineWidth = 1.2;
    const vy = 430;
    for (let i = -10; i <= 22; i++) {
      g.beginPath(); g.moveTo(560 + (i - 6) * 34, 478); g.lineTo(560 + (i - 6) * 120, H); g.stroke();
    }
    for (let j = 0; j < 6; j++) {
      const y = 482 + Math.pow(j / 6, 1.7) * 158; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    // warm pool of light beneath the staging
    const pool = g.createRadialGradient(470, 560, 20, 470, 560, 420);
    pool.addColorStop(0, 'rgba(235,170,90,0.16)'); pool.addColorStop(1, 'rgba(235,170,90,0)');
    g.fillStyle = pool; g.fillRect(0, 430, W, 210);
    // skirting line of the glass wall
    g.fillStyle = '#0e0c0a'; g.fillRect(0, 472, W, 8);
    g.fillStyle = 'rgba(201,164,92,0.35)'; g.fillRect(0, 472, W, 1.5);
  }

  // ---------- beds and plants ----------
  drawBeds(g, state, selected, t) {
    const cfg = this.config;
    const pos = this.positions(state.beds.length);
    this.bedRects = [];
    pos.forEach((p, i) => {
      const w = Math.round(178 * p.scale), h = Math.round(150 * p.scale);
      this.bedRects.push({ index: i, x: p.x - w / 2, y: p.base - 112 * p.scale, w, h });
    });
    state.beds.forEach((bed, i) => {
      const isSel = i === selected;
      if (isSel) this.drawBaySpotlight(g, pos[i], t);
    });
    pos.forEach((p, i) => {
      const bed = state.beds[i];
      const env = this.neighbourhood(state, i);
      this.drawBed(g, state, bed, i, p, i === selected, env, t);
    });
  }

  neighbourhood(state, i) {
    const cfg = this.config; const res = { glow: false, neighbourNames: [] };
    for (const j of [i - 1, i + 1]) {
      const nb = state.beds[j]; if (!nb || !nb.plant || nb.plant.dead) continue;
      const sp = cfg.species[nb.plant.species];
      if (sp.tags.includes('glow')) res.glow = true;
    }
    return res;
  }

  drawBaySpotlight(g, p, t) {
    const pulse = 0.55 + 0.45 * Math.sin(t * 2.2);
    g.save();
    const grad = g.createRadialGradient(p.x, p.base, 10, p.x, p.base, 150 * p.scale);
    grad.addColorStop(0, `rgba(240,200,120,${0.16 + pulse * 0.06})`);
    grad.addColorStop(1, 'rgba(240,200,120,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(p.x, p.base + 4, 130 * p.scale, 44 * p.scale, 0, 0, Math.PI * 2); g.fill();
    // bracket corners
    g.strokeStyle = `rgba(232,200,131,${0.55 + pulse * 0.3})`; g.lineWidth = 2;
    const r = 150 * p.scale;
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(p.x + sx * r, p.base - 130 * p.scale + 20 * p.scale);
      g.lineTo(p.x + sx * r, p.base - 130 * p.scale);
      g.lineTo(p.x + sx * r - sx * 18 * p.scale, p.base - 130 * p.scale);
      g.stroke();
    }
    g.restore();
  }

  drawBed(g, state, bed, i, p, selected, env, t) {
    const cfg = this.config;
    const bt = cfg.bedTypes[bed.type] || cfg.bedTypes.glass_bay;
    const { x: cx, base, scale: sc } = p;
    const halfW = 80 * sc, bodyH = 44 * sc;
    g.save();

    // shadow on the floor
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath(); g.ellipse(cx, base + bodyH + 8 * sc, halfW * 1.15, 14 * sc, 0, 0, Math.PI * 2); g.fill();
    // legs
    g.fillStyle = '#16110c';
    for (const sx of [-1, 1]) g.fillRect(cx + sx * (halfW - 12 * sc) - 5 * sc, base + bodyH, 10 * sc, 16 * sc);
    g.fillStyle = 'rgba(201,164,92,0.4)';
    for (const sx of [-1, 1]) g.fillRect(cx + sx * (halfW - 12 * sc) - 5 * sc, base + bodyH, 10 * sc, 2 * sc);

    // behind-plant bed dressing
    const style = bt.style || bed.type;
    if (style === 'arboreal_cage') {
      g.strokeStyle = 'rgba(201,164,92,0.5)'; g.lineWidth = Math.max(1.4, 2.2 * sc);
      for (let k = -3; k <= 3; k++) {
        const x = cx + k * 24 * sc, top = base - 150 * sc + Math.abs(k) * 9 * sc;
        g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x + k * 5 * sc, (base + top) / 2, cx + k * 6 * sc, top); g.stroke();
      }
      g.beginPath(); g.ellipse(cx, base - 152 * sc, 26 * sc, 10 * sc, 0, 0, Math.PI * 2); g.stroke();
    } else if (style === 'ember_frame') {
      const eg = g.createRadialGradient(cx, base - 20 * sc, 4, cx, base - 20 * sc, 110 * sc);
      eg.addColorStop(0, 'rgba(255,130,50,0.24)'); eg.addColorStop(1, 'rgba(255,130,50,0)');
      g.fillStyle = eg; g.fillRect(cx - 120 * sc, base - 140 * sc, 240 * sc, 170 * sc);
    } else if (style === 'cellar_bed') {
      g.fillStyle = 'rgba(8,6,10,0.45)'; g.beginPath(); g.ellipse(cx - 46 * sc, base - 30 * sc, 24 * sc, 60 * sc, 0, 0, Math.PI * 2); g.fill();
    }

    // planter body
    const bodyCol = { glass_bay: ['#1d2a26', '#0f1815'], cellar_bed: ['#241812', '#120b08'], decoy_bay: ['#2c2a1c', '#17150d'], fungal_bed: ['#2a2118', '#140f0b'], ember_frame: ['#3a2018', '#1d0f0b'], ward_bed: ['#2d2a1d', '#15130c'], arboreal_cage: ['#1e2a22', '#0e1611'], bog_tank: ['#16333a', '#0a1a1e'] }[bed.type] || ['#1d2a26', '#0f1815'];
    const bg = g.createLinearGradient(0, base, 0, base + bodyH);
    bg.addColorStop(0, bodyCol[0]); bg.addColorStop(1, bodyCol[1]);
    g.fillStyle = bg;
    this.roundRect(g, cx - halfW, base, halfW * 2, bodyH, 7 * sc); g.fill();
    // rim
    g.strokeStyle = selected ? '#e8c883' : 'rgba(201,164,92,0.75)'; g.lineWidth = Math.max(1.6, 2.4 * sc);
    this.roundRect(g, cx - halfW, base, halfW * 2, bodyH, 7 * sc); g.stroke();
    // vertical panel lines + rivets
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(cx + k * 26 * sc, base + 5 * sc); g.lineTo(cx + k * 26 * sc, base + bodyH - 5 * sc); g.stroke(); }
    g.fillStyle = 'rgba(232,200,131,0.65)';
    for (let k = -3; k <= 3; k++) { g.beginPath(); g.arc(cx + k * 22 * sc, base + 5 * sc, 1.5 * sc, 0, Math.PI * 2); g.fill(); }

    // glass panels glint for glass bay
    if (bed.type === 'glass_bay') {
      g.strokeStyle = 'rgba(160,220,210,0.22)'; g.lineWidth = 1.4 * sc;
      g.beginPath(); g.moveTo(cx - 52 * sc, base + 12 * sc); g.lineTo(cx - 30 * sc, base + 30 * sc); g.stroke();
      g.beginPath(); g.moveTo(cx - 38 * sc, base + 12 * sc); g.lineTo(cx - 22 * sc, base + 24 * sc); g.stroke();
    }
    // ember frame little grate glow
    if (bed.type === 'ember_frame') {
      const fl = 0.6 + 0.4 * Math.sin(t * 5 + cx);
      g.fillStyle = `rgba(255,120,45,${0.35 + fl * 0.25})`;
      for (let k = -2; k <= 2; k++) g.fillRect(cx + k * 20 * sc - 5 * sc, base + bodyH - 14 * sc, 10 * sc, 7 * sc);
    }

    // soil / water surface
    g.fillStyle = bed.type === 'bog_tank' ? 'rgba(20,58,64,0.95)' : '#2a1d14';
    g.beginPath(); g.ellipse(cx, base, halfW - 6 * sc, 11 * sc, 0, 0, Math.PI * 2); g.fill();
    if (bed.type === 'bog_tank') {
      g.strokeStyle = 'rgba(140,220,215,0.35)'; g.lineWidth = 1.2 * sc;
      for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(cx - 20 * sc + k * 22 * sc, base - 1 * sc + Math.sin(t * 2 + k) * 1.5, 14 * sc, 2.5 * sc, 0, 0, Math.PI * 2); g.stroke(); }
    } else {
      // soil texture speckles
      g.fillStyle = 'rgba(120,90,60,0.35)';
      for (let k = 0; k < 9; k++) { const rx = cx + (rnd(k, i + 1) - 0.5) * (halfW - 22 * sc), ry = base + (rnd(k, i + 2) - 0.5) * 10 * sc; g.beginPath(); g.ellipse(rx, ry, 4 * sc, 1.4 * sc, 0, 0, Math.PI * 2); g.fill(); }
    }

    // the specimen
    if (bed.plant) {
      const sp = cfg.species[bed.plant.species];
      this.drawPlant(g, bed.plant, sp, bed, cx, base - 3 * sc, sc, t, env, state);
    }

    // dressing in front of the plant
    if (style === 'ward_bed') {
      g.strokeStyle = 'rgba(232,200,131,0.22)'; g.lineWidth = 1.2 * sc;
      for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(cx + k * 22 * sc, base); g.lineTo(cx + k * 22 * sc, base - 118 * sc); g.stroke(); }
      for (let k = 1; k <= 4; k++) { g.beginPath(); g.moveTo(cx - 70 * sc, base - k * 26 * sc); g.lineTo(cx + 70 * sc, base - k * 26 * sc); g.stroke(); }
      g.fillStyle = 'rgba(232,200,131,0.5)'; g.beginPath(); g.arc(cx, base - 122 * sc, 4 * sc, 0, Math.PI * 2); g.fill();
    }
    if (style === 'decoy_bay') {
      for (let k = -3; k <= 3; k++) { const fx = cx + k * 17 * sc, fy = base - 4 * sc; g.fillStyle = k % 2 ? '#e8c883' : '#d7a0a0'; g.beginPath(); g.arc(fx, fy, 3 * sc, 0, Math.PI * 2); g.fill(); }
    }

    // brass plaque on the front of the planter
    g.font = `600 ${Math.max(9, Math.round(12 * sc))}px Georgia, 'Times New Roman', serif`;
    const label = `Bay ${ROMANS[i] || i + 1}`;
    const tw = g.measureText(label).width + 22 * sc;
    const px = cx - tw / 2, py = base + bodyH * 0.42, ph = 20 * sc;
    const pg = g.createLinearGradient(0, py, 0, py + ph);
    pg.addColorStop(0, '#d9b874'); pg.addColorStop(0.5, '#b48e4e'); pg.addColorStop(1, '#8e6c36');
    g.fillStyle = pg; this.roundRect(g, px, py, tw, ph, 4 * sc); g.fill();
    g.strokeStyle = 'rgba(40,28,12,0.7)'; g.lineWidth = 1; this.roundRect(g, px, py, tw, ph, 4 * sc); g.stroke();
    g.fillStyle = '#1c140c'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, cx, py + ph / 2 + 0.5);
    g.restore();
  }

  roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }

  // ---------- plants ----------
  drawPlant(g, plant, sp, bed, cx, baseY, sc, t, env, state) {
    const pal = sp.palette;
    const sev = plant.severity / 100, weak = 1 - plant.vigour / 100;
    g.save();
    if (plant.dead) { this.drawDeadPlant(g, cx, baseY, sc, pal); g.restore(); return; }

    const growth = plant.growth;
    const gf = 0.34 + 0.66 * Math.min(1, growth / 100);
    const droop = Math.min(1.15, sev * 1.15 + weak * 0.4);
    const leaf = mix(pal.leaf, '#6d6148', Math.min(0.75, sev * 0.65));
    const leafDark = shade(leaf, -0.22);
    const leafLight = shade(leaf, 0.18);
    const bloom = mix(pal.bloom, '#8f8879', Math.min(0.7, sev * 0.55 + weak * 0.12));
    const accent = mix(pal.accent, '#958f83', Math.min(0.6, sev * 0.45));
    const glowOn = sp.needsGlow ? !!env.glow : true;
    const bloomStage = growth >= 100;
    const budAmt = growth >= 60 ? (growth - 60) / 40 : 0;
    const S = (n) => n * sc;
    const style = sp.bloomStyle;
    const sway = Math.sin(t * 1.1 + plant.id * 1.7) * (0.012 + sev * 0.01);

    g.translate(cx, baseY);
    g.lineCap = 'round'; g.lineJoin = 'round';

    const drawStem = (x0, y0, x1, y1, bend, width, colour) => {
      g.strokeStyle = colour; g.lineWidth = width;
      g.beginPath(); g.moveTo(S(x0), S(y0)); g.quadraticCurveTo(S((x0 + x1) / 2 + bend), S((y0 + y1) / 2), S(x1), S(y1)); g.stroke();
    };
    // a pointed leaf drawn along +x, rotated by angle
    const leafBlade = (x, y, len, wid, ang, colour, alpha = 1) => {
      g.save(); g.translate(S(x), S(y)); g.rotate(ang + sway + droop * 0.5 * Math.sign(Math.sin(ang) || 1));
      g.fillStyle = colour; g.globalAlpha = alpha;
      g.beginPath(); g.moveTo(0, 0);
      g.quadraticCurveTo(S(len * 0.45), S(-wid), S(len), S(droop * 10)); g.quadraticCurveTo(S(len * 0.5), S(wid * 0.8), 0, 0); g.fill();
      g.strokeStyle = 'rgba(10,12,10,0.25)'; g.lineWidth = Math.max(0.6, 0.9 * sc);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(len * 0.5), S(-wid * 0.1), S(len), S(droop * 10)); g.stroke();
      g.restore();
    };
    const petal = (x, y, rx, ry, rot, colour, alpha = 1) => {
      g.save(); g.translate(S(x), S(y)); g.rotate(rot); g.globalAlpha = alpha; g.fillStyle = colour;
      g.beginPath(); g.ellipse(0, 0, S(rx), S(ry), 0, 0, Math.PI * 2); g.fill();
      g.restore();
    };

    const stemCol = mix(leafDark, '#4a4a30', sev * 0.4);

    if (style === 'orchid' || style === 'fractured' || style === 'vine' || style === 'bell') {
      // tall arching stem with leaves at the foot
      const H0 = (style === 'vine' ? 185 : 198) * gf * (1 - droop * 0.16);
      const lean = style === 'vine' ? 0 : 10;
      const topX = lean + sway * 40, topY = -H0 * (1 - droop * 0.12);
      // leaves
      const nLeaf = Math.max(2, Math.round(7 * gf));
      for (let k = 0; k < nLeaf; k++) {
        const side = k % 2 ? 1 : -1; const ang = side > 0 ? -0.25 - droop * 0.5 + k * 0.03 : Math.PI + 0.25 + droop * 0.5 - k * 0.03;
        leafBlade((k % 2 ? 3 : -3), -6 - k * 2, (48 + k * 4) * gf * (1 - droop * 0.25), 8.2, ang, k % 2 ? leaf : leafDark, 0.96);
      }
      // stem
      g.strokeStyle = stemCol; g.lineWidth = S(3.2);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(-8), S(-H0 * 0.55), S(topX), S(topY)); g.stroke();
      if (style === 'vine') {
        // climbing cane + winding tendril
        g.strokeStyle = '#6b5436'; g.lineWidth = S(2.6); g.beginPath(); g.moveTo(S(12), S(4)); g.lineTo(S(8), S(-186 * gf)); g.stroke();
        g.strokeStyle = stemCol; g.lineWidth = S(2.6); g.beginPath();
        for (let k = 0; k <= 24; k++) { const yy = -k * 8.2 * gf; const xx = 8 + Math.sin(k * 0.85) * 11; if (k === 0) g.moveTo(S(8), S(0)); else g.lineTo(S(xx), S(yy)); }
        g.stroke();
        for (let k = 0; k < 6; k++) { const yy = -36 - k * 25 * gf; const xx = 8 + Math.sin((yy / -8.2 / gf) * 0.85) * 11; leafBlade(xx, yy, 26 * gf, 9, k % 2 ? -0.5 : Math.PI + 0.5, k % 2 ? leaf : leafLight, 0.95); }
      }
      if (bloomStage || budAmt > 0) {
        const bloomDefs = style === 'vine' ? [[topX - 18, topY + 24, -0.5], [topX + 2, topY + 4, 0.1], [topX - 28, topY + 58, -0.8]]
          : style === 'bell' ? [[topX - 24, topY + 28, -0.2], [topX - 8, topY + 10, 0.1], [topX + 10, topY + 36, 0.3], [topX - 32, topY + 62, -0.4], [topX - 2, topY + 68, 0.05]]
            : [[topX - 16, topY + 20, -0.35], [topX + 8, topY + 6, 0.15], [topX + 13, topY + 44, 0.35], [topX - 8, topY + 60, -0.1], [topX - 18, topY + 86, -0.3]];
        bloomDefs.forEach((bd, k) => {
          if (budAmt <= k * 0.18) return; // buds fill out from the top down
          const open = bloomStage ? 1 : 0; // only the bloom stage opens
          const bx = bd[0], by = bd[1] + (open ? 0 : 5);
          if (open < 0.55) { petal(bx, by, 5.4, 10.5, bd[2], leafLight, 0.94); petal(bx, by - 3, 2.6, 5.5, bd[2], accent, 0.55); return; }
          const sz = 1 + ((plant.traits.bloomSize || 60) - 60) / 150;
          if (style === 'orchid') {
            for (let p2 = 0; p2 < 6; p2++) { const a = bd[2] + p2 * Math.PI / 3; petal(bx + Math.cos(a) * 12 * sz, by + Math.sin(a) * 12 * sz, 13 * sz, 5.6 * sz, a, p2 % 2 ? bloom : accent, 0.92); }
            petal(bx, by, 5 * sz, 7 * sz, bd[2], bloom, 0.98); petal(bx, by, 4.4 * sz, 4.4 * sz, 0, mix(pal.bloom, '#a64b6e', 0.55), 0.95);
            g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(S(bx - 5), S(by - 5), S(2.1), 0, Math.PI * 2); g.fill();
          } else if (style === 'fractured') {
            for (let p2 = 0; p2 < 6; p2++) {
              const a = bd[2] + p2 * Math.PI / 3 + (p2 % 2 ? 0.18 : -0.1); g.save(); g.translate(S(bx), S(by)); g.rotate(a); g.fillStyle = p2 % 2 ? bloom : accent; g.globalAlpha = 0.9;
              g.beginPath(); g.moveTo(0, 0); g.lineTo(S(19 * sz), S(-4)); g.lineTo(S(12 * sz), S(2.5)); g.lineTo(S(17 * sz), S(5)); g.closePath(); g.fill(); g.restore();
            }
            g.fillStyle = 'rgba(15,15,18,0.7)'; g.beginPath(); g.arc(S(bx), S(by), S(4.4), 0, Math.PI * 2); g.fill();
          } else if (style === 'bell') {
            g.fillStyle = bloom; g.globalAlpha = 0.94;
            g.beginPath(); g.moveTo(S(bx - 7), S(by)); g.quadraticCurveTo(S(bx), S(by - 13), S(bx + 7), S(by)); g.quadraticCurveTo(S(bx + 11), S(by + 17), S(bx + 2.5), S(by + 21)); g.lineTo(S(bx - 2.5), S(by + 21)); g.quadraticCurveTo(S(bx - 11), S(by + 17), S(bx - 7), S(by)); g.fill();
            g.globalAlpha = 0.85; g.fillStyle = accent; g.beginPath(); g.ellipse(S(bx), S(by + 21), S(5), S(2.4), 0, 0, Math.PI * 2); g.fill();
            g.globalAlpha = 1;
          } else { // vine trumpet
            for (let p2 = 0; p2 < 5; p2++) { const a = bd[2] + p2 * Math.PI * 2 / 5; petal(bx + Math.cos(a) * 10, by + Math.sin(a) * 10, 10.5, 5.6, a, p2 % 2 ? bloom : accent, 0.9); }
            petal(bx, by, 5.6, 5.6, 0, shade(bloom, -0.25), 0.95);
          }
        });
      }
    } else if (style === 'fern') {
      // emberfern: a fountain of fronds
      const nF = Math.max(4, Math.round(7 * gf));
      for (let f = 0; f < nF; f++) {
        const spread = (f - (nF - 1) / 2) / ((nF - 1) / 2);
        const len = (134 - Math.abs(spread) * 32) * gf * (1 - droop * 0.18);
        const ang = -Math.PI / 2 + spread * 0.95 + sway * 2 + droop * spread * 0.25;
        const ex = Math.cos(ang) * len + spread * 18 * (1 + droop), ey = Math.sin(ang) * len + (1 - Math.abs(spread)) * 14 * gf + droop * 32;
        g.strokeStyle = stemCol; g.lineWidth = S(2.4);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(ex * 0.35), S(ey * 0.8 - 14 * gf), S(ex), S(ey)); g.stroke();
        const steps = Math.max(3, Math.round(10 * gf));
        for (let sIdx = 1; sIdx <= steps; sIdx++) {
          const u = sIdx / steps;
          const px = (ex * 0.35 * (1 - u) * (1 - u) + ex * 0.8 * u * (1 - u) * 2 + ex * u * u) * 1.0;
          const py = ey * 0.8 * (1 - u) * (1 - u) * 0.5 + (ey - 8 * gf) * 2 * u * (1 - u) * 0.5 + ey * u * u * 0.86;
          const ll = (23 - u * 10) * gf;
          leafBlade(px, py, ll, 4.6 * gf, ang - 0.95 + (sIdx % 2 ? 0 : 0), f % 2 ? leaf : leafLight, 0.95);
          leafBlade(px, py, ll, 4.6 * gf, ang + 0.95, f % 2 ? leafLight : leaf, 0.95);
        }
        // ember tips
        const tipGlow = bloomStage ? 1 : budAmt * 0.6;
        if (tipGlow > 0.05) {
          const gr = S(8 + 7 * tipGlow);
          const gg = g.createRadialGradient(S(ex), S(ey), 0, S(ex), S(ey), gr * 1.6);
          gg.addColorStop(0, `rgba(255,170,80,${0.75 * tipGlow})`); gg.addColorStop(1, 'rgba(255,120,40,0)');
          g.fillStyle = gg; g.beginPath(); g.arc(S(ex), S(ey), gr * 1.6, 0, Math.PI * 2); g.fill();
          g.fillStyle = accent; g.globalAlpha = tipGlow; g.beginPath(); g.arc(S(ex), S(ey), S(3.2), 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        }
      }
    } else if (style === 'lantern') {
      // lantern bloom: stem with hanging glowing globes
      const nG = Math.max(3, Math.round(4 * gf));
      const hAt = (k) => -188 * gf * (0.55 + 0.45 * (k / nG)) * (1 - droop * 0.15);
      for (let k = 0; k < nG; k++) {
        const spread = (k - (nG - 1) / 2);
        const bx = spread * 34 * gf + sway * 40 * (0.3 + k / nG), by = hAt(k) + 24;
        g.strokeStyle = stemCol; g.lineWidth = S(2.6);
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(bx * 0.2), S(by + 24), S(bx), S(by - 12)); g.stroke();
        g.lineWidth = S(1.6); g.beginPath(); g.moveTo(S(bx), S(by - 12)); g.lineTo(S(bx), S(by - 4)); g.stroke();
        const lit = bloomStage ? 1 : budAmt * 0.55;
        if (lit > 0.05) {
          const r = S(13 + k % 2 * 2.5) * (0.8 + 0.2 * lit);
          if (glowOn) {
            const gg = g.createRadialGradient(S(bx), S(by + 5), S(2), S(bx), S(by + 5), S(58));
            gg.addColorStop(0, `rgba(255,200,90,${0.55 * lit})`); gg.addColorStop(0.4, `rgba(255,170,60,${0.2 * lit})`); gg.addColorStop(1, 'rgba(255,170,60,0)');
            g.fillStyle = gg; g.beginPath(); g.arc(S(bx), S(by + 5), S(58), 0, Math.PI * 2); g.fill();
          }
          g.fillStyle = glowOn ? mix(bloom, '#fff3c0', 0.35) : mix(bloom, '#5a5648', 0.55); g.globalAlpha = 0.95;
          g.beginPath(); g.ellipse(S(bx), S(by + 5), r, r * 1.25, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
          g.strokeStyle = 'rgba(70,45,20,0.5)'; g.lineWidth = S(1.1);
          for (let v = -1; v <= 1; v++) { g.beginPath(); g.moveTo(S(bx), S(by - 6)); g.quadraticCurveTo(S(bx + v * 10), S(by + 5), S(bx), S(by + 18)); g.stroke(); }
          g.fillStyle = '#4c3416'; g.fillRect(S(bx - 3.5), S(by - 8), S(7), S(4));
          if (glowOn && lit > 0.5) { g.fillStyle = 'rgba(255,255,230,0.6)'; g.beginPath(); g.arc(S(bx - r * 0.3), S(by + 1), S(1.8), 0, Math.PI * 2); g.fill(); }
        } else petal(bx, by + 2, 4, 6.5, 0, leafDark, 0.9);
      }
      for (let k = 0; k < 4; k++) leafBlade(k % 2 ? 2 : -2, -5 - k * 2, 44 * gf, 9, k % 2 ? -0.55 - droop * 0.3 : Math.PI + 0.55 + droop * 0.3, k % 2 ? leaf : leafLight, 0.95);
    } else if (style === 'mushroom') {
      // rustcap: a cluster of caps
      const nC = Math.max(3, Math.round(6 * gf));
      for (let k = 0; k < nC; k++) {
        const bx = (k - (nC - 1) / 2) * 19 * gf + (rnd(k, plant.id) - 0.5) * 10;
        const hgt = (44 + rnd(k + 3, plant.id) * 46) * gf * (1 - droop * 0.1);
        const capR = (19 + rnd(k + 5, plant.id) * 12) * gf * (0.8 + (plant.traits.bloomSize || 40) / 200);
        g.strokeStyle = mix('#d8c8a8', '#8b7a60', sev * 0.5); g.lineWidth = S(5.5 + (1 - k / nC) * 3);
        g.beginPath(); g.moveTo(S(bx * 0.5), 0); g.quadraticCurveTo(S(bx * 0.34), S(-hgt * 0.6), S(bx), S(-hgt)); g.stroke();
        const capCol = k % 2 ? bloom : mix(pal.bloom, pal.accent, 0.3);
        g.fillStyle = capCol;
        g.beginPath(); g.moveTo(S(bx - capR), S(-hgt)); g.bezierCurveTo(S(bx - capR), S(-hgt - capR * 1.15), S(bx + capR), S(-hgt - capR * 1.15), S(bx + capR), S(-hgt)); g.quadraticCurveTo(S(bx), S(-hgt + capR * 0.28), S(bx - capR), S(-hgt)); g.fill();
        g.fillStyle = 'rgba(30,18,12,0.3)'; g.beginPath(); g.ellipse(S(bx), S(-hgt + 1), S(capR * 0.94), S(capR * 0.18), 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = mix(pal.accent, '#cfc8b8', sev * 0.4);
        for (let sdot = 0; sdot < 3; sdot++) { g.beginPath(); g.arc(S(bx + (rnd(k * 3 + sdot, plant.id) - 0.5) * capR * 1.3), S(-hgt - capR * (0.25 + rnd(k + sdot, 9) * 0.45)), S(1.7), 0, Math.PI * 2); g.fill(); }
      }
    } else if (style === 'lily' || style === 'poppy' || style === 'trap' || style === 'pods') {
      if (style === 'lily') {
        const nL = Math.max(4, Math.round(7 * gf));
        for (let k = 0; k < nL; k++) {
          const side = k % 2 ? 1 : -1; const ang = side > 0 ? -0.35 - droop * 0.55 + k * 0.07 : Math.PI + 0.35 + droop * 0.55 - k * 0.07;
          leafBlade(side * 4, -4, (56 + (k % 3) * 7) * gf * (1 - droop * 0.2), 8.2, ang, k % 2 ? leaf : leafLight, 0.95);
        }
        if (bloomStage || budAmt > 0) {
          const defs = [[-20, -94, -0.25], [13, -116, 0.15], [26, -74, 0.45]];
          defs.forEach((d2, k) => {
            if (!bloomStage) { if (budAmt > 0.3 + k * 0.2) { petal(d2[0], d2[1] + 12, 5.5, 12, d2[2], leafLight, 0.94); petal(d2[0], d2[1] + 8, 2.6, 6, d2[2], accent, 0.5); } return; }
            const sz = 0.95 + ((plant.traits.bloomSize || 70) - 60) / 100;
            g.strokeStyle = stemCol; g.lineWidth = S(2.4); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(d2[0] * 0.5), S(d2[1] * 0.6), S(d2[0]), S(d2[1] + 4)); g.stroke();
            for (let p2 = 0; p2 < 6; p2++) { const a = d2[2] + p2 * Math.PI / 3; petal(d2[0] + Math.cos(a) * 17 * sz, d2[1] + Math.sin(a) * 17 * sz + 5, 20 * sz, 6.8 * sz, a, p2 % 2 ? bloom : accent, 0.94); }
            g.fillStyle = mix('#d9b85a', '#8f8464', sev * 0.5);
            for (let st2 = 0; st2 < 4; st2++) { const a = -2.3 + st2 * 0.35; g.strokeStyle = 'rgba(190,160,90,0.9)'; g.lineWidth = S(1.3); g.beginPath(); g.moveTo(S(d2[0]), S(d2[1] + 5)); g.lineTo(S(d2[0] + Math.cos(a) * 21 * sz), S(d2[1] + 5 + Math.sin(a) * 21 * sz)); g.stroke(); g.beginPath(); g.arc(S(d2[0] + Math.cos(a) * 21 * sz), S(d2[1] + 5 + Math.sin(a) * 21 * sz), S(2.2), 0, Math.PI * 2); g.fill(); }
          });
        }
      } else if (style === 'poppy') {
        const nS = Math.max(3, Math.round(5 * gf));
        for (let k = 0; k < nS; k++) {
          const bx = (k - (nS - 1) / 2) * 21 * gf + sway * 26 * (k + 1);
          const hgt = (90 + (k % 3) * 22) * gf * (1 - droop * 0.16);
          leafBlade((k - 2) * 7, -2, 34 * gf, 8.2, k % 2 ? -0.5 : Math.PI + 0.5, k % 2 ? leaf : leafDark, 0.9);
          g.strokeStyle = stemCol; g.lineWidth = S(2.2); g.beginPath(); g.moveTo(S(bx * 0.25), 0); g.quadraticCurveTo(S(bx * 0.5), S(-hgt * 0.5), S(bx), S(-hgt)); g.stroke();
          // buds along the stem
          const smallBud = budAmt > 0 && !bloomStage;
          if (smallBud) { petal(bx + 7, -hgt * 0.6, 4, 6, 0.4, leafLight, 0.95); }
          if (bloomStage) {
            const sz = 0.95 + ((plant.traits.bloomSize || 55) - 55) / 140;
            const isEmber = sp.illegal && plant.species === 'emberdust_poppy';
            if (isEmber) { const gg = g.createRadialGradient(S(bx), S(-hgt - 8), 1, S(bx), S(-hgt - 8), S(52)); gg.addColorStop(0, 'rgba(255,150,70,0.5)'); gg.addColorStop(1, 'rgba(255,120,50,0)'); g.fillStyle = gg; g.beginPath(); g.arc(S(bx), S(-hgt - 8), S(52), 0, Math.PI * 2); g.fill(); }
            for (let p2 = 0; p2 < 4; p2++) { const a = p2 * 1.35 + 0.4 + sourceSway(t, k); petal(bx + Math.cos(a) * 8 * sz, -hgt - 10 + Math.sin(a) * 5 * sz, 15 * sz, 12.5 * sz, a, p2 % 2 ? bloom : accent, 0.92); }
            g.fillStyle = '#2a1c14'; g.beginPath(); g.arc(S(bx), S(-hgt - 9), S(4.6 * sz), 0, Math.PI * 2); g.fill();
            g.fillStyle = pal.glow; g.beginPath(); g.arc(S(bx - 1), S(-hgt - 10), S(1.9 * sz), 0, Math.PI * 2); g.fill();
          } else if (budAmt > 0) {
            // a swelling bud at the crown
            petal(bx, -hgt + 2, 6 + budAmt * 2, 10 + budAmt * 3, 0.2, leafLight, 0.95);
            petal(bx, -hgt, 3, 6, 0.2, accent, 0.55);
          } else {
            // closed bud at top
            petal(bx, -hgt, 5.5, 9, 0.2, leafLight, 0.9);
          }
        }
        // basal poppy leaves
        for (let k = 0; k < 4; k++) leafBlade(k % 2 ? 2 : -2, -2, 42 * gf, 10.5, k % 2 ? -0.15 + droop * 0.3 : Math.PI + 0.15 - droop * 0.3, k % 2 ? leaf : leafDark, 0.94);
      } else if (style === 'trap') {
        // snaresnap: a low rosette of toothed traps
        const nT = Math.max(3, Math.round(5 * gf));
        for (let k = 0; k < nT; k++) {
          const ang = -Math.PI / 2 + (k - (nT - 1) / 2) * 0.62 + droop * (k - (nT - 1) / 2) * 0.22;
          const len = (68 + (k % 2) * 15) * gf;
          const ex = Math.cos(ang) * len, ey = Math.sin(ang) * len + 20;
          g.strokeStyle = stemCol; g.lineWidth = S(3.4); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(ex * 0.3), S(ey * 0.55), S(ex), S(ey)); g.stroke();
          // trap lobe = two arcs meeting
          g.save(); g.translate(S(ex), S(ey)); g.rotate(ang + Math.PI / 2);
          const openAmt = bloomStage ? 0.9 : 0.55 + budAmt * 0.3;
          g.fillStyle = k % 2 ? mix(bloom, leaf, 0.25) : leaf;
          g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(-19), S(-13 * openAmt), S(0), S(-28)); g.quadraticCurveTo(S(19), S(-13 * openAmt), 0, 0); g.fill();
          g.strokeStyle = 'rgba(20,12,10,0.45)'; g.lineWidth = S(1.2); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, S(-27)); g.stroke();
          g.fillStyle = accent;
          for (let tooth = -2; tooth <= 2; tooth++) {
            if (tooth === 0) continue;
            g.beginPath(); g.moveTo(S(tooth * 4.6), S(-2)); g.lineTo(S(tooth * 4.6 + 2), S(-8)); g.lineTo(S(tooth * 4.6 + 4), S(-2)); g.fill();
          }
          g.restore();
        }
        if (bloomStage) {
          g.strokeStyle = stemCol; g.lineWidth = S(3); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(-6), S(-112 * gf), S(6 + sway * 40), S(-158 * gf)); g.stroke();
          for (let p2 = 0; p2 < 6; p2++) petal(6 + sway * 40 + Math.cos(p2 + 0.3) * 12, -164 * gf + Math.sin(p2 + 0.3) * 8, 13.5, 8, p2 + 0.3, p2 % 2 ? bloom : accent, 0.92);
          g.fillStyle = '#3a1818'; g.beginPath(); g.arc(S(6 + sway * 40), S(-164 * gf), S(5.2), 0, Math.PI * 2); g.fill();
        }
      } else if (style === 'pods') {
        const nP = Math.max(3, Math.round(5 * gf));
        g.strokeStyle = stemCol; g.lineWidth = S(3.4); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(S(-4), S(-92 * gf), S(4 + sway * 30), S(-138 * gf)); g.stroke();
        for (let k = 0; k < 3; k++) leafBlade(k % 2 ? 3 : -3, -4 - k * 3, 48 * gf, 9.5, k % 2 ? -0.3 - droop * 0.3 : Math.PI + 0.3 + droop * 0.3, k % 2 ? leaf : leafLight, 0.94);
        for (let k = 0; k < nP; k++) {
          const side = k % 2 ? 1 : -1; const hx = side * (20 + (k % 3) * 6) * gf + sway * 18, hy = -(52 + k * 18) * gf + (bloomStage ? 0 : 4);
          const podW = (9 + budAmt * 5) * gf;
          g.fillStyle = mix(pal.bloom, leafLight, 0.25 + (k % 2) * 0.2); g.globalAlpha = 0.94;
          g.beginPath(); g.ellipse(S(hx), S(hy), S(podW * 0.75), S(podW * 2.1), side * 0.35, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
          g.strokeStyle = 'rgba(30,40,20,0.45)'; g.lineWidth = S(1); g.beginPath(); g.moveTo(S(hx - side * 1), S(hy - podW * 1.8)); g.lineTo(S(hx + side * 1), S(hy + podW * 1.8)); g.stroke();
          g.strokeStyle = stemCol; g.lineWidth = S(1.8); g.beginPath(); g.moveTo(S(4 + sway * 20), S(-(74 + k * 12) * gf)); g.quadraticCurveTo(S(hx * 0.8), S(hy - 14), S(hx), S(hy - podW * 1.6)); g.stroke();
        }
        if (bloomStage) for (let p2 = 0; p2 < 3; p2++) { petal(4 + sway * 30 + (p2 - 1) * 6, -142 * gf - (p2 === 1 ? 6 : 0), 6, 9.5, (p2 - 1) * 0.4, accent, 0.9); }
      }
    }

    // pests, drawn as living specks about the plant
    const pests = (plant.pests || []).reduce((a, p) => a + p.count, 0);
    if (pests > 0) {
      for (let k = 0; k < BigIntSafe(pests) * 2; k++) {
        const a = t * (0.9 + rnd(k, plant.id) * 0.7) + k * 2.1;
        const rx = (26 + rnd(k + 4, plant.id) * 30) * sc, ry = (20 + rnd(k + 7, plant.id) * 42) * sc;
        const x = Math.cos(a) * rx, y = -60 * sc + Math.sin(a * 1.3 + k) * ry;
        g.fillStyle = k % 2 ? '#17120e' : '#3a2a1c';
        g.beginPath(); g.ellipse(S(x), S(y), S(2.2), S(1.5), a, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,230,180,0.35)';
        if (k % 3 === 0) { g.save(); g.globalAlpha = 0.5 + 0.4 * Math.sin(t * 4 + k); g.beginPath(); g.arc(S(x + 3), S(y - 3), S(1.6), 0, Math.PI * 2); g.fill(); g.restore(); }
      }
    }
    g.restore();
  }

  drawDeadPlant(g, cx, baseY, sc, pal) {
    g.translate(cx, baseY);
    const col = '#5b5045', col2 = '#3e352d';
    g.strokeStyle = col; g.lineWidth = 2.6 * sc; g.lineCap = 'round';
    for (let k = -2; k <= 2; k++) {
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(k * 10 * sc, -30 * sc, k * 26 * sc, -8 * sc + Math.abs(k) * 8 * sc); g.stroke();
      g.fillStyle = col2; g.save(); g.translate(k * 26 * sc, -6 * sc); g.rotate(k * 0.6 + 0.5); g.beginPath(); g.ellipse(8 * sc, 4 * sc, 12 * sc, 4 * sc, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
    g.fillStyle = 'rgba(36,30,26,0.85)';
    for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse((k - 1.5) * 15 * sc, -2 * sc - (k % 2) * 4 * sc, 9 * sc, 3.2 * sc, k, 0, Math.PI * 2); g.fill(); }
  }

  // ---------- the boiler ----------
  drawBoiler(g, state, t) {
    const cfg = this.config;
    const bx = 975, baseY = 560, topY = 362, bw = 118;
    const pressure = state.boiler.pressure / 100;
    const flick = 0.82 + 0.12 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 17.1 + 1.3);
    g.save();
    // floor shadow
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.ellipse(bx, baseY + 16, 92, 18, 0, 0, Math.PI * 2); g.fill();

    // pipe rising from the boiler top and running left along the wall
    g.strokeStyle = '#4a3620'; g.lineWidth = 16; g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx, topY + 6); g.lineTo(bx, 228); g.quadraticCurveTo(bx, 196, bx - 34, 196); g.lineTo(820, 196); g.stroke();
    g.strokeStyle = 'rgba(201,164,92,0.65)'; g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(bx - 2, topY + 6); g.lineTo(bx - 2, 226); g.quadraticCurveTo(bx - 2, 194, bx - 34, 194); g.lineTo(820, 194); g.stroke();
    // pipe collars
    g.fillStyle = '#c9a45c';
    for (const px of [850, 900, 950, bx - 36]) { g.beginPath(); g.ellipse(px, 196, 5, 9, 0, 0, Math.PI * 2); g.fill(); }
    // steam wisps at high pressure
    if (pressure > 0.35) {
      for (let k = 0; k < 4; k++) {
        const ph = (t * 0.35 + k * 0.25) % 1; const sx = bx - 42 - ph * 50 + Math.sin(ph * 9 + k) * 8, sy = 186 - ph * 80;
        g.fillStyle = `rgba(230,225,210,${(1 - ph) * 0.10 * (pressure - 0.2) * 2})`;
        g.beginPath(); g.ellipse(sx, sy, 12 + ph * 22, 8 + ph * 12, 0, 0, Math.PI * 2); g.fill();
      }
    }

    // main cylinder
    const cg = g.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0);
    cg.addColorStop(0, '#1a1d1c'); cg.addColorStop(0.28, '#4a4d48'); cg.addColorStop(0.5, '#2c2f2c'); cg.addColorStop(0.8, '#191b1a'); cg.addColorStop(1, '#0c0d0c');
    g.fillStyle = cg;
    this.roundRect(g, bx - bw / 2, topY, bw, baseY - topY, 16); g.fill();
    // dome
    g.beginPath(); g.ellipse(bx, topY + 2, bw / 2, 28, 0, Math.PI, 0); g.fill();
    g.strokeStyle = 'rgba(201,164,92,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(bx, topY + 2, bw / 2, 28, 0, Math.PI, 0); g.stroke();
    // brass bands
    for (const yy of [topY + 22, 430, 500, baseY - 10]) {
      const bg = g.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0);
      bg.addColorStop(0, '#6a5329'); bg.addColorStop(0.35, '#e0bd78'); bg.addColorStop(0.6, '#a8823f'); bg.addColorStop(1, '#4a3818');
      g.fillStyle = bg; g.fillRect(bx - bw / 2 - 3, yy, bw + 6, 9);
      g.fillStyle = 'rgba(30,20,8,0.6)';
      for (let rx = bx - bw / 2 + 4; rx < bx + bw / 2; rx += 13) { g.beginPath(); g.arc(rx, yy + 4.5, 1.6, 0, Math.PI * 2); g.fill(); }
    }
    // chimney
    g.fillStyle = '#2b2620'; g.fillRect(bx - 17, topY - 28, 34, 30);
    g.fillStyle = '#c9a45c'; g.fillRect(bx - 20, topY - 32, 40, 6);
    // pop valve (weight)
    g.strokeStyle = '#7a6036'; g.lineWidth = 4; g.beginPath(); g.moveTo(bx + 26, topY - 24); g.lineTo(bx + 26, topY - 4); g.stroke();
    g.fillStyle = '#c9a45c'; g.beginPath(); g.arc(bx + 26, topY - 26, 6, 0, Math.PI * 2); g.fill();

    // big round pressure gauge
    const gx = bx, gy = 420, gr = 33;
    g.fillStyle = '#c9a45c'; g.beginPath(); g.arc(gx, gy, gr + 5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#5c451f'; g.lineWidth = 2; g.beginPath(); g.arc(gx, gy, gr + 5, 0, Math.PI * 2); g.stroke();
    const fg = g.createRadialGradient(gx - 8, gy - 8, 2, gx, gy, gr); fg.addColorStop(0, '#f4ead2'); fg.addColorStop(1, '#d6c6a3');
    g.fillStyle = fg; g.beginPath(); g.arc(gx, gy, gr, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3a2b18';
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI * 0.8 + (k / 10) * Math.PI * 1.4;
      const r0 = k % 5 === 0 ? gr - 10 : gr - 6;
      g.lineWidth = k % 5 === 0 ? 1.8 : 1;
      g.beginPath(); g.moveTo(gx + Math.cos(a) * r0, gy + Math.sin(a) * r0); g.lineTo(gx + Math.cos(a) * (gr - 2), gy + Math.sin(a) * (gr - 2)); g.stroke();
    }
    // coloured danger zone on the gauge (high pressure)
    g.strokeStyle = 'rgba(160,50,30,0.65)'; g.lineWidth = 3;
    g.beginPath(); g.arc(gx, gy, gr - 4, Math.PI * 0.8 + 0.78 * Math.PI * 1.4, Math.PI * 0.8 + Math.PI * 1.4); g.stroke();
    const na = Math.PI * 0.8 + clamp01(pressure) * Math.PI * 1.4;
    g.strokeStyle = '#7d1f1f'; g.lineWidth = 2.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(gx - Math.cos(na) * 6, gy - Math.sin(na) * 6); g.lineTo(gx + Math.cos(na) * (gr - 8), gy + Math.sin(na) * (gr - 8)); g.stroke();
    g.fillStyle = '#3a2b18'; g.beginPath(); g.arc(gx, gy, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(40,30,18,0.8)'; g.font = '600 8px Georgia, serif'; g.textAlign = 'center'; g.fillText('STEAM', gx, gy + 19);
    g.fillStyle = '#e9dcc2'; g.font = '600 10px Georgia, serif'; g.fillText(`${Math.round(state.boiler.pressure)}`, gx, gy + 30);

    // firebox door with glow
    const fx = bx - 34, fy = 532, fw = 68, fh = 30;
    g.fillStyle = '#0d0b0a'; this.roundRect(g, fx, fy, fw, fh, 8); g.fill();
    const intensity = Math.min(1, 0.25 + pressure * 0.7 + (state.boiler.coal > 0 ? 0.15 : 0)) * flick;
    const fire = g.createRadialGradient(bx, fy + fh * 0.7, 3, bx, fy + fh * 0.55, 52);
    fire.addColorStop(0, `rgba(255,225,140,${0.95 * intensity})`);
    fire.addColorStop(0.35, `rgba(255,140,50,${0.85 * intensity})`);
    fire.addColorStop(1, `rgba(120,30,10,${0.35 * intensity})`);
    g.save(); this.roundRect(g, fx, fy, fw, fh, 8); g.clip();
    g.fillStyle = fire; g.fillRect(fx, fy, fw, fh);
    g.strokeStyle = 'rgba(20,12,8,0.85)'; g.lineWidth = 2;
    for (let k = 1; k <= 4; k++) { g.beginPath(); g.moveTo(fx + k * fw / 5, fy); g.lineTo(fx + k * fw / 5, fy + fh); g.stroke(); }
    g.restore();
    g.strokeStyle = '#b48e4e'; g.lineWidth = 2.4; this.roundRect(g, fx, fy, fw, fh, 8); g.stroke();
    // firelight spilled out at floor
    const spill = g.createRadialGradient(bx, baseY + 2, 4, bx, baseY + 2, 120);
    spill.addColorStop(0, `rgba(255,140,60,${0.18 * intensity})`); spill.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = spill; g.beginPath(); g.ellipse(bx, baseY + 4, 110, 34, 0, 0, Math.PI * 2); g.fill();

    // coal scuttle heaped beside the boiler
    const cx2 = bx - 78, cy2 = baseY + 2;
    g.fillStyle = '#1d1a17'; g.beginPath(); g.moveTo(cx2 - 17, cy2 - 22); g.lineTo(cx2 + 17, cy2 - 22); g.lineTo(cx2 + 12, cy2 + 4); g.lineTo(cx2 - 12, cy2 + 4); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(201,164,92,0.5)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx2 - 17, cy2 - 22); g.lineTo(cx2 + 17, cy2 - 22); g.stroke();
    g.strokeStyle = '#5c4528'; g.lineWidth = 2; g.beginPath(); g.arc(cx2, cy2 - 26, 11, Math.PI, 0); g.stroke();
    if (state.boiler.coal > 0) {
      const lumps = Math.min(7, Math.ceil(state.boiler.coal / 2));
      for (let k = 0; k < lumps; k++) { g.fillStyle = k % 2 ? '#141210' : '#2b2723'; g.beginPath(); g.ellipse(cx2 - 10 + k * 3.4, cy2 - 25 - (k % 2) * 4, 5, 3.6, k, 0, Math.PI * 2); g.fill(); }
    }
    g.fillStyle = 'rgba(201,164,92,0.75)'; g.font = '600 11px Georgia, serif'; g.textAlign = 'center';
    g.fillText(`COAL  ${state.boiler.coal}`, bx, baseY + 34);
    g.restore();
  }

  // ---------- lamps, dust, vignette ----------
  drawLampsAndDust(g, state, w, t) {
    // hanging gas lamps
    for (const [lx, ly] of [[112, 86], [1008, 92]]) {
      g.strokeStyle = '#211a12'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(lx, 0); g.lineTo(lx, ly - 20); g.stroke();
      const pulse = 0.88 + 0.12 * Math.sin(t * 3.1 + lx);
      const halo = g.createRadialGradient(lx, ly, 4, lx, ly, 150);
      halo.addColorStop(0, `rgba(255,214,140,${0.34 * pulse})`); halo.addColorStop(0.4, `rgba(255,190,100,${0.1 * pulse})`); halo.addColorStop(1, 'rgba(255,190,100,0)');
      g.fillStyle = halo; g.fillRect(lx - 160, ly - 160, 320, 320);
      g.fillStyle = '#c9a45c'; g.beginPath(); g.moveTo(lx - 16, ly - 14); g.lineTo(lx + 16, ly - 14); g.lineTo(lx + 10, ly - 22); g.lineTo(lx - 10, ly - 22); g.closePath(); g.fill();
      const glass = g.createRadialGradient(lx - 3, ly, 1, lx, ly, 14);
      glass.addColorStop(0, `rgba(255,244,210,${0.95 * pulse})`); glass.addColorStop(0.6, 'rgba(255,196,110,0.75)'); glass.addColorStop(1, 'rgba(200,120,50,0.35)');
      g.fillStyle = glass; g.beginPath(); g.ellipse(lx, ly, 10, 14, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#8e6c36'; g.fillRect(lx - 7, ly + 12, 14, 4);
    }
    // dust motes drifting through the lamplight
    for (let i = 0; i < 34; i++) {
      const bx = 60 + rnd(i, 21) * 1040, by = 140 + rnd(i, 22) * 380;
      const x = bx + Math.sin(t * (0.12 + rnd(i, 23) * 0.2) + i) * 40 + (state.weather === 'gale' ? t * 9 % 30 : 0);
      const y = by + Math.cos(t * (0.1 + rnd(i, 24) * 0.16) + i * 2) * 24 - ((t * (3 + rnd(i, 25) * 4) + i * 30) % 60);
      const a = 0.16 + 0.22 * rnd(i, 26) * (0.6 + 0.4 * Math.sin(t + i));
      g.fillStyle = `rgba(255,224,170,${Math.max(0, a)})`;
      g.beginPath(); g.arc(x, y, 1 + rnd(i, 27) * 1.6, 0, Math.PI * 2); g.fill();
    }
    if (state.weather === 'smog' || state.weather === 'fog') {
      const veil = g.createLinearGradient(0, 400, 0, 640);
      veil.addColorStop(0, 'rgba(200,190,160,0)'); veil.addColorStop(1, `rgba(200,190,160,${state.weather === 'fog' ? 0.12 : 0.08})`);
      g.fillStyle = veil; g.fillRect(0, 400, W, 240);
    }
  }

  drawVignette(g, w, t) {
    const vg = g.createRadialGradient(W / 2, H * 0.48, 260, W / 2, H * 0.5, 720);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.72, 'rgba(0,0,0,0.28)'); vg.addColorStop(1, 'rgba(0,0,0,0.72)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    if (w.colour) { g.fillStyle = rgba(w.colour, 0.035); g.fillRect(0, 0, W, H); }
  }
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function sourceSway(t, k) { return Math.sin(t * 0.9 + k) * 0.08; }
function BigIntSafe(n) { return Math.max(0, Math.min(6, Math.round(n))); }
