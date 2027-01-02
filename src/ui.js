// DOM, views, instruments, modals and the little capture game. All rules live in rules.js.

import * as R from './rules.js';
import * as SH from './share.js';
import { rankFor, nextRank, unlocked } from './leveling.js';
import { ConservatoryRenderer } from './render.js';
import { CloseupRenderer } from './closeup3d.js';
import { ThreeRoomRenderer } from './three-render.js';
import { ThreeCloseupRenderer } from './closeup-three.js';
import { toolActionFor, performToolAction } from './closeup-tools.js';
import { OLD_TABLES, stepIndex, oldTableTidied, tidyOldTable, tidyWorkbench, tidyDeskPiece } from './room-logic.js';
import { ThreeShopRenderer } from './shops-three.js';
import { KEEPER_ORDER, SHOP_BLURB, computeHotspots, keeperAvailable, stepKeeper, hotspotLabel, hotspotCta, itemDescription as shopItemDescription } from './shop-logic.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const fmt = (n) => Math.round(n).toLocaleString('en-GB');
const one = (n) => Math.round(n * 10) / 10;
const pct = (v) => `${Math.max(0, Math.min(100, Math.round(v)))}%`;

function conditionInfo(p) {
  if (p.dead) return { word: 'Dead', cls: 'bad' };
  if (p.vigour >= 75 && p.severity < 20) return { word: 'Thriving', cls: 'good' };
  if (p.vigour >= 55) return { word: 'Steady', cls: '' };
  if (p.vigour >= 30) return { word: 'Flagging', cls: 'warn' };
  return { word: 'Failing', cls: 'bad' };
}

function svgDial(value) {
  const v = Math.max(0, Math.min(100, value));
  const cx = 60, cy = 56, r = 44, a0 = 150, a1 = 390;
  const pt = (ang, rad) => [cx + rad * Math.cos(ang * Math.PI / 180), cy + rad * Math.sin(ang * Math.PI / 180)];
  const [sx, sy] = pt(a0, r), [ex, ey] = pt(a1, r);
  let ticks = '';
  for (let k = 0; k <= 12; k++) {
    const ang = a0 + (a1 - a0) * k / 12; const [x1, y1] = pt(ang, r - 4); const [x2, y2] = pt(ang, r - (k % 3 === 0 ? 12 : 8));
    ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(234,223,201,0.65)" stroke-width="${k % 3 === 0 ? 2 : 1.2}"/>`;
  }
  const a = a0 + (a1 - a0) * v / 100; const [nx, ny] = pt(a, r - 13);
  return `<svg viewBox="0 0 120 86" width="118" height="84" role="img" aria-label="Gauge reading ${Math.round(v)} of 100">
    <path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 1 1 ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="rgba(201,164,92,0.45)" stroke-width="7" stroke-linecap="round"/>
    <path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${v > 50 ? 1 : 0} 1 ${nx === cx && ny === cy ? ex : pt(a, r).map((n) => n.toFixed(1)).join(' ')}" fill="none" stroke="#e8c883" stroke-width="3" stroke-linecap="round" opacity="0.9"/>
    ${ticks}
    <line x1="${cx - Math.cos(a * Math.PI / 180) * 6}" y1="${cy - Math.sin(a * Math.PI / 180) * 6}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#f3ddb0" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="5" fill="#c9a45c" stroke="#3a2a14" stroke-width="1.5"/>
  </svg>`;
}

export class UI {
  constructor(app) {
    this.app = app;
    this.renderer = null;
    this.closeupRenderer = null;
    this._closeupDrag = null;
    this._closeupTimer = null;
    this._closeupFlashTimer = null;
    this._netTimer = null;
    this._raf = this._raf.bind(this);
    document.addEventListener('click', (e) => this._onClick(e));
    document.addEventListener('change', (e) => this._onChange(e));
    document.addEventListener('keydown', (e) => this._onKey(e));
    this._closeupPointers = new Map(); this._closeupPinch = null; this._closeupZoomPct = null;
    window.addEventListener('pointerdown', (e) => this._onCloseupPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onCloseupPointerMove(e));
    window.addEventListener('pointermove', (e) => this._onRoomPointerMove(e));
    window.addEventListener('pointermove', (e) => this._onShopPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onCloseupPointerUp(e));
    window.addEventListener('pointercancel', (e) => this._onCloseupCancel(e));
    window.addEventListener('wheel', (e) => this._onCloseupWheel(e), { passive: false });
    document.addEventListener('mouseleave', () => { this._hideRoomHover(); this._onShopPointerMove(null); });
    this._roomHover = null; this._shopHover = null; this._shopFlashToken = 0; this._shopFlashTimer = null;
    requestAnimationFrame(this._raf);
  }

  // ---------- animation loop ----------
  _raf(now) {
    const t = now / 1000;
    const app = this.app;
    if (app.state && app.view === 'glasshouse') {
      const cv = document.getElementById('room-canvas');
      if (cv) {
        try {
          this._ensureRoomRenderer(cv).draw(app.state, app.selectedBed, t, this._validRoomFocus());
        } catch (err) {
          // If WebGL construction or drawing fails, swap the canvas for a clean
          // one and continue with the painted Canvas 2D room.
          if (this.renderer && this.renderer.webgl) {
            this._threeRoomUnavailable = true;
            try { const fresh = this._replaceCanvas(cv); this.renderer = new ConservatoryRenderer(fresh, app.config); this.renderer.draw(app.state, app.selectedBed, t); } catch (e2) { /* leave to next frame */ }
          }
        }
      }
    }
    // The 3D Arcade shops share one canvas and renderer; each keeper's diorama is built when you step inside.
    if (app.state && app.view === 'arcade' && app.arcadeFull !== false && !this._threeShopUnavailable) {
      const cv = document.getElementById('shop-canvas');
      if (cv) {
        try {
          const r = this._ensureShopRenderer(cv);
          const sel = app.shopSel && app.shopSel.keeper === this._shopKeeper() ? app.shopSel.id : null;
          r.selectedId = sel;
          r.draw(app.state, this._shopKeeper(), t);
        } catch (err) {
          // No WebGL, or the context was lost: fall back to the plain ledger view so the shops still work.
          this._threeShopUnavailable = true; this.shopRenderer = null; this._shopHover = null;
          app.shopDrawer = false;
          try { this.render(); } catch (e2) { /* leave to next frame */ }
        }
      }
    }
    if (app.capture) this._drawCapture();
    if (app.closeup && this.closeupRenderer && this.closeupRenderer.canvas && this.closeupRenderer.canvas.isConnected) {
      try { this.closeupRenderer.draw(app.state, app.closeup.bedIndex, now, !!app.closeup.closing); }
      catch (err) {
        if (this.closeupRenderer && this.closeupRenderer.webgl) {
          this._threeCloseupUnavailable = true;
          try { const fresh = this._replaceCanvas(this.closeupRenderer.canvas); this.closeupRenderer = new CloseupRenderer(fresh, app.config); this.closeupRenderer.draw(app.state, app.closeup.bedIndex, now, !!app.closeup.closing); } catch (e2) { /* leave to next frame */ }
        }
      }
      this._syncCloseupViewUi();
    }
    requestAnimationFrame(this._raf);
  }

  _validRoomFocus() {
    const f = this.app && this.app.roomFocus, s = this.app && this.app.state;
    if (!f || !s) return null;
    if (f.kind === 'table' && OLD_TABLES[f.index]) return f;
    if (f.kind === 'bay' && Number.isInteger(f.index) && f.index >= 0 && f.index < s.beds.length) return f;
    return null;
  }

  _cleanRoomClutter(junk) {
    const app = this.app, s = app.state;
    if (junk.kind === 'table') {
      if (!tidyOldTable(s, junk.index)) return;
      app.commit();
      this._toast(`Old worktable ${OLD_TABLES[junk.index].numeral} cleared of junk.`);
    } else if (junk.kind === 'bay') {
      if (!tidyWorkbench(s, junk.index)) return;
      app.commit(); this._toast('The workbench corners are cleared of junk.');
    }
  }

  _focusSoon(selector) {
    requestAnimationFrame(() => {
      let el = null;
      for (const part of String(selector).split(',')) { el = document.querySelector(part.trim()); if (el) break; }
      if (el && el.focus) { try { el.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
    });
  }

  _hideRoomHover() {
    this._roomHover = null;
    if (this.renderer && this.renderer.setHover) this.renderer.setHover(null);
    const tip = document.getElementById('gh-hover'); if (tip) tip.hidden = true;
    const cv = this.renderer && this.renderer.canvas;
    if (cv && cv.id === 'room-canvas') cv.style.cursor = '';
  }

  // Hovering a table, a plant or a piece of junk in the room shows what a click will do.
  _onRoomPointerMove(e) {
    const app = this.app;
    if (!app || !app.state || app.view !== 'glasshouse' || app.closeup || app.modal || app.capture) { if (this._roomHover) this._hideRoomHover(); return; }
    const r = this.renderer;
    if (!e.target || e.target.id !== 'room-canvas' || !r || r.canvas !== e.target || !r.webgl) { if (this._roomHover) this._hideRoomHover(); return; }
    let hover = null;
    const f = this._validRoomFocus(), full = app.roomFull !== false;
    const bayHover = (idx) => {
      const p = app.state.beds[idx] && app.state.beds[idx].plant, focusedHere = !!(f && f.kind === 'bay' && f.index === idx);
      return { mark: { kind: 'bay', index: idx }, label: p ? R.plantDisplay(p, app.config) : 'Empty workbench',
        where: focusedHere ? (p ? 'Click again to inspect it in 3D' : 'Click to open its care panel') : 'Click to go to this workbench' };
    };
    const tableHover = (t) => {
      const done = oldTableTidied(app.state, t.index);
      return { mark: { kind: 'table', index: t.index }, label: `Old worktable ${OLD_TABLES[t.index].numeral}`, where: `${done ? 'Tidied' : 'Junk-strewn'} · click to go to it` };
    };
    const junk = typeof r.clutterAt === 'function' ? r.clutterAt(e.clientX, e.clientY) : null;
    // In the full-screen overview, a click on an old table walks over to it — even on
    // its junk. Loose pieces are tidied in place once you are standing at that table.
    const cleanJunk = junk && (junk.kind === 'bay' || !full || (f && f.kind === 'table' && f.index === junk.index));
    if (cleanJunk) {
      hover = { mark: { kind: junk.kind === 'table' ? 'table' : 'bay', index: junk.index }, where: 'Click to tidy it away', label: junk.kind === 'table' ? `Loose junk on old worktable ${OLD_TABLES[junk.index].numeral}` : 'Loose junk on the workbench' };
    } else if (full && typeof r.pickTable === 'function') {
      // Depth-tested against the real meshes, so foreground plants win over tables behind them.
      const hit = r.pickTable(e.clientX, e.clientY);
      if (hit && hit.kind === 'bay') hover = bayHover(hit.index);
      else if (hit && hit.kind === 'table') hover = tableHover(hit);
    } else {
      const idx = typeof r.bedAt === 'function' ? r.bedAt(e.clientX, e.clientY) : -1;
      if (idx >= 0) hover = bayHover(idx);
      else if (typeof r.tableAt === 'function') { const t = r.tableAt(e.clientX, e.clientY); if (t) hover = tableHover(t); }
    }
    if (!hover) { this._hideRoomHover(); return; }
    this._roomHover = hover.mark;
    if (r.setHover) r.setHover(hover.mark);
    r.canvas.style.cursor = 'pointer';
    const tip = document.getElementById('gh-hover'); if (!tip) return;
    tip.hidden = false;
    const w = tip.querySelector('.gh-hover-where'), l = tip.querySelector('.gh-hover-label');
    if (w) w.textContent = hover.where; if (l) l.textContent = hover.label;
    const tw = tip.offsetWidth || 230, th = tip.offsetHeight || 48;
    const left = Math.max(8, Math.min(window.innerWidth - tw - 10, e.clientX + 18));
    const top = e.clientY + 20 + th > window.innerHeight - 10 ? Math.max(8, e.clientY - th - 14) : e.clientY + 20;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }

  _onRoomCanvasClick(e) {
    const app = this.app, r = this.renderer;
    if (!r || r.canvas !== e.target || typeof r.bedAt !== 'function') return;
    this._hideRoomHover();
    const full = app.roomFull !== false, f = this._validRoomFocus();
    const junk = typeof r.clutterAt === 'function' ? r.clutterAt(e.clientX, e.clientY) : null;
    if (junk && (junk.kind === 'bay' || !full || (f && f.kind === 'table' && f.index === junk.index))) { this._cleanRoomClutter(junk); return; }
    if (!full) {
      // Classic dashboard layout keeps the old shortcut: a plant opens its close-up at once.
      const idx = r.bedAt(e.clientX, e.clientY);
      if (idx >= 0) { const p = app.state.beds[idx] && app.state.beds[idx].plant; if (p) this.openCloseup(idx, e.clientX, e.clientY); else { app.selectedBed = idx; app.commit(); } return; }
      const t = typeof r.tableAt === 'function' ? r.tableAt(e.clientX, e.clientY) : null;
      if (t) { app.roomFull = true; app.roomDrawer = false; app.roomFocus = { kind: 'table', index: t.index }; this.render(); }
      return;
    }
    // In the full-screen view a real depth-tested hit decides between a foreground plant
    // and an old table visible behind it; clicking a table walks the camera over to it.
    if (typeof r.pickTable !== 'function') {
      // Canvas 2D fallback has no 3D ray: keep its direct plant clicks and selection.
      const idx = r.bedAt(e.clientX, e.clientY);
      if (idx >= 0) { const p = app.state.beds[idx] && app.state.beds[idx].plant; if (p) this.openCloseup(idx, e.clientX, e.clientY); else { app.selectedBed = idx; app.commit(); } }
      return;
    }
    const hit = r.pickTable(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.kind === 'table') { app.roomFocus = { kind: 'table', index: hit.index }; this.render(); return; }
    const idx = hit.index, p = app.state.beds[idx] && app.state.beds[idx].plant;
    if (f && f.kind === 'bay' && f.index === idx) {
      if (p) this.openCloseup(idx, e.clientX, e.clientY);
      else { app.roomDrawer = true; this.render(); }
      return;
    }
    app.selectedBed = idx; app.roomFocus = { kind: 'bay', index: idx }; this.render();
  }

  _replaceCanvas(cv) {
    const fresh = document.createElement('canvas');
    for (const attr of Array.from(cv.attributes)) fresh.setAttribute(attr.name, attr.value);
    cv.replaceWith(fresh);
    return fresh;
  }

  _ensureRoomRenderer(cv) {
    if (this.renderer && this.renderer.canvas === cv) return this.renderer;
    let r = null;
    if (!this._threeRoomUnavailable) {
      try { r = new ThreeRoomRenderer(cv, this.app.config); }
      catch (err) { this._threeRoomUnavailable = true; r = null; }
    }
    if (!r) r = new ConservatoryRenderer(this._replaceCanvas(cv), this.app.config);
    this.renderer = r;
    return r;
  }

  // ---------- the 3D Arcade shops ----------
  _ensureShopRenderer(cv) {
    if (this.shopRenderer && this.shopRenderer.canvas === cv) return this.shopRenderer;
    // The old canvas was replaced (plain view, then back): release its WebGL context before making a new one.
    if (this.shopRenderer && this.shopRenderer.webgl) { try { this.shopRenderer.webgl.dispose(); } catch (err) { /* ignore */ } }
    this.shopRenderer = new ThreeShopRenderer(cv, this.app.config);
    this._shopHover = null;
    return this.shopRenderer;
  }

  _shopFlash(text, kind = '') {
    const el = document.getElementById('shop-flash'); if (!el) return;
    const token = ++this._shopFlashToken;
    el.textContent = text; el.className = `shop-flash show ${kind}`;
    clearTimeout(this._shopFlashTimer);
    this._shopFlashTimer = setTimeout(() => { if (this._shopFlashToken === token && el.isConnected) el.className = 'shop-flash'; }, 2800);
  }

  _paintShopFocus(hs) {
    const el = document.getElementById('shop-focus'); if (!el) return;
    el.innerHTML = this._shopFocusCard(hs || null, this._shopKeeper());
  }

  // A quick fingerprint of everything a shop click can change; used to tell whether
  // an action really did something before flashing its success line.
  _shopStateSig() {
    const s = this.app.state;
    const stock = Object.values(s.shop && s.shop.stock ? s.shop.stock : {}).flatMap((o) => Object.values(o || {})).join(',');
    return [s.coins, s.reknown, s.favour, s.heat, s.day, (s.beds || []).map((b) => (b.plant ? 1 : 0)).join(''), stock, JSON.stringify(s.inventory && s.inventory.items || {}), JSON.stringify(s.tools || {}), (s.cuttings || []).length, JSON.stringify(s.parts || {}), (s.seeds || []).length, s.boiler ? s.boiler.coal : 0, s.boiler ? s.boiler.pressure : 0].join('|');
  }

  _onShopPointerMove(e) {
    const app = this.app, r = this.shopRenderer;
    if (!app || !app.state || app.view !== 'arcade' || app.arcadeFull === false || !r || !r.canvas) { if (this._shopHover) this._shopHover = null; return; }
    const keeper = this._shopKeeper();
    const onCanvas = !!(e && e.target && e.target.id === 'shop-canvas' && e.target === r.canvas);
    if (!onCanvas) {
      r.pointerU = 0.5; r.pointerV = 0.5;
      if (this._shopHover) {
        this._shopHover = null; r.hoverId = null;
        const sel = app.shopSel && app.shopSel.keeper === keeper ? r.hot.find((h) => h.id === app.shopSel.id) : null;
        this._paintShopFocus(sel || null);
      }
      return;
    }
    const rect = r.canvas.getBoundingClientRect();
    if (rect.width && rect.height) { r.pointerU = (e.clientX - rect.left) / rect.width; r.pointerV = (e.clientY - rect.top) / rect.height; }
    const hs = r.pick(e.clientX, e.clientY);
    const id = hs ? hs.id : null;
    r.hoverId = id;
    r.canvas.style.cursor = hs ? (hs.act ? (hs.enabled ? 'pointer' : 'not-allowed') : 'help') : 'default';
    if (id !== this._shopHover) {
      this._shopHover = id;
      const sel = !hs && app.shopSel && app.shopSel.keeper === keeper ? r.hot.find((h) => h.id === app.shopSel.id) : null;
      this._paintShopFocus(hs || sel || null);
    }
  }

  _onShopCanvasClick(e) {
    const app = this.app, r = this.shopRenderer;
    if (!r || r.canvas !== e.target || typeof r.pick !== 'function') return;
    const hs = r.pick(e.clientX, e.clientY);
    if (hs) this._shopActivate(hs);
  }

  // Clicking goods on the counter performs the same action as the matching ledger button.
  _shopActivate(hs) {
    const app = this.app, r = this.shopRenderer, s = app.state;
    if (!hs) return;
    const keeper = this._shopKeeper();
    const select = (id) => {
      app.shopSel = id ? { keeper, id } : null;
      if (r) r.selectedId = id || null;
      // Read the card from fresh rule state, not from the renderer's list, which is rebuilt on the next frame.
      const cur = id ? computeHotspots(s, app.config, keeper).find((h) => h.id === id) || null : null;
      this._paintShopFocus(cur);
    };
    if (!hs.act) { select(hs.id); return; }
    if (!hs.enabled) { select(hs.id); this._shopFlash(hs.reason || 'Nothing can be done with that just now.', 'warn'); return; }
    const before = this._shopStateSig();
    this._act({ dataset: { ...hs.act }, disabled: false, tagName: 'SPAN' }, { detail: 1, clientX: 0, clientY: 0 });
    const changed = this._shopStateSig() !== before;
    if (changed) this._shopFlash(hs.say || 'Done.', 'ok');
    // After a purchase the goods usually stay on the counter (with less stock or dimmed),
    // so keep them selected and refresh the card with their new state.
    select(hs.id);
  }

  // ---------- top-level render ----------
  render() {
    const app = this.app, cfg = app.config, s = app.state;
    if (!s) return;
    if (app.selectedBed == null || app.selectedBed < 0 || app.selectedBed >= s.beds.length) app.selectedBed = 0;
    if (s.share && !s.share.displayName) {
      // Every new grower gets a pen name of their own so result cards can be told apart.
      s.share.displayName = SH.randomGrowerName();
      if (app.silentSave) app.silentSave();
    }
    if (unlocked(s, cfg, 'patron') && !s.patron) { R.ensurePatron(s, cfg); if (app.silentSave) app.silentSave(); }
    const view = document.getElementById('view');
    const fullRoom = app.view === 'glasshouse' && app.roomFull !== false;
    const fullShop = app.view === 'arcade' && app.arcadeFull !== false && !this._threeShopUnavailable;
    document.body.classList.toggle('room-full', fullRoom);
    document.body.classList.toggle('shop-full', fullShop);
    const oldDrawer = document.getElementById('gh-drawer');
    const drawerScroll = oldDrawer ? oldDrawer.scrollTop : 0;
    const oldShopDrawer = document.getElementById('shop-drawer');
    const shopDrawerScroll = oldShopDrawer ? oldShopDrawer.scrollTop : 0;
    this._hideRoomHover();
    if (app.view !== 'arcade') this._shopHover = null;
    // Keep the single WebGL canvases alive across renders and view switches. The room
    // renderer then keeps its GPU buffers, camera position and walk-to-table glide;
    // the shop renderer keeps the current keeper's built diorama.
    const keepCanvas = this.renderer && this.renderer.canvas && this.renderer.canvas.id === 'room-canvas' ? this.renderer.canvas : null;
    const keepShopCanvas = this.shopRenderer && this.shopRenderer.canvas && this.shopRenderer.canvas.id === 'shop-canvas' ? this.shopRenderer.canvas : null;
    document.getElementById('topbar').innerHTML = this.renderTopbar();
    document.getElementById('nav').innerHTML = this.renderNav();
    document.getElementById('alerts').innerHTML = this.renderAlerts();
    view.innerHTML = this.renderView();
    view.dataset.view = app.view;
    if (keepCanvas && app.view === 'glasshouse') {
      const fresh = view.querySelector('.room-canvas-wrap #room-canvas');
      if (fresh && fresh !== keepCanvas) {
        keepCanvas.setAttribute('aria-label', fresh.getAttribute('aria-label') || '');
        fresh.replaceWith(keepCanvas);
      }
    }
    if (keepShopCanvas && app.view === 'arcade') {
      const fresh = view.querySelector('.shop-canvas-wrap #shop-canvas');
      if (fresh && fresh !== keepShopCanvas) { fresh.replaceWith(keepShopCanvas); }
    }
    document.getElementById('modal-root').innerHTML = this.renderModal();
    document.getElementById('toast-root').innerHTML = this.renderToast();
    if (fullRoom) {
      const d = document.getElementById('gh-drawer');
      if (d) d.scrollTop = drawerScroll;
    }
    if (fullShop) {
      const d = document.getElementById('shop-drawer');
      if (d) d.scrollTop = shopDrawerScroll;
    }
    this._renderCloseup();
  }

  // The Daily strength monitor that sits at the top of every screen: one lit pip per
  // intervention still in hand today. It is the same rule values as the care panel's card.
  strengthMonitorHtml(cls = '') {
    const { config: cfg, state: s } = this.app;
    const max = R.dayCapacity(s, cfg), left = R.actionsLeft(s, cfg);
    const pips = Array.from({ length: max }, (_, k) => `<span class="pip${k < left ? ' filled' : ''}"></span>`).join('');
    const label = `Daily strength: ${left} of ${max} interventions left today`;
    return `<div class="res strength${cls ? ' ' + cls : ''}${left <= 0 ? ' spent' : ''}" role="status" aria-label="${label}" title="${label}"><span class="res-label">Strength</span><span class="strength-top"><span class="pips">${pips}</span><span class="strength-count">${left} / ${max}</span></span></div>`;
  }

  renderTopbar() {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg);
    const w = R.weatherNow(s, cfg);
    const fc = R.forecast(s, cfg);
    const fcText = fc.length ? `Barometer: ${fc[0].label} tomorrow${fc[1] ? ` · ${fc[1].label} after` : ''}` : '';
    const showIn = s.show.nextDay - s.day;
    const showTxt = showIn <= 0 ? 'The show is open today' : showIn === 1 ? 'The show opens tomorrow' : `Show in ${showIn} days`;
    const showHeat = unlocked(s, cfg, 'blackMarket') || s.heat > 0 || s.favour > 0;
    return `<div class="topbar-inner">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">✦</div>
        <div><div class="brand-title">The Glasshouse</div><div class="brand-sub">Glass · Steam · Quiet Ruin</div></div>
      </div>
      <div class="res-group" aria-label="Resources">
        <div class="res coins"><span class="res-label">Sovereigns</span><span class="res-value">${fmt(s.coins)}</span></div>
        <div class="res reknown"><span class="res-label">Reknown</span><span class="res-value">${fmt(Math.floor(s.reknown))}</span></div>
        <div class="res insight"><span class="res-label">Insight</span><span class="res-value">${fmt(s.insight.total)}<span class="sub">· ${esc(rank.name)}</span></span></div>
        ${this.strengthMonitorHtml()}
        ${showHeat ? `<div class="res favour"><span class="res-label">Favour</span><span class="res-value">${fmt(s.favour)}</span></div>
        <div class="res heat"><span class="res-label">Heat</span><span class="res-value">${one(s.heat)}</span></div>` : ''}
      </div>
      <div class="clock">
        <div class="clock-day"><strong>Day ${s.day}</strong> · ${esc(w.label)}</div>
        <div class="clock-weather"><span class="weather-dot" style="color:${w.colour};background:${w.colour}"></span>${esc(fcText)}</div>
        <div class="forecast">${esc(showTxt)}${showIn > 0 && s.showBanUntilDay > s.day ? ` · barred until Day ${s.showBanUntilDay}` : ''}</div>
      </div>
    </div>`;
  }

  renderNav() {
    const app = this.app, s = app.state, cfg = app.config;
    const showOpen = s.day === s.show.nextDay && s.showBanUntilDay <= s.day;
    const tabs = [
      ['glasshouse', 'Glasshouse', ''],
      ['arcade', 'Arcade', s.pendingShakedown ? '<span class="nav-badge">!</span>' : ''],
      ['show', 'The Show', showOpen ? '<span class="nav-badge gold">Open</span>' : (s.day === s.show.nextDay && s.showBanUntilDay > s.day ? '<span class="nav-badge">Barred</span>' : '')],
      ['post', 'The Post', (s.share && s.share.cards && s.share.cards.length) ? `<span class="nav-badge gold">${s.share.cards.length}</span>` : ''],
      ['bench', 'Bench', ''],
      ['ladder', 'The Ladder', ''],
    ];
    return `<div class="nav-inner">${tabs.map(([id, label, badge]) => `<button class="nav-tab${app.view === id ? ' active' : ''}" data-action="nav" data-view="${id}" ${app.view === id ? 'aria-current="page"' : ''}>${label}${badge}</button>`).join('')}</div>`;
  }

  renderAlerts() {
    const { config: cfg, state: s } = this.app;
    let out = '';
    if (s.pendingShakedown) {
      const cost = Math.ceil(s.heat / 2);
      out += `<div class="alert" role="status"><div class="alert-text"><b>A man in a good coat</b> is waiting by the boiler. He says he can make the Heat go away and keep the constable's book closed — for <b>${cost} Reknown</b>.</div>
        <div class="alert-actions"><button class="btn small primary" data-action="shakedown" data-accept="1" ${s.reknown < cost ? 'disabled' : ''}>Pay ${cost} Reknown</button><button class="btn small ghost" data-action="shakedown" data-accept="0">Refuse him</button></div></div>`;
    }
    if (s.sopor && s.sopor.active) {
      const item = cfg.items[s.sopor.wakeItem || 'reagent_salts'];
      const have = item ? (s.inventory.items[s.sopor.wakeItem || 'reagent_salts'] || 0) : 0;
      const uses = s.sopor.wakeUses || 1;
      out += `<div class="alert gold" role="status"><div class="alert-text"><b>The Sopor Lily’s haze.</b> Your eyelids are heavy and one intervention is lost today.${item ? ` ${have > 0 ? `${have} × ${esc(item.name)} in the cabinet.` : `You have no ${esc(item.name)}; the Apothecary sells it.`}` : ''}</div>
        ${item ? `<div class="alert-actions"><button class="btn small primary" data-action="wake-sopor" ${have < uses ? 'disabled' : ''}>Take ${esc(item.name)}</button></div>` : ''}</div>`;
    }
    if (s.snapBite && s.snapBite.days > 0) {
      out += `<div class="alert" role="status"><div class="alert-text"><b>A Snaresnap’s bite.</b> Your hand is bandaged; one intervention is lost today. It will heal by tomorrow.</div></div>`;
    }
    if (s.apprenticeRestDays > 0) {
      out += `<div class="alert" role="status"><div class="alert-text"><b>The apprentice is resting a bitten hand.</b> No routine watering for ${s.apprenticeRestDays} more night${s.apprenticeRestDays === 1 ? '' : 's'}.</div></div>`;
    }
    if (s.showBanUntilDay > s.day) {
      out += `<div class="alert gold" role="status"><div class="alert-text">Your name is off the show entries until <b>Day ${s.showBanUntilDay}</b>.</div></div>`;
    }
    return out;
  }

  renderView() {
    switch (this.app.view) {
      case 'arcade': return this.renderArcade();
      case 'show': return this.renderShow();
      case 'post': return this.renderPost();
      case 'bench': return this.renderBench();
      case 'ladder': return this.renderLadder();
      default: return this.renderGlasshouse();
    }
  }

  // ---------- glasshouse ----------
  renderGlasshouse() {
    if (this.app.roomFull !== false) return this.renderGlasshouseFull();
    return this.renderGlasshouseClassic();
  }

  // The compact dashboard layout: room on the left, care cards on the right.
  renderGlasshouseClassic() {
    const { config: cfg, state: s } = this.app;
    return `<div class="room-layout">
      <div class="room-col">
        <div class="room-frame">
          <div class="room-canvas-wrap"><canvas id="room-canvas" width="1120" height="640" aria-label="The interior of your glasshouse. Click a plant to open its 3D close-up, an old worktable to walk over to it, or its junk to tidy it away."></canvas></div>
          <button class="btn small room-expand" data-action="toggle-room-full" title="Open the full-screen glasshouse" aria-label="Open the full-screen glasshouse">⛶ Full screen</button>
        </div>
        <div class="room-caption"><span>Click a plant for its 3D close-up, an old table to walk over to it, or junk to tidy it away. The brass instruments read only what they are made to read.</span><span>${esc(R.weatherNow(s, cfg).label)} outside</span></div>
        ${this.renderBayStrip(false)}
      </div>
      <aside class="side-panel" aria-label="Specimen, instruments and interventions">
        ${this.renderSpecimenCard()}
        ${this.renderInstrumentCard()}
        ${this.renderInterventionCard()}
        ${this.renderJournalCard()}
        <div class="panel-foot"><span>Tenancy saved in this browser.</span><button class="btn tiny ghost" data-action="ask-wipe">Begin anew</button></div>
      </aside>
    </div>`;
  }

  // The full-screen glasshouse: the diorama fills the window, with a compact HUD,
  // a bottom dock and a slide-in care panel that can be opened over the scene.
  renderGlasshouseFull() {
    const app = this.app, focus = this._validRoomFocus();
    if (app.roomFocus && !focus) app.roomFocus = null;
    return `<div class="gh-stage" data-focus="${focus ? focus.kind : 'overview'}" data-drawer="${app.roomDrawer ? 'open' : 'closed'}">
      <div class="room-canvas-wrap gh-canvas-wrap"><canvas id="room-canvas" width="1120" height="640" aria-label="The full-screen interior of your glasshouse. Click an old worktable to walk over to it, a plant to visit its workbench, or loose junk to tidy it away."></canvas></div>
      <div class="gh-vignette" aria-hidden="true"></div>
      ${this.renderRoomHud()}
      <div class="gh-bottom">
        ${focus ? `<div class="gh-focus" id="gh-focus" aria-live="polite">${this.renderFocusCard(focus)}</div>` : `<div class="gh-tables" id="gh-tables" role="group" aria-label="Old worktables">${this.renderTableTray()}</div>`}
        ${!focus ? `<div class="gh-bays">${this.renderBayStrip(true)}</div>` : ''}
      </div>
      ${app.roomDrawer ? this.renderRoomDrawer() : ''}
      <div id="gh-hover" class="gh-hover" hidden><span class="gh-hover-where"></span><b class="gh-hover-label"></b></div>
    </div>`;
  }

  renderRoomHud() {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg), w = R.weatherNow(s, cfg), fc = R.forecast(s, cfg);
    const fcText = fc.length ? `Barometer: ${fc[0].label} tomorrow${fc[1] ? ` · ${fc[1].label} after` : ''}` : '';
    const showIn = s.show.nextDay - s.day;
    const showTxt = showIn <= 0 ? 'The show is open today' : showIn === 1 ? 'The show opens tomorrow' : `Show in ${showIn} days`;
    const showOpen = s.day === s.show.nextDay && s.showBanUntilDay <= s.day;
    const showHeat = unlocked(s, cfg, 'blackMarket') || s.heat > 0 || s.favour > 0;
    const tabs = [
      ['arcade', 'Arcade', s.pendingShakedown ? '<span class="nav-badge">!</span>' : ''],
      ['show', 'Show', showOpen ? '<span class="nav-badge gold">Open</span>' : (s.day === s.show.nextDay && s.showBanUntilDay > s.day ? '<span class="nav-badge">Barred</span>' : '')],
      ['post', 'Post', (s.share && s.share.cards && s.share.cards.length) ? `<span class="nav-badge gold">${s.share.cards.length}</span>` : ''],
      ['bench', 'Bench', ''],
      ['ladder', 'Ladder', ''],
    ];
    const drawer = !!this.app.roomDrawer;
    return `<header class="gh-hud" aria-label="Glasshouse overview">
      <div class="gh-hud-brand">
        <div class="brand"><div class="brand-mark" aria-hidden="true">✦</div><div><div class="brand-title">The Glasshouse</div><div class="brand-sub">Glass · Steam · Quiet Ruin</div></div></div>
        <div class="gh-hud-clock"><div class="clock-day"><strong>Day ${s.day}</strong> · ${esc(w.label)}</div><div class="forecast">${esc(fcText)}${fcText ? ' · ' : ''}${esc(showTxt)}</div></div>
      </div>
      <div class="res-group gh-res" aria-label="Resources">
        <div class="res coins"><span class="res-label">Sovereigns</span><span class="res-value">${fmt(s.coins)}</span></div>
        <div class="res reknown"><span class="res-label">Reknown</span><span class="res-value">${fmt(Math.floor(s.reknown))}</span></div>
        <div class="res insight"><span class="res-label">Insight</span><span class="res-value">${fmt(s.insight.total)}<span class="sub">· ${esc(rank.name)}</span></span></div>
        ${this.strengthMonitorHtml('gh-strength')}
        ${showHeat ? `<div class="res favour"><span class="res-label">Favour</span><span class="res-value">${fmt(s.favour)}</span></div><div class="res heat"><span class="res-label">Heat</span><span class="res-value">${one(s.heat)}</span></div>` : ''}
      </div>
      <nav class="gh-nav" aria-label="Other glasshouse views">${tabs.map(([id, label, badge]) => `<button class="gh-nav-btn" data-action="nav" data-view="${id}">${label}${badge}</button>`).join('')}</nav>
      <div class="gh-hud-actions">
        <button class="gh-pill${drawer ? ' active' : ''}" data-action="room-drawer" aria-expanded="${drawer}" title="${drawer ? 'Close the specimen, instruments and daily actions' : 'Open the specimen, instruments and daily actions'}">${drawer ? 'Close care panel' : 'Care panel'}</button>
        <button class="gh-pill ghost" data-action="toggle-room-full" title="Switch to the compact dashboard layout" aria-label="Leave the full-screen glasshouse for the dashboard layout">Dashboard</button>
      </div>
    </header>`;
  }

  renderTableTray() {
    const { state: s } = this.app;
    const buttons = OLD_TABLES.map((t) => {
      const done = oldTableTidied(s, t.index);
      return `<button class="gh-table-btn${done ? ' cleaned' : ''}" data-action="room-focus-table" data-index="${t.index}" aria-label="Go to old worktable ${t.numeral}, ${done ? 'tidied' : 'junk-strewn'}" title="Old worktable ${t.numeral} · ${done ? 'tidied' : 'junk-strewn'}"><span>${t.numeral}</span><i class="dot${done ? ' done' : ''}" aria-hidden="true"></i></button>`;
    }).join('');
    return `<span class="gh-tables-label">Old worktables</span>${buttons}<span class="gh-tables-note"><i class="gh-dot-key" aria-hidden="true"></i> cluttered · <i class="gh-dot-key done" aria-hidden="true"></i> tidied · click a table in the room or pick one to walk over</span>`;
  }

  renderFocusCard(focus) {
    const { config: cfg, state: s } = this.app;
    if (!focus) return '';
    if (focus.kind === 'table') {
      const t = OLD_TABLES[focus.index], done = oldTableTidied(s, focus.index);
      return `<div class="gh-focus-text">
          <div class="gh-eyebrow">Old worktable ${t.numeral} · ${esc(t.row)}</div>
          <div class="gh-focus-title">${done ? 'Swept clean' : 'Junk-strewn'} <span class="chip ${done ? 'good' : 'warn'}">${done ? 'Tidied' : 'Needs tidying'}</span></div>
          <p class="gh-focus-blurb">${done ? 'Bare boards, swept clean. Nothing left but the scratches and cup rings of old work.' : esc(t.junk)}</p>
        </div>
        <div class="gh-focus-buttons">
          <div class="gh-focus-nav" role="group" aria-label="Old worktables">
            <button class="btn small ghost" data-action="room-step" data-kind="table" data-dir="-1" title="Previous old worktable (Left arrow)" aria-label="Previous old worktable">‹ Prev</button>
            <button class="btn small ghost" data-action="room-step" data-kind="table" data-dir="1" title="Next old worktable (Right arrow)" aria-label="Next old worktable">Next ›</button>
          </div>
          ${done ? '' : `<button class="btn small primary" data-action="tidy-old-table" data-index="${focus.index}" title="Clear all the junk from this table. Housekeeping is free.">Tidy table</button>`}
          <button class="btn small ghost" data-action="room-overview">⌂ Overview</button>
        </div>`;
    }
    const i = focus.index, bed = s.beds[i], p = bed && bed.plant, bt = R.bedTypeOf(cfg, bed), spent = R.actionsLeft(s, cfg) <= 0;
    const nav = `<div class="gh-focus-nav" role="group" aria-label="Workbenches">
        <button class="btn small ghost" data-action="room-step" data-kind="bay" data-dir="-1" title="Previous workbench (Left arrow)" aria-label="Previous workbench">‹ Prev</button>
        <button class="btn small ghost" data-action="room-step" data-kind="bay" data-dir="1" title="Next workbench (Right arrow)" aria-label="Next workbench">Next ›</button>
      </div>`;
    if (!p) {
      return `<div class="gh-focus-text">
          <div class="gh-eyebrow">Workbench ${roman[i] || i + 1} · ${esc(R.bedName(s, i))}</div>
          <div class="gh-focus-title">Empty ${esc(bt.name.toLowerCase())} <span class="chip">Nothing planted</span></div>
          <p class="gh-focus-blurb">${esc(bt.desc)} Open the care panel to sow a seed or cutting here.</p>
        </div>
        <div class="gh-focus-buttons">${nav}<button class="btn small primary" data-action="room-drawer">Care panel</button><button class="btn small ghost" data-action="room-overview">⌂ Overview</button></div>`;
    }
    const name = R.plantDisplay(p, cfg), stage = R.stageFor(cfg, p.growth), cond = conditionInfo(p);
    return `<div class="gh-focus-text">
        <div class="gh-eyebrow">Workbench ${roman[i] || i + 1} · ${esc(bt.name)} · Bay ${roman[i] || i + 1}</div>
        <div class="gh-focus-title">${esc(name)} <span class="chip ${p.dead ? 'bad' : p.severity > 0 ? 'warn' : 'good'}">${esc(p.dead ? 'Dead' : stage.name)}</span>${!p.dead ? `<span class="gh-mini-stat">Growth ${Math.round(p.growth)}%</span><span class="gh-mini-stat ${cond.cls}">${esc(cond.word)}</span>` : ''}</div>
        <p class="gh-focus-blurb">${esc(p.dead ? 'Only a dry husk remains on the boards.' : R.glanceFor(cfg, p))}</p>
      </div>
      <div class="gh-focus-buttons">${nav}
        <button class="btn small primary" data-action="open-closeup" title="Open the 3D close-up of this plant and its pot">Inspect in 3D</button>
        ${!p.dead ? `<button class="btn small" data-action="act" data-act="water" ${spent ? 'disabled' : ''} title="${esc(cfg.actions.water.desc)}">Water</button><button class="btn small" data-action="act" data-act="mist" ${spent ? 'disabled' : ''} title="${esc(cfg.actions.mist.desc)}">Mist</button>` : ''}
        <button class="btn small ghost" data-action="room-overview">⌂ Overview</button>
      </div>`;
  }

  renderRoomDrawer() {
    const i = this.app.selectedBed;
    return `<aside class="gh-drawer" id="gh-drawer" aria-label="Care panel" tabindex="-1">
      <div class="gh-drawer-head"><span>Care panel · Bay ${roman[i] || i + 1}</span><button class="gh-drawer-close" data-action="room-drawer" aria-label="Close the care panel" title="Close the care panel">✕</button></div>
      ${this.renderSpecimenCard()}
      ${this.renderInstrumentCard()}
      ${this.renderInterventionCard()}
      ${this.renderJournalCard()}
      <div class="panel-foot"><span>Tenancy saved in this browser.</span><button class="btn tiny ghost" data-action="ask-wipe">Begin anew</button></div>
    </aside>`;
  }

  renderBayStrip(focusable = false) {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg);
    const items = s.beds.map((bed, i) => {
      const p = bed.plant; const bt = R.bedTypeOf(cfg, bed);
      const name = p ? R.plantDisplay(p, cfg) : `Empty ${bt.name.toLowerCase()}`;
      const sub = p ? (p.dead ? 'Dead' : R.stageFor(cfg, p.growth).name) : bt.name;
      const barCol = p ? (p.dead ? '#7a5a50' : p.severity > 0 ? '#d08a58' : '#8db9a5') : '#4a3f30';
      const barW = p ? Math.max(3, Math.round(p.vigour)) : 0;
      return `<button class="bay-chip${this.app.selectedBed === i ? ' active' : ''}" data-action="${focusable ? 'room-focus-bay' : 'select-bed'}" data-bed="${i}" aria-pressed="${this.app.selectedBed === i}">
        <span class="chip-top"><span class="chip-name">${esc(name)}</span><span class="chip">${roman[i] || i + 1}</span></span>
        <span class="chip-sub">${esc(sub)}${bt.name !== 'Glass Bay' ? ` · ${esc(bt.name)}` : ''}</span>
        ${p && !p.dead ? `<span class="tiny-meter"><span style="width:${barW}%;background:${barCol}"></span></span>` : ''}
      </button>`;
    }).join('');
    const slot = R.nextBedSlot(s, cfg);
    let buildBtn = '';
    if (slot) {
      const ok = rank.n >= slot.rankReq;
      buildBtn = `<button class="bay-chip" data-action="ask-build" style="flex:0 1 168px;justify-content:center;align-items:flex-start;">
        <span class="chip-top"><span class="chip-name">${ok ? 'Build a bay' : `Next bay · Rank ${slot.rankReq}`}</span><span class="chip">+</span></span>
        <span class="chip-sub">${ok ? `from ${Math.min(...Object.entries(cfg.bedTypes).filter(([id, bt]) => R.bedUnlocked(s, cfg, id)).map(([id, bt]) => Math.round(slot.cost * bt.costMul)))} sovereigns` : esc(rank.n >= 9 ? 'Curator opens the annexe' : 'Journeyman Grower')}</span>
      </button>`;
    }
    return `<div class="bay-strip" aria-label="Bays">${items}${buildBtn}</div>`;
  }

  renderSpecimenCard() {
    const { config: cfg, state: s } = this.app;
    const i = this.app.selectedBed; const bed = s.beds[i];
    if (!bed) return '';
    const bt = R.bedTypeOf(cfg, bed); const p = bed.plant;
    const spent = R.actionsLeft(s, cfg) <= 0;
    let inner = '';
    if (!p) {
      inner += `<div class="specimen-head"><div><h2 class="plant-name">Empty soil</h2><div class="plant-latin">${esc(bt.name)} · ${esc(R.bedName(s, i))}</div></div></div>`;
      inner += `<p class="glance">Bare soil, raked and waiting. ${esc(bt.desc)}</p>`;
      const seeds = s.seeds.map((e, idx) => this.stockPickRow('seed', idx, e)).join('');
      const cuts = s.cuttings.map((e, idx) => this.stockPickRow('cutting', idx, e)).join('');
      if (!s.seeds.length && !s.cuttings.length) inner += `<p class="empty-note">No seed or cutting in your keeping. The Seedsman sells packets; cuttings can be taken from a living specimen.</p>`;
      if (seeds) inner += `<div class="card-title" style="margin-top:10px">Seed packets</div><div class="stock-pick">${seeds}</div>`;
      if (cuts) inner += `<div class="card-title" style="margin-top:10px">Cuttings</div><div class="stock-pick">${cuts}</div>`;
      return `<section class="panel-card" aria-label="Specimen">${inner}</section>`;
    }
    const sp = R.speciesOf(cfg, p); const stage = R.stageFor(cfg, p.growth); const name = R.plantDisplay(p, cfg);
    const cond = conditionInfo(p); const rarity = p.rarity || sp.rarity;
    const latin = p.cultivar ? `Grafted from ${p.cultivar.parents ? p.cultivar.parents.join(' × ') : 'a cutting'}` : sp.latin;
    inner += `<div class="specimen-head"><div><h2 class="plant-name">${esc(name)}</h2><div class="plant-latin">${esc(latin)}</div></div>
      <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end"><span class="chip ${p.dead ? 'bad' : p.severity > 0 ? 'warn' : 'good'}">${esc(p.dead ? 'Dead' : stage.name)}</span>${p.modified ? '<span class="chip dark">Implanted</span>' : ''}</div></div>`;
    if (p.cultivar) inner += `<p class="glance" style="margin-bottom:2px"><span class="chip gold">Cultivar</span> ${esc(p.cultivar.name)} — ${esc(sp.name)} · generation ${p.cultivar.generation || 1}</p>`;
    inner += `<p class="glance">${esc(R.glanceFor(cfg, p))}</p>`;
    if (!p.dead) {
      inner += `<div class="meter-row"><span>Growth</span><div class="meter"><div class="meter-fill gold" style="width:${pct(p.growth)}"></div></div><span class="val">${Math.round(p.growth)}%</span></div>`;
      inner += `<div class="meter-row"><span>Condition</span><div class="meter"><div class="meter-fill" style="width:${pct(p.vigour)}"></div></div><span class="val ${cond.cls}">${esc(cond.word)}</span></div>`;
      inner += `<div class="traits">
        <span class="chip gold">Rarity ${'◆'.repeat(Math.min(7, rarity))}</span>
        <span class="chip">Bloom form ${Math.round(p.traits.bloomSize || 0)}</span>
        <span class="chip">Scent ${Math.round(p.traits.scent || 0)}</span>
        <span class="chip">Variegation ${Math.round(p.traits.variegation || 0)}%</span>
        <span class="chip">Hardiness ${Math.round(p.traits.hardiness || 0)}</span>
        ${p.lure ? '<span class="chip gold">Show lure</span>' : ''}
        ${p.wardDays > 0 ? `<span class="chip good">Warded ${p.wardDays}d</span>` : ''}
      </div>`;
      (p.implants || []).forEach((id) => { inner += `<span class="chip dark" style="margin-top:6px">${esc(cfg.items[id] ? cfg.items[id].name : id)}</span> `; });
      inner += `<p class="note-line">${esc(sp.mechanic)}${sp.illegal ? ' <span class="bad">Illegal to grow in daylight.</span>' : ''}</p>`;
      // pests
      const pests = (p.pests || []).filter((x) => x.count > 0);
      if (pests.length) {
        inner += `<div class="pest-block"><div class="card-title" style="margin-bottom:6px;color:#e3a98f">Pests upon it</div>`;
        for (const pe of pests) {
          const def = cfg.pests.list[pe.pestId];
          inner += `<div class="pest-row"><span class="pest-name">${esc(def.name)} × ${pe.count}</span><button class="btn tiny" data-action="capture-start" data-bed="${i}" data-pest="${esc(pe.pestId)}" ${spent ? 'disabled' : ''}>Catch one</button></div>`;
        }
        inner += `<p class="note-line">A capture uses one intervention. ${s.tools.net ? 'Your fine net is ready.' : 'Bare hands are clumsy — the Blacksmith sells nets.'}</p></div>`;
      }
      // item quick use
      const usable = Object.entries(s.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.items[id] && cfg.items[id].use && ['heal', 'growth', 'trap', 'lure'].includes(cfg.items[id].use.type));
      if (usable.length) {
        inner += `<div class="card-title" style="margin-top:12px">From the cabinet</div><div class="specimen-actions">`;
        for (const [id, n] of usable) {
          const it = cfg.items[id];
          const disabled = spent || (it.use.type === 'trap' && R.pestCount(p) === 0);
          inner += `<button class="btn small" data-action="item-use" data-item="${id}" ${disabled ? 'disabled' : ''} title="${esc(it.desc)}">${esc(it.name)} ×${n}</button>`;
        }
        inner += `</div>`;
      }
    }
    // specimen actions
    inner += `<div class="specimen-actions">`;
    inner += `<button class="btn small primary" data-action="open-closeup" title="Open the 3D close-up of this plant and its pot">View in 3D</button>`;
    if (p.dead) {
      inner += `<button class="btn small danger" data-action="clear-bed">Clear the husk</button>`;
    } else {
      const canCut = p.growth >= cfg.grafting.cuttingGrowthMin && !spent;
      inner += `<button class="btn small" data-action="take-cutting" ${canCut ? '' : 'disabled'} title="Take a cutting to plant elsewhere or sell. Costs one intervention.">Take cutting</button>`;
      if (unlocked(s, cfg, 'propagation')) {
        const canSeed = R.isBloom(cfg, p) && !spent;
        inner += `<button class="btn small" data-action="take-seed" ${canSeed ? '' : 'disabled'} title="Collect seed from a specimen in bloom. Costs one intervention.">Collect seed</button>`;
      }
    }
    inner += `</div>`;
    return `<section class="panel-card" aria-label="Specimen">${inner}</section>`;
  }

  stockPickRow(kind, idx, e) {
    const { config: cfg, state: s } = this.app; const sp = cfg.species[e.species];
    const traits = e.traits || sp.traits;
    const label = `${e.cultivar ? `${e.cultivar} · ` : ''}${sp.name}`;
    return `<div class="stock-pick-row"><div><div>${esc(label)}</div><small>${kind === 'seed' ? 'Seed packet' : 'Cutting'} · bloom form ${Math.round(traits.bloomSize || 0)} · scent ${Math.round(traits.scent || 0)}</small></div><button class="btn tiny" data-action="plant" data-kind="${kind}" data-index="${idx}">Plant</button></div>`;
  }

  renderInstrumentCard() {
    const { config: cfg, state: s } = this.app;
    const i = this.app.selectedBed; const bed = s.beds[i]; const p = bed && bed.plant;
    const active = this.app.instrument;
    const btn = (id, ico, label) => `<button class="instrument-btn${active === id ? ' active' : ''}" data-action="instrument" data-instrument="${id}" aria-pressed="${active === id}"><span class="ico" aria-hidden="true">${ico}</span>${label}</button>`;
    let readout = '';
    if (!active) readout = `<div class="readout-hint">Three instruments hang on the brass rail. Each tells the truth, and only part of it.</div>`;
    else if (active === 'lens') {
      const lines = R.lensReading(s, cfg, p);
      readout = `<div class="readout-title">Brass lens · leaf, stem and soil</div><div class="readout-lines">${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
    } else if (active === 'hygrometer') {
      if (!p) readout = `<div class="readout-title">Hygrometer · soil moisture</div><div class="readout-hint">The probe stands in empty soil.</div>`;
      else if (p.dead) readout = `<div class="readout-title">Hygrometer · soil moisture</div><div class="readout-hint">The soil around the husk is ${R.wordFor(cfg, 'moisture', p.moisture).toLowerCase()}.</div>`;
      else readout = `<div class="readout-title">Hygrometer · soil moisture</div><div class="dial-wrap">${svgDial(p.moisture)}<div><div class="dial-word">${esc(R.wordFor(cfg, 'moisture', p.moisture))}</div><div class="dial-sub">Moisture in the soil, read at the root.</div></div></div>`;
    } else if (active === 'dial') {
      if (!p) readout = `<div class="readout-title">Tell-tale dial · bed warmth</div><div class="readout-hint">The tell-tale flask stands dry in an empty bay.</div>`;
      else readout = `<div class="readout-title">Tell-tale dial · bed warmth</div><div class="dial-wrap">${svgDial(p.warmth)}<div><div class="dial-word">${esc(p.dead ? 'Cold' : R.wordFor(cfg, 'warmth', p.warmth))}</div><div class="dial-sub">${p.dead ? 'The bay has no warmth worth speaking of.' : 'Warmth in the bay, under glass.'}</div></div></div>`;
    }
    return `<section class="panel-card" aria-label="Instruments">
      <div class="card-title">Instruments</div>
      <div class="instrument-row">${btn('lens', '⌕', 'Brass lens')}${btn('hygrometer', '◔', 'Hygrometer')}${btn('dial', '◉', 'Tell-tale dial')}</div>
      <div class="readout" aria-live="polite">${readout}</div>
    </section>`;
  }

  renderInterventionCard() {
    const { config: cfg, state: s } = this.app;
    const i = this.app.selectedBed; const bed = s.beds[i]; const p = bed && bed.plant;
    const max = R.dayCapacity(s, cfg); const left = R.actionsLeft(s, cfg);
    const spent = left <= 0;
    const lostNote = max < cfg.day.interventionsPerDay
      ? (s.sopor && s.sopor.active && s.snapBite && s.snapBite.days > 0
        ? ' The Sopor haze and a bandaged hand cost you both lost interventions.'
        : s.sopor && s.sopor.active
          ? ' The Sopor haze costs you one intervention.'
          : ' A bandaged hand costs you one intervention.')
      : '';
    const pips = Array.from({ length: max }, (_, k) => `<span class="pip${k < left ? ' filled' : ''}"></span>`).join('');
    const noPlant = !p || p.dead;
    const valveOk = unlocked(s, cfg, 'pressureBudget');
    const valve = cfg.boiler.valves[String(s.boiler.valve)];
    const demand = R.totalSteamDemand(s, cfg);
    const vbtns = [1, 2, 3].map((v) => `<button class="valve-btn${s.boiler.valve === v ? ' active' : ''}" data-action="valve" data-valve="${v}" ${valveOk ? '' : 'disabled'} title="${esc(cfg.boiler.valves[String(v)].desc)}">${esc(cfg.boiler.valves[String(v)].name)}</button>`).join('');
    return `<section class="panel-card" aria-label="Interventions">
      <div class="card-title">Daily strength <span class="strength-meter" title="${left} of ${max} interventions left today"><span class="pips">${pips}</span><span class="strength-count">${left} / ${max}</span></span></div>
      <div class="actions-grid">
        <button class="btn" data-action="act" data-act="water" ${spent || noPlant ? 'disabled' : ''} title="${esc(cfg.actions.water.desc)}"><span class="ico" aria-hidden="true">💧</span>Water<span class="cost">to the root</span></button>
        <button class="btn" data-action="act" data-act="mist" ${spent || noPlant ? 'disabled' : ''} title="${esc(cfg.actions.mist.desc)}"><span class="ico" aria-hidden="true">༄</span>Mist<span class="cost">cool the air</span></button>
        <button class="btn" data-action="act" data-act="stoke" ${spent || s.boiler.coal < cfg.boiler.stoke.coal || s.boiler.pressure >= 100 ? 'disabled' : ''} title="${esc(cfg.actions.stoke.desc)}"><span class="ico" aria-hidden="true">♨</span>Stoke<span class="cost">coal ${s.boiler.coal}</span></button>
      </div>
      <div class="valve-row" role="group" aria-label="Boiler valve">${vbtns}</div>
      <p class="note-line">${valveOk ? `Valve: ${esc(valve.name)}. ${esc(valve.desc)} Bed demand ${one(demand)}. Boiler pressure ${Math.round(s.boiler.pressure)}.` : `Boiler pressure ${Math.round(s.boiler.pressure)} · coal ${s.boiler.coal}. The pressure budget and bed valves open at Rank 5 (Graftsmith); until then the fire warms every bay alike.`}</p>
      <button class="btn primary full big end-day" data-action="end-day">End the day</button>
      <p class="note-line">${spent ? "The day's strength is spent. End the day and take your rest." : `${left} intervention${left === 1 ? '' : 's'} left today. Instruments cost nothing but time.`}${lostNote}</p>
    </section>`;
  }

  renderJournalCard() {
    const s = this.app.state;
    const items = s.journal.slice(-14).reverse().map((j) => `<li class="journal-item k-${esc(j.kind || 'note')}"><span class="journal-day">D${j.day}</span><span class="journal-text">${esc(j.text)}</span></li>`).join('');
    return `<section class="panel-card" aria-label="Journal">
      <div class="card-title">The day's ledger</div>
      <ul class="journal">${items || '<li class="empty-note">Nothing yet worth the ink.</li>'}</ul>
    </section>`;
  }

  // ---------- modal & toast ----------
  renderModal() {
    const app = this.app;
    if (app.capture) return this.renderCaptureModal();
    const m = app.modal;
    if (!m) return '';
    if (m.type === 'build') return this.renderBuildModal();
    if (m.type === 'tenancy-confirm') {
      const what = m.weekly ? `the Weekly Tenancy for ${esc(m.weekly.id)}` : 'another grower’s tenancy';
      return `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Begin a new tenancy">
        <h3 class="modal-title">Take up ${what}?</h3>
        <div class="modal-body"><p>You will begin that glasshouse from Day 1: the same seed, the same hidden start and the same weather as everyone else on its code. Your present tenancy (Day ${this.app.state.day}) is abandoned, with every plant, sovereign and rank of Insight in it.</p>
        <p><code class="share-code">${esc(m.code)}</code></p></div>
        <div class="modal-actions"><button class="btn ghost" data-action="modal-close">Keep my glasshouse</button><button class="btn primary" data-action="accept-tenancy">Begin the new tenancy</button></div>
      </div></div>`;
    }
    if (m.type === 'invite') {
      const inv = m.invite;
      return `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Tenancy invitation">
        <h3 class="modal-title">An invitation to a tenancy</h3>
        <div class="modal-body"><p>Someone has sent you the code below. Accept it and you begin the very same glasshouse as they did: the same hidden start, the same weather and the same rivals, from Day 1.</p>
        <p>Your present tenancy (Day ${this.app.state.day}) would be abandoned.</p>
        <p><code class="share-code">${esc(inv.code)}</code></p></div>
        <div class="modal-actions"><button class="btn ghost" data-action="modal-close">Decline</button><button class="btn primary" data-action="accept-invite">Accept the tenancy</button></div>
      </div></div>`;
    }
    if (m.type === 'invite-error') {
      return `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Invitation could not be read">
        <h3 class="modal-title">That invitation will not open</h3>
        <div class="modal-body"><p>${esc(m.message)}</p><p>Your present glasshouse has not been touched.</p></div>
        <div class="modal-actions"><button class="btn primary" data-action="modal-close">Close</button></div>
      </div></div>`;
    }
    if (m.type === 'wipe') {
      return `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Begin anew">
        <h3 class="modal-title">Begin anew?</h3>
        <div class="modal-body"><p>This abandons the present tenancy: every plant, every sovereign, every rank of Insight. The glasshouse does not remember you, and the dead are not returned.</p></div>
        <div class="modal-actions"><button class="btn ghost" data-action="modal-close">Keep my glasshouse</button><button class="btn danger" data-action="confirm-wipe">Begin anew</button></div>
      </div></div>`;
    }
    return '';
  }

  renderBuildModal() {
    const { config: cfg, state: s } = this.app;
    const slot = R.nextBedSlot(s, cfg);
    const rank = rankFor(s.insight.total, cfg);
    const index = s.beds.length;
    if (!slot) return `<div class="modal-backdrop"><div class="modal"><h3 class="modal-title">The house is full</h3><div class="modal-body"><p>Eight bays stand under glass, and the glasshouse can hold no more.</p></div><div class="modal-actions"><button class="btn primary" data-action="modal-close">Close</button></div></div></div>`;
    const rankOk = rank.n >= slot.rankReq;
    const types = Object.entries(cfg.bedTypes).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
    let rows = '';
    for (const [id, bt] of types) {
      const unlockedType = R.bedUnlocked(s, cfg, id);
      const cost = Math.round(slot.cost * (bt.costMul || 1));
      const can = rankOk && unlockedType && s.coins >= cost;
      let status;
      if (!unlockedType) {
        const need = cfg.unlocks[bt.unlock];
        const r = cfg.ranks.find((x) => x.n === need);
        status = `<span class="chip">Rank ${need} · ${esc(r ? r.name : '')}</span>`;
      } else if (!rankOk) {
        status = `<span class="chip">${index < 4 ? 'Rank 4 · Journeyman Grower' : 'Rank 9 · Curator'}</span>`;
      } else {
        status = `<button class="btn small${can ? ' primary' : ''}" data-action="build-bed" data-type="${id}" ${can ? '' : 'disabled'}>Build · ${fmt(cost)}</button>`;
      }
      rows += `<div class="bed-option${rankOk && unlockedType ? '' : ' locked'}"><div><b>${esc(bt.name)}</b><small>${esc(bt.desc)}</small></div><div>${status}</div></div>`;
    }
    const note = !rankOk ? (slot.rankReq === 4 ? 'The frame for a third bay is raised at Rank 4 — Journeyman Grower.' : `The annexe opens at Rank ${slot.rankReq} — Curator.`) : `Next bay: ${index < 4 ? 'in the main house' : 'in the annexe'}. Your purse holds ${fmt(s.coins)} sovereigns.`;
    return `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Build a bay">
      <h3 class="modal-title">Build a bay</h3>
      <div class="modal-body"><p class="note-line" style="margin-top:0">${esc(note)}</p>${rows}</div>
      <div class="modal-actions"><button class="btn ghost" data-action="modal-close">Close</button></div>
    </div></div>`;
  }

  renderCaptureModal() {
    const cap = this.app.capture; const { config: cfg, state: s } = this.app;
    const def = cfg.pests.list[cap.pestId];
    const zones = R.captureZones(s, cfg, cap.lamp);
    const livePct = Math.round(zones.live * 100), killPct = Math.round((zones.killEnd - zones.killStart) * 100);
    const lamps = s.inventory.items.pheromone_lamp || 0;
    let body = '';
    if (cap.result) {
      const cls = cap.result.outcome === 'live' ? 'gold' : cap.result.outcome === 'kill' ? 'warn' : '';
      body = `<div class="banner ${cls}">${esc(cap.result.message)}</div>`;
    } else {
      body = `<div class="capture-stage"><canvas id="capture-canvas" width="1280" height="300" aria-label="Timing bar: strike in the teal band for a live capture"></canvas></div>
        <div class="capture-legend"><span><span class="legend-dot" style="background:#4b9a8a"></span>Live capture · ${livePct}% · intact parts</span><span><span class="legend-dot" style="background:#a35a32"></span>Killed · ${killPct}% · scraps</span><span><span class="legend-dot" style="background:#3a322a"></span>Escapes</span></div>
        <p class="note-line">Strike when the needle crosses the teal band (or press Space). A live capture fills the Pest Codex and leaves every part intact.${s.tools.net ? ' Your fine net widens the band.' : ''}${s.tools.tweezers ? ' Your tweezers help a little.' : ''}</p>
        ${lamps > 0 ? `<button class="btn small${cap.lamp ? ' active' : ''}" data-action="capture-lamp-toggle">${cap.lamp ? 'Pheromone lamp lit' : `Light a pheromone lamp (${lamps})`} · +${Math.round(cfg.pests.capture.lampBonus * 100)}% live band</button>` : ''}`;
    }
    return `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Capture a ${esc(def.name)}">
      <h3 class="modal-title">Catching a ${esc(def.name)}</h3>
      <div class="modal-body"><p style="margin-top:0">${esc(def.desc)}</p>${body}</div>
      <div class="modal-actions">
        ${cap.result ? `<button class="btn primary" data-action="capture-close">Continue</button>` : `<button class="btn ghost" data-action="capture-close">Step back</button><button class="btn primary big" data-action="capture-strike">Strike!</button>`}
      </div>
    </div></div>`;
  }

  _drawCapture() {
    const cap = this.app.capture; const cv = document.getElementById('capture-canvas'); if (!cv) return;
    const g = cv.getContext('2d'); const Wd = 640, Hd = 150;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, Wd, Hd);
    const bg = g.createLinearGradient(0, 0, 0, Hd); bg.addColorStop(0, '#17110c'); bg.addColorStop(1, '#0a0706');
    g.fillStyle = bg; g.fillRect(0, 0, Wd, Hd);
    const { config: cfg, state: s } = this.app;
    const zones = R.captureZones(s, cfg, cap.lamp);
    const x0 = 26, x1 = Wd - 26, w = x1 - x0, y = 62, h = 46;
    g.fillStyle = 'rgba(255,240,210,0.05)'; g.fillRect(x0, y, w, h);
    // kill band
    g.fillStyle = 'rgba(163,90,50,0.6)'; g.fillRect(x0 + zones.killStart * w, y, (zones.killEnd - zones.killStart) * w, h);
    // live band
    const lg = g.createLinearGradient(0, y, 0, y + h); lg.addColorStop(0, '#63b8a5'); lg.addColorStop(1, '#2f7a6c');
    g.fillStyle = lg; g.fillRect(x0 + zones.liveStart * w, y, (zones.liveEnd - zones.liveStart) * w, h);
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x0 + zones.liveStart * w, y, (zones.liveEnd - zones.liveStart) * w, 3);
    g.strokeStyle = 'rgba(232,200,131,0.35)'; g.lineWidth = 1.2; g.strokeRect(x0, y, w, h);
    for (let k = 0; k <= 20; k++) { const x = x0 + (k / 20) * w; g.fillStyle = 'rgba(201,164,92,0.3)'; g.fillRect(x, y + h, 1, k % 5 === 0 ? 8 : 4); }
    g.textAlign = 'center'; g.font = '600 11px "Segoe UI", system-ui, sans-serif';
    g.fillStyle = 'rgba(236,203,136,0.75)'; g.fillText('THE NEEDLE SWEEPS · STRIKE IN THE TEAL BAND', Wd / 2, 30);
    g.fillStyle = 'rgba(160,235,220,0.9)'; g.fillText('LIVE', x0 + (zones.liveStart + zones.liveEnd) / 2 * w, y + h + 24);
    g.fillStyle = 'rgba(240,170,120,0.75)'; g.fillText('KILL', x0 + (zones.killStart + zones.killEnd) / 2 * w, y - 10);
    g.fillStyle = 'rgba(190,175,150,0.55)'; g.fillText('MISS', x0 + Math.min(zones.killStart, 0.06) * w + 12, y - 10);
    // marker
    if (!cap.result) {
      const sweep = cfg.pests.capture.sweepSeconds;
      const elapsed = Math.max(0, performance.now() - cap.startedAt - 400) / 1000;
      const u = (elapsed % (sweep * 2)) / sweep; cap.pos = u <= 1 ? u : 2 - u;
    }
    const mx = x0 + cap.pos * w;
    g.strokeStyle = cap.result ? 'rgba(255,233,184,0.4)' : '#ffe9b8'; g.lineWidth = 3; g.beginPath(); g.moveTo(mx, y - 16); g.lineTo(mx, y + h + 14); g.stroke();
    g.fillStyle = cap.result ? 'rgba(255,233,184,0.5)' : '#ffe9b8'; g.beginPath(); g.moveTo(mx, y - 16); g.lineTo(mx - 7, y - 28); g.lineTo(mx + 7, y - 28); g.closePath(); g.fill();
    if (cap.result) {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, Wd, Hd);
    }
  }

  renderToast() {
    const s = this.app.state, cfg = this.app.config;
    if (!s.pendingRankUp) return '';
    const r = cfg.ranks.find((x) => x.n === s.pendingRankUp);
    if (!r) return '';
    return `<div class="toast" role="status"><div class="toast-eyebrow">Insight · ${fmt(s.insight.total)} in all</div><div class="toast-title">Rank ${r.n} — ${esc(r.name)}</div><div class="toast-text">${esc(r.opens)}</div><button class="btn small" data-action="dismiss-rank">Noted</button></div>`;
  }

  // ---------- arcade ----------
  itemDescription(cfg, s, item) { return shopItemDescription(cfg, s, item); }

  stockRows(keeperId) {
    const { config: cfg, state: s } = this.app;
    const keeper = cfg.shops.list[keeperId];
    if (!keeper || !keeper.stock) return '';
    const rank = rankFor(s.insight.total, cfg).n;
    return keeper.stock.map((item) => {
      const left = s.shop.stock[keeperId] ? (s.shop.stock[keeperId][item.id] || 0) : 0;
      const price = R.shopPrice(s, cfg, keeperId, item);
      const rankOk = rank >= (keeper.rankReq || 1) && rank >= (item.rankReq || 1);
      let reason = '';
      if (!rankOk) reason = `Rank ${item.rankReq || keeper.rankReq}`;
      else if (left <= 0) reason = 'Sold out';
      else if (s.coins < price) reason = 'Too dear';
      const already = item.kind === 'tool' && s.tools[item.toolId];
      const cut = price < item.price ? ` <span class="muted small" title="Keeper relationship discount">was ${fmt(item.price)}</span>` : '';
      return `<div class="stock-row">
        <div class="stock-info"><div class="stock-name">${esc(item.name)}${already ? ' <span class="chip good">Owned</span>' : ''}</div><div class="stock-desc">${esc(this.itemDescription(cfg, s, item))}</div></div>
        <div class="stock-side"><span class="price">${fmt(price)} sovereigns${cut}</span><span class="stock-left">${left > 0 ? `${left} left this cycle` : 'none left'}</span>
          <button class="btn small${!reason ? ' primary' : ''}" data-action="buy" data-keeper="${keeperId}" data-item="${item.id}" ${!reason && !already ? '' : 'disabled'}>${already ? 'Owned' : reason || 'Buy'}</button></div>
      </div>`;
    }).join('');
  }

  renderArcade() {
    // The Arcade opens as a row of full-screen, walk-in 3D shops; the plain ledger page
    // remains one click away (Plain view) and as the fallback if WebGL cannot start.
    if (this.app.arcadeFull !== false && !this._threeShopUnavailable) return this.renderArcadeFull();
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg).n;
    const order = KEEPER_ORDER;
    let tab = this.app.arcadeTab || 'stall';
    if (!order.includes(tab)) tab = 'stall';
    const keeper = cfg.shops.list[tab];
    if (rank < keeper.rankReq) tab = 'stall';
    const tabs = order.map((id) => {
      const k = cfg.shops.list[id]; const locked = rank < k.rankReq;
      return `<button class="arcade-tab${tab === id ? ' active' : ''}${locked ? ' locked' : ''}" data-action="arcade-tab" data-tab="${id}">${esc(k.tab || k.name)}${locked ? ` · R${k.rankReq}` : ''}</button>`;
    }).join('');
    return `<div class="view-head"><div class="view-head-row"><div><h1 class="view-title">The Arcade</h1><div class="view-sub">Shops under iron and glass. Stock restocks on the show cycle${s.day >= s.shop.restockDay ? '' : ` — next on Day ${s.shop.restockDay}`}. Each keeper remembers how they have been treated.</div></div><button class="btn small arcade-3d-btn" data-action="toggle-arcade-full" title="Walk into the shops in 3D">✦ Visit the shops in 3D</button></div></div>
      <div class="arcade-tabs" role="tablist" aria-label="Keepers">${tabs}</div>
      <section class="card arcade-card" role="tabpanel">${this._arcadeInner(tab)}</section>`;
  }

  // The keeper whose shop should be shown: the chosen tab if it is unlocked, else the stall.
  _shopKeeper() {
    const app = this.app, s = app.state, cfg = app.config;
    const tab = app.arcadeTab || 'stall';
    if (!KEEPER_ORDER.includes(tab)) return 'stall';
    return keeperAvailable(s, cfg, tab) ? tab : 'stall';
  }

  // Full-screen 3D Arcade: one lit shop diorama per keeper, a clickable counter, and a
  // slide-in ledger carrying every stock row and trade button that the plain view has.
  renderArcadeFull() {
    const app = this.app, cfg = app.config, s = app.state;
    const keeperId = this._shopKeeper(); app.arcadeTab = keeperId;
    const k = cfg.shops.list[keeperId];
    const sel = app.shopSel && app.shopSel.keeper === keeperId ? computeHotspots(s, cfg, keeperId).find((h) => h.id === app.shopSel.id) || null : null;
    if (!sel) app.shopSel = null;
    return `<div class="shop-stage gh-stage" data-drawer="${app.shopDrawer ? 'open' : 'closed'}" data-keeper="${keeperId}">
      <div class="room-canvas-wrap gh-canvas-wrap shop-canvas-wrap"><canvas id="shop-canvas" width="1120" height="640" aria-label="The ${esc(k.name)} in 3D. Click goods on the counter to buy or sell them. Left and right arrows walk between shops; the ledger lists everything in text."></canvas></div>
      <div class="gh-vignette" aria-hidden="true"></div>
      ${this.renderShopHud(k)}
      <div class="shop-flash" id="shop-flash" aria-live="polite"></div>
      <div class="gh-bottom shop-bottom">
        <div class="gh-focus shop-focus" id="shop-focus" aria-live="polite">${this._shopFocusCard(sel, keeperId)}</div>
        <div class="gh-tables shop-tabs" role="tablist" aria-label="Shops">${this.renderShopTabs(keeperId)}</div>
      </div>
      ${app.shopDrawer ? this.renderShopDrawer(keeperId) : ''}
      <div id="gh-hover" class="gh-hover" hidden><span class="gh-hover-where"></span><b class="gh-hover-label"></b></div>
    </div>`;
  }

  renderShopHud(k) {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg), w = R.weatherNow(s, cfg);
    const showHeat = unlocked(s, cfg, 'blackMarket') || s.heat > 0 || s.favour > 0;
    const drawer = !!this.app.shopDrawer;
    const tabs = [['glasshouse', 'Glasshouse', ''], ['show', 'Show', ''], ['post', 'Post', ''], ['bench', 'Bench', ''], ['ladder', 'Ladder', '']];
    return `<header class="gh-hud shop-hud" aria-label="Arcade overview">
      <div class="gh-hud-brand">
        <div class="brand"><div class="brand-mark" aria-hidden="true">✦</div><div><div class="brand-title">The Arcade</div><div class="brand-sub">${esc(k.name)} · ${esc(k.keeper || 'Shops under iron and glass')}</div></div></div>
        <div class="gh-hud-clock"><div class="clock-day"><strong>Day ${s.day}</strong> · ${esc(w.label)} · ${esc(rank.name)}</div><div class="forecast">${s.day >= s.shop.restockDay ? 'Stock is fresh today' : `Restocks on Day ${s.shop.restockDay}`} · ${esc(k.tagline || '')}</div></div>
      </div>
      <div class="res-group gh-res" aria-label="Resources">
        <div class="res coins"><span class="res-label">Sovereigns</span><span class="res-value">${fmt(s.coins)}</span></div>
        <div class="res reknown"><span class="res-label">Reknown</span><span class="res-value">${fmt(Math.floor(s.reknown))}</span></div>
        <div class="res insight"><span class="res-label">Insight</span><span class="res-value">${fmt(s.insight.total)}<span class="sub">· ${esc(rank.name)}</span></span></div>
        ${this.strengthMonitorHtml('gh-strength')}
        ${showHeat ? `<div class="res favour"><span class="res-label">Favour</span><span class="res-value">${fmt(s.favour)}</span></div><div class="res heat"><span class="res-label">Heat</span><span class="res-value">${one(s.heat)}</span></div>` : ''}
      </div>
      <nav class="gh-nav" aria-label="Other glasshouse views">${tabs.map(([id, label]) => `<button class="gh-nav-btn" data-action="nav" data-view="${id}">${label}</button>`).join('')}</nav>
      <div class="gh-hud-actions">
        <button class="gh-pill${drawer ? ' active' : ''}" data-action="shop-ledger" aria-expanded="${drawer}" title="${drawer ? 'Close the shop ledger' : 'Open the full stock list and trade buttons'}">${drawer ? 'Close ledger' : 'Ledger'}</button>
        <button class="gh-pill ghost" data-action="toggle-arcade-full" title="Switch to the plain list view of the Arcade" aria-label="Leave the 3D shops for the plain list view">Plain view</button>
      </div>
    </header>`;
  }

  renderShopTabs(keeperId) {
    const { config: cfg, state: s } = this.app;
    const rankN = rankFor(s.insight.total, cfg).n;
    const btns = KEEPER_ORDER.map((id) => {
      const k = cfg.shops.list[id], locked = rankN < k.rankReq;
      return `<button class="gh-table-btn shop-tab${keeperId === id ? ' active' : ''}${locked ? ' locked' : ''}" role="tab" aria-selected="${keeperId === id}" data-action="arcade-tab" data-tab="${id}"${locked ? ' data-locked="1"' : ''} title="${esc(k.name)}${locked ? ` — opens at Rank ${k.rankReq}` : ''}">${esc(k.tab || k.name)}${locked ? ` <small>R${k.rankReq}</small>` : ''}</button>`;
    }).join('');
    return `<button class="gh-table-btn shop-step" data-action="shop-step" data-dir="-1" aria-label="Previous shop" title="Previous shop (Left arrow)">‹</button>
      <span class="gh-tables-label">Shops</span>${btns}
      <button class="gh-table-btn shop-step" data-action="shop-step" data-dir="1" aria-label="Next shop" title="Next shop (Right arrow)">›</button>
      <span class="gh-tables-note">click the goods on the counter · ← → walks between shops</span>`;
  }

  renderShopDrawer(keeperId) {
    const { config: cfg } = this.app;
    const k = cfg.shops.list[keeperId];
    return `<aside class="gh-drawer shop-drawer" id="shop-drawer" aria-label="Shop ledger" tabindex="-1">
      <div class="gh-drawer-head"><span>Ledger · ${esc(k.name)}</span><button class="gh-drawer-close" data-action="shop-ledger" aria-label="Close the ledger" title="Close the ledger">✕</button></div>
      <section class="card arcade-card shop-ledger-card" role="tabpanel">${this._arcadeInner(keeperId)}</section>
      <p class="shop-drawer-note">The ledger and the counter are the same shop: every button here does exactly what clicking the goods in the scene does.</p>
    </aside>`;
  }

  // The focus card under the 3D shop: what the hovered or selected object is, what it
  // costs, whether it can be had now, and a real button that performs the same action.
  _shopFocusCard(hs, keeperId) {
    const { config: cfg, state: s } = this.app;
    const k = cfg.shops.list[keeperId];
    if (!hs) {
      const hots = computeHotspots(s, cfg, keeperId);
      const empty = hots.length === 0;
      const blurb = empty ? (keeperId === 'stall' ? 'Nothing is in bloom to sell. The stall pays only for a specimen at the height of its form — bring one into full flower and it will appear here.' : keeperId === 'patron' ? 'The agent has left no card today.' : 'The counter is bare just now.') : SHOP_BLURB[keeperId] || '';
      return `<div class="gh-focus-text">
          <div class="gh-eyebrow">${esc(k.name)} · ${esc(k.keeper || 'The Arcade')}</div>
          <div class="gh-focus-title">${esc(k.name)} ${empty ? '<span class="chip">Nothing to trade yet</span>' : `<span class="chip gold">${hots.length} on the counter</span>`}</div>
          <p class="gh-focus-blurb">${esc(blurb)}</p>
        </div>
        <div class="gh-focus-buttons">
          <button class="btn small ghost" data-action="shop-step" data-dir="-1" title="Previous shop (Left arrow)">‹ Prev shop</button>
          <button class="btn small ghost" data-action="shop-step" data-dir="1" title="Next shop (Right arrow)">Next shop ›</button>
          <button class="btn small primary" data-action="shop-ledger" aria-expanded="${!!this.app.shopDrawer}">${this.app.shopDrawer ? 'Close ledger' : 'Open ledger'}</button>
        </div>`;
    }
    const chip = hs.act ? (hs.enabled ? `<span class="chip good">${esc(hs.kind === 'favour' ? 'Can call in' : hs.kind === 'stock' ? (hs.owned ? 'Owned' : 'In stock') : 'Ready')}</span>` : `<span class="chip bad">${hs.owned ? 'Owned' : 'Unavailable'}</span>`) : '<span class="chip gold">Brief</span>';
    const bits = [];
    if (hs.priceText) bits.push(esc(hs.priceText));
    if (hs.left != null) bits.push(esc(hs.stockText || `${hs.left} left`));
    const blurb = `${hs.desc || ''}${bits.length ? ` — ${bits.join(' · ')}.` : ''}`;
    let btn = '';
    if (hs.act) {
      const attrs = Object.keys(hs.act).filter((key) => key !== 'action').map((key) => `data-${key}="${esc(hs.act[key])}"`).join(' ');
      btn = hs.enabled
        ? `<button class="btn small primary" data-action="${esc(hs.act.action)}" ${attrs} title="${esc(hotspotCta(hs))}">${esc(hotspotLabel(hs))}</button>`
        : `<button class="btn small" disabled title="${esc(hs.reason || '')}">${esc(hs.reason || 'Not available now')}</button>`;
    }
    return `<div class="gh-focus-text">
        <div class="gh-eyebrow">${esc(hs.where || k.name)}</div>
        <div class="gh-focus-title">${esc(hs.label)} ${chip}${hs.suffixText ? `<span class="gh-mini-stat">${esc(hs.suffixText)}</span>` : ''}</div>
        <p class="gh-focus-blurb">${esc(blurb)}</p>
      </div>
      <div class="gh-focus-buttons">
        ${btn}
        <button class="btn small ghost" data-action="shop-ledger" aria-expanded="${!!this.app.shopDrawer}">${this.app.shopDrawer ? 'Close ledger' : 'Ledger'}</button>
      </div>`;
  }

  // Everything inside the shop card / ledger: keeper heading, relationship, stock, trades.
  _arcadeInner(tab) {
    const { config: cfg, state: s } = this.app;
    const k = cfg.shops.list[tab];
    let content = '';
    const rel = s.shop.rel[tab] || 0;
    const relName = R.relTier(cfg, rel);
    const relDef = R.relTierDef(cfg, rel);
    const nextTier = cfg.shops.relTiers.find((t) => rel < t.at);
    const relPct = nextTier ? Math.max(0, Math.min(100, Math.round((rel - relDef.at) / (nextTier.at - relDef.at) * 100))) : 100;
    const perkBits = [];
    if (relDef.discount) perkBits.push(`${Math.round(relDef.discount * 100)}% off`);
    if (relDef.stockBonus) perkBits.push(`+${relDef.stockBonus} stock`);
    const perkText = perkBits.length ? perkBits.join(' · ') : 'no discount yet';
    const nextText = nextTier ? `${nextTier.at - rel} more regard to ${esc(nextTier.name)}` : 'the highest regard';
    let head = '';
    if (tab === 'stall') {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p></div></div>`;
    } else if (tab === 'patron') {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p></div></div>`;
    } else {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p><p class="keeper-wants"><b>Wants:</b> ${esc(k.wants)}</p></div>
        <div class="rel"><div class="rel-top"><span>Relationship</span><b>${esc(relName)}</b></div><div class="meter" style="margin-top:6px"><div class="meter-fill gold" style="width:${relPct}%"></div></div><div class="rel-top" style="margin-top:4px"><span>${rel} regard · ${esc(perkText)}</span><span>${nextTier ? nextText : 'Confidant'}</span></div><div class="rel-top" style="margin-top:2px"><span>${s.day >= s.shop.restockDay ? '' : `Restocks Day ${s.shop.restockDay}`}</span><span>Each new tier pays 100 Insight</span></div></div></div>`;
    }
    content += head;
    if (tab === 'stall') content += this.renderStallTab();
    else if (tab === 'patron') content += this.renderPatronTab();
    else if (tab === 'fence') content += this.renderFenceTab();
    else if (tab === 'apothecary') content += this.renderApothecaryTab();
    else if (tab === 'seedsman') content += this.renderSeedsmanTab();
    else if (tab === 'graftworks') content += `<div class="section-title">Implants &amp; prosthetics</div><div class="stock-list">${this.stockRows(tab)}</div><p class="note-line">Implants are fitted to a living specimen from the Bench. They drink steam and rust in damp beds; the shows judge natural form, and a scandal costs Reknown and a show ban.</p>`;
    else content += `<div class="stock-list">${this.stockRows(tab)}</div><p class="note-line">Buying raises your regard with ${esc(k.keeper)}; part-exchange raises it too. Each new tier - Known at 8 regard, Trusted at 20, Confidant at 40 - pays 100 Insight (Workshop) once and brings a permanent discount and more stock at each restock.</p>`;
    return content;
  }

  renderStallTab() {
    const { config: cfg, state: s } = this.app;
    let out = '';
    if (!unlocked(s, cfg, 'priceBoard')) out += `<div class="banner warn">The market's price board is kept for Seedkeepers (Rank 2). Until then you must judge a fair price by eye.</div>`;
    out += `<div class="section-title">Consign a bloom</div>`;
    let rows = '';
    s.beds.forEach((bed, i) => {
      const p = R.livingPlant(bed); if (!p) return;
      const name = R.plantDisplay(p, cfg); const sp = R.speciesOf(cfg, p);
      if (!R.isBloom(cfg, p)) return;
      if (sp.illegal) { rows += `<div class="trade-row"><span class="tr-name">${esc(name)} <span class="chip bad">Illegal</span></span><span class="muted small">The stall will not touch it. <a href="#" data-action="goto-fence" style="color:var(--brass)">The Fence buys such things.</a></span></div>`; return; }
      const chans = R.marketChannels(s, cfg, p).filter((c) => ['stall', 'wardian', 'auction'].includes(c.id));
      const buttons = chans.map((c) => `<button class="btn small" data-action="sell-plant" data-bed="${i}" data-channel="${c.id}" title="${esc(c.label)}">${esc(c.label)} · ${fmt(c.price)}</button>`).join(' ');
      const theme = R.currentTheme(s, cfg);
      const themed = R.themeMatchesPlant(cfg, p, theme);
      rows += `<div class="trade-row"><span class="tr-name">${esc(name)} ${p.cultivar ? '<span class="chip gold">Cultivar</span>' : ''}${themed ? `<span class="chip gold">Suits: ${esc(theme.name)}</span>` : ''}${(state_glut(s, p.species) > 0) ? `<span class="chip warn">${state_glut(s, p.species)} sold this cycle</span>` : ''}</span><span style="display:flex;gap:6px;flex-wrap:wrap">${buttons}</span></div>`;
    });
    out += rows || `<p class="empty-note">Nothing is in bloom to sell. The stall pays only for a specimen at the height of its form — and pays less for a glut of the same species in one cycle.</p>`;
    const curio = Object.entries(s.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.items[id] && cfg.items[id].use && cfg.items[id].use.type === 'vanity');
    if (curio.length) {
      out += `<div class="section-title">Curios</div>`;
      for (const [id, n] of curio) out += `<div class="trade-row"><span class="tr-name">${esc(cfg.items[id].name)} ×${n}</span><button class="btn small" data-action="sell-curio" data-item="${id}">Sell one · ${cfg.items[id].use.value}</button></div>`;
    }
    if (unlocked(s, cfg, 'priceBoard')) {
      out += `<div class="section-title">The price board</div><div class="part-chips">`;
      for (const [id, sp] of Object.entries(cfg.species)) if (!sp.illegal) out += `<span class="chip">${esc(sp.name)} · guide ${sp.guidePrice}</span>`;
      out += `</div><p class="note-line">A bloom sold into the current show's theme pays ×${cfg.market.themeMult}. Wardian shipping pays ×${cfg.market.wardianMult} to those who have the case; auction pays ×${cfg.market.auctionMult} for named cultivars. Each further specimen of the same species in one cycle cuts the stall price by ${Math.round(cfg.market.glutStep * 100)}% (down to ${Math.round(cfg.market.glutMin * 100)}%). Market Insight is 20 × (price ÷ guide)².</p>`;
    }
    return out;
  }

  renderFenceTab() {
    const { config: cfg, state: s } = this.app;
    let out = `<div class="banner dark">Heat ${one(s.heat)} of ${cfg.blackMarket.raidAt} before a raid. Inspector's call at ${cfg.blackMarket.inspectorAt}; a shakedown at ${cfg.blackMarket.shakedownAt}. Heat cools by ${cfg.blackMarket.heatDecay} a day. Favour ${s.favour} — the public sour as Favour grows.</div>`;
    out += `<div class="section-title">Offer illegal blooms</div>`;
    let rows = '';
    s.beds.forEach((bed, i) => {
      const p = R.livingPlant(bed); if (!p) return;
      const sp = R.speciesOf(cfg, p); if (!sp.illegal) return;
      const name = R.plantDisplay(p, cfg);
      if (!R.isBloom(cfg, p)) { rows += `<div class="trade-row"><span class="tr-name">${esc(name)} <span class="chip bad">Not yet in bloom</span></span><span class="muted small">${esc(R.bedTypeOf(cfg, bed).name)} · Heat on sale ×${one(R.hidingFactor(s, cfg, bed))}</span></div>`; return; }
      const price = R.marketValue(s, cfg, p, 'fence');
      rows += `<div class="trade-row"><span class="tr-name">${esc(name)} <span class="chip bad">Illegal</span><span class="chip">${esc(R.bedTypeOf(cfg, bed).name)}</span></span><span style="display:flex;gap:6px;align-items:center"><span class="muted small">Heat +${one(sp.heatSale * R.hidingFactor(s, cfg, bed))} · Favour +${cfg.blackMarket.favourPerSale}</span><button class="btn small primary" data-action="sell-plant" data-bed="${i}" data-channel="fence">Offer to the Fence · ${fmt(price)}</button></span></div>`;
    });
    out += rows || `<p class="empty-note">No illegal blooms are ready. The Fence buys only what has flowered.</p>`;
    out += `<p class="note-line">A Cellar Bed hides three parts in four of the Heat; a Decoy Bay holding honest plants masks the rest. Broken Orchid corrupts the beds beside it; Emberfern sheds scorch.</p>`;
    out += `<div class="section-title">Favours owed to you</div>`;
    const rewards = cfg.blackMarket.favourShop || [];
    if (!rewards.length) out += `<p class="empty-note">The alley owes you nothing yet.</p>`;
    for (const r of rewards) {
      const can = (s.favour || 0) >= r.cost;
      out += `<div class="trade-row"><span class="tr-name"><b>${esc(r.name)}</b> <span class="chip dark">${r.cost} Favour</span><span class="muted small">${esc(r.desc)}</span></span><button class="btn small${can ? ' primary' : ''}" data-action="spend-favour" data-reward="${esc(r.id)}" ${can ? '' : 'disabled'} title="${can ? 'Spend Favour' : `Needs ${r.cost} Favour`}">${can ? 'Call it in' : `Needs ${r.cost} Favour`}</button></div>`;
    }
    out += `<p class="note-line">Favour is what the alley thinks of you. Spending it never touches Reknown; earning it at the Fence still sours the public.</p>`;
    out += `<div class="section-title">Seeds under the counter</div><div class="stock-list">${this.stockRows('fence')}</div>`;
    return out;
  }

  renderApothecaryTab() {
    const { config: cfg, state: s } = this.app;
    let out = `<div class="section-title">Shelves</div><div class="stock-list">${this.stockRows('apothecary')}</div>`;
    out += `<div class="section-title">Pest parts wanted</div>`;
    const entries = Object.entries(s.parts || {}).filter(([, n]) => n > 0);
    if (!entries.length) out += `<p class="empty-note">You carry no parts. Catch pests alive for intact parts worth more, or kill them for scraps.</p>`;
    for (const [id, n] of entries) {
      const mat = cfg.materials[id]; const price = (cfg.trade.apothecaryParts[id] || 0) * n;
      out += `<div class="trade-row"><span class="tr-name">${esc(mat.name)} ×${n} <span class="muted small">${cfg.trade.apothecaryParts[id]} each</span></span><button class="btn small" data-action="sell-part" data-part="${id}" ${price > 0 ? '' : 'disabled'}>Sell all · ${fmt(price)}</button></div>`;
    }
    out += `<p class="note-line">Mrs. Wicker pays in coin and regard. Parts are also what the workshop bench turns into tonics, lures and trunks.</p>`;
    return out;
  }

  renderSeedsmanTab() {
    const { config: cfg, state: s } = this.app;
    let out = `<div class="section-title">Seed drawers</div><div class="stock-list">${this.stockRows('seedsman')}</div>`;
    out += `<div class="section-title">Cuttings in your keeping</div>`;
    if (!s.cuttings.length) out += `<p class="empty-note">No cuttings. Take one from a living specimen with the brass knife (one intervention) and plant it, graft it, or sell it here.</p>`;
    s.cuttings.forEach((c, idx) => {
      const sp = cfg.species[c.species];
      out += `<div class="trade-row"><span class="tr-name">${esc(c.cultivar ? `${c.cultivar} · ` : '')}${esc(sp.name)} <span class="chip">${c.cultivar ? 'Cultivar' : 'Cutting'}</span>${sp.illegal ? ' <span class="chip bad">Illegal — not here</span>' : ''}</span>${sp.illegal ? '' : `<button class="btn small" data-action="sell-cutting" data-index="${idx}">Sell to Old Pell · ${R.cuttingValue(cfg, c)}</button>`}</div>`;
    });
    out += `<p class="note-line">Old Pell pays about a third of the guide price for a cutting, and more for a named cultivar. ${unlocked(s, cfg, 'propagation') ? 'With your Master Cultivator\'s skill you can also collect your own seed from a bloom.' : 'Propagation — keeping your own seed from a bloom — opens at Rank 7.'}</p>`;
    return out;
  }

  renderPatronTab() {
    const { config: cfg, state: s } = this.app;
    const comm = R.commissionDef(s, cfg);
    if (!comm) return `<p class="empty-note">The agent has left no card today.</p>`;
    const req = comm.requires || {};
    const reqText = [req.tag ? `bearing the tag “${req.tag}”` : '', req.minBloomSize ? `bloom form at least ${req.minBloomSize}` : '', req.minScent ? `scent at least ${req.minScent}` : '', req.minRarity ? `rarity at least ${req.minRarity}` : ''].filter(Boolean).join(', ');
    let rows = '';
    s.beds.forEach((bed, i) => {
      const p = R.livingPlant(bed); if (!p) return;
      const ok = R.commissionMeets(cfg, p, comm);
      const name = R.plantDisplay(p, cfg);
      if (!ok) return;
      rows += `<div class="trade-row"><span class="tr-name">${esc(name)} <span class="chip good">Meets the brief</span></span><button class="btn small primary" data-action="deliver-commission" data-bed="${i}">Deliver · ${comm.coins} sovereigns + ${comm.reknown} Reknown</button></div>`;
    });
    return `<div class="banner gold"><b>${esc(comm.title)}</b> — ${esc(comm.desc)}<br><span class="small">Needs: ${esc(reqText || 'any bloom')} · due Day ${s.patron.deadlineDay}</span></div>
      ${rows || `<p class="empty-note">Nothing in your glasshouse answers the brief yet. A specimen must be in full bloom, alive and unmodified.</p>`}
      <p class="note-line">Lady Vane pays sovereigns and Reknown, never goods. Delivering returns the specimen to her; the first commission pays 80 Insight (Workshop).</p>`;
  }

  // ---------- show ----------
  renderShow() {
    const { config: cfg, state: s } = this.app;
    const { circuit, index: ci } = R.currentCircuit(s, cfg);
    const theme = R.currentTheme(s, cfg);
    const fee = cfg.shows.entryFee[ci] != null ? cfg.shows.entryFee[ci] : 3;
    const open = s.day === s.show.nextDay;
    const banned = s.showBanUntilDay > s.day;
    const inDays = s.show.nextDay - s.day;
    const rack = (s.share && s.share.cards) || [];
    let banner = '';
    if (banned) banner = `<div class="banner warn">You are barred from the shows until Day ${s.showBanUntilDay}.</div>`;
    else if (open) banner = `<div class="banner gold"><b>The ${esc(circuit.name)} is open today.</b> Enter one specimen in full bloom.${rack.length ? ` ${rack.length} correspondence card${rack.length === 1 ? ' is' : 's are'} on the rack and will compete as an extra rival${rack.length === 1 ? '' : 's'}.` : ''} The committee closes the book at nightfall.</div>`;
    else banner = `<div class="banner">The next show opens on <b>Day ${s.show.nextDay}</b> — in ${inDays} day${inDays === 1 ? '' : 's'}. Use the time to bring a specimen to bloom and to clothe it in the theme.${rack.length ? ` ${rack.length} correspondence card${rack.length === 1 ? '' : 's'} on your rack will join the field as extra rival${rack.length === 1 ? '' : 's'}.` : ''}</div>`;
    const themeReq = theme.tags ? `Tags: ${theme.tags.join(', ')}` : `Trait: ${theme.trait} ≥ ${theme.threshold}`;
    // entries
    let entries = '';
    s.beds.forEach((bed, i) => {
      const p = R.livingPlant(bed); if (!p || !R.isBloom(cfg, p)) return;
      const sc = R.scorePlant(s, cfg, p, theme);
      const name = R.plantDisplay(p, cfg);
      const canEnter = open && !banned && s.coins >= fee;
      let why = '';
      if (banned) why = 'Barred'; else if (!open) why = `Opens Day ${s.show.nextDay}`; else if (s.coins < fee) why = 'Fee too dear';
      entries += `<div class="entry-row"><div><div class="entry-name">${esc(name)} ${p.cultivar ? '<span class="chip gold">Cultivar</span>' : ''}${p.modified ? '<span class="chip dark">Modified — risk of scandal</span>' : ''}</div>
        <div class="breakdown"><span>Form <b>${sc.form}</b></span><span>Condition <b>${sc.condition}</b></span><span>Rarity <b>${sc.rarity}</b></span><span>Theme <b>${sc.theme}</b></span>${sc.cultivar ? `<span>Cultivar <b>${sc.cultivar}</b></span>` : ''}<span>Variegation <b>${sc.variegation}</b></span>${sc.lure ? `<span>Lure <b>${sc.lure}</b></span>` : ''}</div></div>
        <div style="display:flex;align-items:center;gap:8px"><span class="score-pill">${sc.total}</span><button class="btn small${canEnter ? ' primary' : ''}" data-action="enter-show" data-bed="${i}" ${canEnter ? '' : 'disabled'} title="${esc(why || 'Enter this specimen')}">${open ? `Enter · ${fee} sovereigns` : esc(why)}</button></div></div>`;
    });
    entries = entries ? entries : `<p class="empty-note">No specimen is in full bloom. The judges look for form, condition, rarity and the theme — a bud will not do.</p>`;
    // last result
    let last = '';
    const lr = s.show.lastResult;
    if (lr) {
      if (lr.missed) last = `<section class="panel-card" style="margin-top:14px"><div class="card-title">The last show</div><p class="muted">The ${esc(lr.circuit)} closed on Day ${lr.day} without your entry.</p></section>`;
      else {
        const rows = lr.standings.map((x, k) => `<div class="standing${x.isPlayer ? ' me' : ''}"><span class="place">${k + 1}</span><span class="who">${esc(x.isPlayer ? 'You' : x.name)} — ${esc(x.species)}${x.isPlayer ? '' : `<small>${esc(x.line || '')}</small>`}</span><span class="pts">${x.score}</span></div>`).join('');
        let summary = '';
        if (lr.scandal) summary = `<div class="banner warn">Scandal. The judges found the hand of the Graftworks in your entry. It was struck from the rolls; you lost ${cfg.implants.scandalReknownLoss} Reknown and are barred for ${cfg.implants.scandalBanDays} days.</div>`;
        else if (lr.placement <= 3) summary = `<div class="banner gold">The ${esc(lr.circuit)} — <b>${esc(R.ordinal(lr.placement))} place</b>. Purse ${lr.purse} sovereigns, Reknown +${lr.reknown}.${lr.reward ? ` The committee also presses on you ${esc(lr.reward)}.` : ''}</div>`;
        else summary = `<div class="banner">Unplaced. The judges passed your ${esc(lr.playerName)} by${lr.beaten && lr.beaten.length ? '' : ''}.</div>`;
        last = `<section class="panel-card" style="margin-top:14px"><div class="card-title">The last show · Day ${lr.day} · ${esc(lr.circuit)} · “${esc(lr.theme)}”</div>${summary}
          <div class="standings">${rows}</div>
          <p class="note-line">Your ${esc(lr.playerName)} scored ${lr.playerScore}: form ${lr.breakdown.form}, condition ${lr.breakdown.condition}, rarity ${lr.breakdown.rarity}, theme ${lr.breakdown.theme}${lr.breakdown.cultivar ? `, cultivar ${lr.breakdown.cultivar}` : ''}. Beating a rival three times sends a cutting of their signature stock.${lr.beaten && lr.beaten.length ? ` You bested ${esc(lr.beaten.join(', '))}.` : ''}</p></section>`;
      }
    }
    // rivals
    const rivals = cfg.shows.rivalRoster.map((r) => {
      const wins = (s.show.rivalWins && s.show.rivalWins[r.id]) || 0;
      return `<div class="trade-row"><span class="tr-name">${esc(r.name)} <span class="chip">${'★'.repeat(Math.min(3, wins))}${'☆'.repeat(Math.max(0, 3 - Math.min(3, wins)))}</span><span class="muted small">${esc(r.line)}</span></span><span class="muted small">${wins} beating${wins === 1 ? '' : 's'}</span></div>`;
    }).join('');
    const correspondence = rack.map((c) => {
      const sp = cfg.species[c.sp]; if (!sp) return '';
      const sc = R.scoreShowCard(cfg, c, theme);
      return `<div class="trade-row card-rival"><span class="tr-name">${esc(c.from)} — <b>${esc(c.n)}</b> <span class="chip gold">Show Card</span><span class="muted small">${esc(sp.name)}${c.note ? ` · “${esc(c.note)}”` : ''}</span></span><span class="muted small">scores <b>${sc.total}</b> here</span></div>`;
    }).join('');
    return `<div class="view-head"><div><h1 class="view-title">The Show</h1><div class="view-sub">Every fortnight the committee hangs its lanterns and judges natural form. Rivals arrive with their own signatures; beat one three times and they will send you a cutting.</div></div></div>
      ${banner}
      <div class="show-grid">
        <div>
          <div class="theme-card"><div class="theme-eyebrow">${esc(circuit.name)} · Circuit ${ci + 1}</div><div class="theme-name">${esc(theme.name)}</div><div class="theme-desc">${esc(theme.desc)}</div>
            <div class="chip gold">${esc(themeReq)} · theme weight ${theme.bonus}</div>
            <div class="show-meta"><span>Entry fee <b>${fee} sovereigns</b></span><span>Purse <b>${circuit.purse.join(' / ')}</b></span><span>Reknown <b>${circuit.reknown.join(' / ')}</b></span><span>Rivals at <b>×${circuit.rivalScale}</b> strength</span></div>
          </div>
          <h3 class="section-title" style="margin-top:16px">Your entries</h3>
          ${entries}
          ${last}
        </div>
        <div>
          <section class="panel-card"><div class="card-title">How the judges score</div>
            <p class="rule-note">Form comes from bloom size; condition from vigour and freedom from ailment; rarity from the species and any cultivar; theme carries a weight of ${theme.bonus} for a matching specimen. Named cultivars add ${cfg.shows.weights.cultivarBonus}; variegation and show lure flatter a little. Implants win nothing here — the judges want natural form, and a modified entry risks a scandal.</p>
          </section>
          <section class="panel-card" style="margin-top:14px"><div class="card-title">The rivals</div>${rivals}</section>
          <section class="panel-card" style="margin-top:14px"><div class="card-title">Correspondence rivals</div>
            ${correspondence || '<p class="rule-note">No Show Cards are on your rack. Paint one from a bloom in full and send it from The Post; a friend’s card imported here joins your next show as an extra rival.</p>'}
            <div class="post-actions"><button class="btn tiny ghost" data-action="nav" data-view="post">Open The Post</button></div>
          </section>
        </div>
      </div>`;
  }

  // ---------- the post: async multiplayer ----------
  renderPost() {
    const { config: cfg, state: s } = this.app;
    const sh = s.share;
    const weekly = SH.weeklyInfo(cfg);
    const weeklyNow = weekly.code === sh.code;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayLabel = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${months[m - 1]}`; };
    const ownName = SH.cleanText(sh.displayName, 24) || SH.defaultGrowerName(s);
    const base = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? `${location.origin}${location.pathname}` : '';
    const invite = `${base}#tenancy=${sh.code}`;
    const theme = R.currentTheme(s, cfg);
    const maxLen = (cfg.share && cfg.share.maxCodeLength) || 5000;
    const maxCards = (cfg.share && cfg.share.maxCards) || 8;

    const boardRows = SH.boardFor(s, cfg).map((e, i) => `<div class="board-row${e.own ? ' me' : ''}">
        <span class="board-place">${i + 1}</span>
        <div class="board-who"><b>${esc(e.who)}</b>${e.own ? ' <span class="chip gold">You</span>' : ''}<small>${esc(e.rank)} · ${e.shows} show${e.shows === 1 ? '' : 's'}${e.best ? ` · best ${esc(R.ordinal(e.best))}` : ''} · ${fmt(e.reknown)} Reknown</small></div>
        <div class="board-num"><b>${fmt(e.insight)}</b><small>Insight</small></div>
        <div class="board-num"><b>${e.day}</b><small>Day</small></div>
        ${e.own ? '<span class="board-remove"></span>' : `<button class="btn tiny ghost board-remove" data-action="remove-result" data-who="${esc(e.who)}" aria-label="Remove ${esc(e.who)} from the board" title="Remove from the board">×</button>`}
      </div>`).join('');

    let bloomRows = '';
    s.beds.forEach((bed, i) => {
      const p = R.livingPlant(bed); if (!p || !R.isBloom(cfg, p)) return;
      const built = SH.buildShowCard(s, cfg, i, { from: ownName, note: '' });
      if (!built.ok) return;
      const sc = R.scoreShowCard(cfg, built.card, theme);
      bloomRows += `<div class="post-row"><div class="post-row-main"><b>${esc(R.plantDisplay(p, cfg))}</b><small>${esc(cfg.species[p.species].name)} · scores <b>${sc.total}</b> under this fortnight’s theme, “${esc(theme.name)}”</small></div><button class="btn small" data-action="copy-card" data-bed="${i}">Copy show card</button></div>`;
    });

    const rack = (sh.cards || []).map((c) => {
      const sp = cfg.species[c.sp]; if (!sp) return '';
      const sc = R.scoreShowCard(cfg, c, theme);
      return `<div class="post-row rack-row"><div class="post-row-main"><b>${esc(c.n)}</b><span class="chip gold">from ${esc(c.from)}</span><small>${esc(sp.name)}${c.cv ? ' · named cultivar' : ''}${c.note ? ` · “${esc(c.note)}”` : ''} · scores <b>${sc.total}</b> under the current theme</small></div><button class="btn tiny ghost" data-action="remove-card" data-card="${esc(c.id)}" aria-label="Remove ${esc(c.n)} from the rack">Remove</button></div>`;
    }).join('');

    return `<div class="view-head"><div><h1 class="view-title">The Post</h1><div class="view-sub">No two growers need be awake at once. Share the exact glasshouse by tenancy code, post each other your results, and send a bloom to compete in a friend’s next show as a correspondence card.</div></div></div>
      <div class="post-grid">
        <div class="post-col">
          <section class="panel-card">
            <div class="card-title">The Weekly Tenancy</div>
            <p class="rule-note">Everyone who enters this week’s code begins the same glasshouse on Day 1: one seed, the same hidden start, the same weather, the same rivals. Play at your own pace, then post your result card.</p>
            <div class="weekly-plate">
              <div><span class="post-eyebrow">This week</span><div class="weekly-name">${esc(weekly.id)}</div><div class="weekly-dates">${dayLabel(weekly.monday)} – ${dayLabel(weekly.sunday)} · resets every Monday</div></div>
              <div class="weekly-side">${weeklyNow ? '<span class="chip good">You are tending it</span>' : '<button class="btn primary small" data-action="start-weekly">Begin this week</button>'}</div>
            </div>
            <label class="field" for="weekly-code">Weekly code</label>
            <div class="post-code-row"><input id="weekly-code" class="share-input code" readonly value="${esc(weekly.code)}" aria-label="Weekly tenancy code"><button class="btn tiny ghost" data-action="copy-weekly">Copy</button></div>
          </section>

          <section class="panel-card">
            <div class="card-title">Your tenancy</div>
            <p class="rule-note">Your tenancy code names your exact glasshouse. Send the code or the invitation link to a friend; opening the link begins the same tenancy from Day 1.</p>
            <label class="field" for="tenancy-code">Tenancy code</label>
            <div class="post-code-row"><input id="tenancy-code" class="share-input code" readonly value="${esc(sh.code)}" aria-label="Your tenancy code"><button class="btn small" data-action="copy-code">Copy code</button></div>
            <label class="field" for="tenancy-link">Invitation link</label>
            <div class="post-code-row"><input id="tenancy-link" class="share-input subtle" readonly value="${esc(invite)}" aria-label="Invitation link"><button class="btn small" data-action="copy-invite">Copy link</button></div>
            <p class="rule-note">${sh.weekly ? `You are playing the Weekly Tenancy for <b>${esc(sh.weekly.id)}</b>.` : sh.challengeFrom ? `This tenancy was taken up from ${esc(sh.challengeFrom)}.` : 'This is a private tenancy raised in this browser.'} Codes grow from your current version of the rules; a code from an older or newer version is refused rather than played wrongly.</p>
            <label class="field" for="tenancy-input">Join a friend’s tenancy</label>
            <div class="post-join"><input id="tenancy-input" class="share-input" placeholder="GLH1-XXXXXXX-XXXXXXX-XX, or paste their invitation link" maxlength="${maxLen}" autocomplete="off" spellcheck="false"><button class="btn small" data-action="join-tenancy">Check code</button></div>
          </section>

          <section class="panel-card">
            <div class="card-title">Same tenancy, side by side</div>
            <p class="rule-note">Your row is always live. Paste a friend’s result card to add them; higher Insight leads, and on a tie the earlier Day wins. This board is kept in your browser and compares only growers on this tenancy’s code.</p>
            <div class="board">${boardRows}</div>
            <label class="field" for="result-card">Your result card</label>
            <div class="post-code-row"><input id="result-card" class="share-input subtle" readonly value="${esc(SH.encodeResult(s, cfg))}" aria-label="Your result card"><button class="btn small primary" data-action="copy-result">Copy result</button></div>
            <label class="field" for="result-input">Paste a result card from the same tenancy</label>
            <textarea id="result-input" class="share-area" rows="2" maxlength="${maxLen}" placeholder="GLH1R..." spellcheck="false"></textarea>
            <div class="post-actions"><button class="btn small" data-action="import-result">Enter on the board</button></div>
          </section>
        </div>

        <div class="post-col">
          <section class="panel-card">
            <div class="card-title">Correspondence Show Cards</div>
            <p class="rule-note">Paint a card from a specimen in full bloom and send it to a friend. When they import it, your plant joins their show as an extra rival, judged under their theme and their rules. A card claims only a bloom’s form; it can never hand over items, coins or Insight.</p>
            <div class="post-form-grid">
              <div><label class="field" for="share-name">Signed</label><input id="share-name" class="share-input" data-share-name maxlength="24" autocomplete="off" value="${esc(sh.displayName || '')}" placeholder="${esc(SH.defaultGrowerName(s))}"></div>
              <div><label class="field" for="card-note">A line on the back</label><input id="card-note" class="share-input" maxlength="80" autocomplete="off" placeholder="Mind the frost."></div>
            </div>
            <div class="subhead">Specimens in bloom</div>
            ${bloomRows || '<p class="empty-note">No specimen is in full bloom yet. A card can only be painted at full bloom; bring a plant on first.</p>'}
            <label class="field" for="card-import">A card that arrived for you</label>
            <textarea id="card-import" class="share-area" rows="3" maxlength="${maxLen}" placeholder="GLH1C..." spellcheck="false"></textarea>
            <div class="post-actions"><button class="btn small primary" data-action="import-card">Import show card</button></div>
            <div class="subhead">Your correspondence rack <span class="muted">${(sh.cards || []).length} / ${maxCards}</span></div>
            ${rack || '<p class="empty-note">No cards on the rack yet. Every card imported here appears as an extra rival at your next show, then stays for the ones after.</p>'}
          </section>

          <section class="panel-card">
            <div class="card-title">How cards travel</div>
            <p class="rule-note">A tenancy code is a seed and a rules fingerprint: around 24 characters. A result card or Show Card is a short line beginning <code>GLH1R.</code> or <code>GLH1C.</code> whose checksum catches a cut-off or a changed letter. Send them by any chat, letter or note that carries text.</p>
            <p class="rule-note">Nothing here is sent anywhere by the game. There is no account and no central leaderboard: the board and rack live with this tenancy in this browser, so two friends compare by exchanging cards. Treat cards as friendly claims, not proof — anyone can edit their own save.</p>
          </section>
        </div>
      </div>`;
  }

  // ---------- bench ----------
  renderBench() {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg).n;
    // codex
    let codex = '';
    for (const [id, def] of Object.entries(cfg.pests.list)) {
      const known = s.codex.pests[id] && s.codex.pests[id].seen;
      if (known) {
        const parts = Object.entries(def.parts).map(([k, n]) => `${n} × ${cfg.materials[k].name}`).join(', ');
        codex += `<div class="codex-entry"><b>${esc(def.name)}</b><small>${esc(def.desc)}</small><div class="parts">Intact: ${esc(parts)} · caught alive ${s.codex.pests[id].live || 1}×</div></div>`;
      } else {
        codex += `<div class="codex-entry unknown"><b>Undiscovered</b><small>No page yet. Catch one alive to name it in the Codex (+${cfg.insight.workshop.codexDiscovery} Insight).</small></div>`;
      }
    }
    // parts
    const partEntries = [...Object.entries(s.parts || {}).filter(([, n]) => n > 0).map(([id, n]) => `<span class="chip">${esc(cfg.materials[id] ? cfg.materials[id].name : id)} ×${n}</span>`),
      ...Object.entries(s.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.items[id] && cfg.items[id].use && cfg.items[id].use.type === 'reagent').map(([id, n]) => `<span class="chip gold">${esc(cfg.items[id].name)} ×${n}</span>`),
      ...Object.entries(s.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.items[id] && cfg.items[id].use && cfg.items[id].use.type !== 'reagent' && cfg.items[id].use.type !== 'vanity').map(([id, n]) => `<span class="chip good">${esc(cfg.items[id].name)} ×${n}</span>`)];
    const partsHtml = partEntries.length ? `<div class="part-chips">${partEntries.join('')}</div>` : `<p class="empty-note">No parts, reagents or bottles in the cabinet. Catch pests, and buy reagents from the Apothecary.</p>`;
    // crafting
    let crafting = '';
    if (!unlocked(s, cfg, 'workshop')) {
      crafting = `<p class="empty-note">The workshop bench is locked until Rank 5 — Graftsmith. Then pest parts and Apothecary reagents become tonics, lures, traps and a Master Lens.</p>`;
    } else {
      for (const r of cfg.recipes) {
        const can = R.canCraft(s, cfg, r);
        const needs = Object.entries(r.needs).map(([id, qty]) => {
          const have = (s.parts[id] || 0) + (s.inventory.items[id] || 0);
          const nm = cfg.materials[id] ? cfg.materials[id].name : (cfg.items[id] ? cfg.items[id].name : id);
          return `<span class="need ${have >= qty ? 'ok' : 'missing'}">${esc(nm)} ${have}/${qty}</span>`;
        }).join('');
        const haveIt = r.gives.tool ? s.tools[r.gives.tool] : false;
        crafting += `<div class="recipe-row"><div><div class="recipe-name">${esc(r.name)} ${haveIt ? '<span class="chip good">Owned</span>' : ''}</div><div class="muted small">${esc(r.desc)}</div><div class="needs">${needs}</div></div><button class="btn small${can ? ' primary' : ''}" data-action="craft" data-recipe="${r.id}" ${can && !haveIt ? '' : 'disabled'}>Make</button></div>`;
      }
    }
    // grafting
    let grafting = '';
    if (!unlocked(s, cfg, 'grafting')) {
      grafting = `<p class="empty-note">Grafting is unlocked at Rank 4 — Journeyman Grower. Two living parents become one named cultivar; the parents do not survive the union.</p>`;
    } else {
      const opts = s.beds.map((b, i) => R.livingPlant(b) ? `<option value="${i}">${esc(R.bedName(s, i))} — ${esc(R.plantDisplay(b.plant, cfg))} (${esc(R.stageFor(cfg, b.plant.growth).name)})</option>` : '').join('');
      const n = s.beds.filter((b) => R.livingPlant(b)).length;
      grafting = n >= 2 ? `<div class="graft-form"><label class="field">First parent<select id="graft-a" class="field">${opts}</select></label><span class="graft-x">×</span><label class="field">Second parent<select id="graft-b" class="field">${opts}</select></label></div>
        <div class="specimen-actions"><button class="btn small primary" data-action="graft" ${R.actionsLeft(s, cfg) <= 0 ? 'disabled' : ''}>Graft them</button><span class="note-line" style="margin:0;align-self:center">Both parents must be at least growing. Traits blend with a jitter of ±${cfg.grafting.jitter}; tags combine; a mixed-species child gains +1 rarity. Costs one intervention.</span></div>`
        : `<p class="empty-note">Two living specimens are needed for a graft, and you have ${n}.</p>`;
    }
    // implants
    let implants = '';
    const owned = Object.entries(s.inventory.items || {}).filter(([id, n]) => n > 0 && cfg.implants.list[id]);
    if (!owned.length) implants = `<p class="empty-note">No implants in the cabinet. The Graftworks (Rank 3) sells a pressure-fed heart, a brass-leaf weave, a valve stem and an ocular lens. They quicken a specimen — and mark it as modified.</p>`;
    else {
      for (const [id, n] of owned) {
        const targets = s.beds.map((b, i) => {
          const p = R.livingPlant(b); if (!p || p.implants.includes(id)) return '';
          return `<button class="btn tiny" data-action="fit-implant" data-item="${id}" data-bed="${i}" ${R.actionsLeft(s, cfg) <= 0 ? 'disabled' : ''}>Fit to ${esc(R.plantDisplay(p, cfg))}</button>`;
        }).join(' ');
        implants += `<div class="recipe-row"><div><div class="recipe-name">${esc(cfg.items[id].name)} ×${n}</div><div class="muted small">${esc(cfg.items[id].desc)}</div></div><div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">${targets || '<span class="muted small">No eligible specimen</span>'}</div></div>`;
      }
      implants += `<p class="note-line">Fitting costs one intervention. A modified entry can trigger a scandal at the show: ${Math.round(cfg.implants.scandalChance * 100)}% base chance, +${Math.round(cfg.implants.scandalExtraPerImplant * 100)}% per extra implant, ${cfg.implants.scandalReknownLoss} Reknown and a ${cfg.implants.scandalBanDays}-day ban.</p>`;
    }
    return `<div class="view-head"><div><h1 class="view-title">The Bench</h1><div class="view-sub">A workbench of brass shavings, seed packets and small horrors. Here parts become remedies, two plants become one, and the machine is let into the flesh.</div></div></div>
      <div class="bench-grid">
        <div class="bench-col">
          <section class="card"><div class="card-title">Pest Codex</div><div class="codex-grid">${codex}</div></section>
          <section class="card"><div class="card-title">Cabinet &amp; parts</div>${partsHtml}<p class="note-line">Parts come from pest capture: live capture keeps them intact; killing yields scraps. The Apothecary buys spare parts; the bench needs them.</p></section>
        </div>
        <div class="bench-col">
          <section class="card"><div class="card-title">Workshop bench ${unlocked(s, cfg, 'workshop') ? '' : '· locked'}</div>${crafting}</section>
          <section class="card"><div class="card-title">Grafting bench ${unlocked(s, cfg, 'grafting') ? '' : '· locked'}</div>${grafting}</section>
          <section class="card"><div class="card-title">Implants</div>${implants}</section>
        </div>
      </div>`;
  }

  // ---------- ladder ----------
  renderLadder() {
    const { config: cfg, state: s } = this.app;
    const info = R.rankInfo(s, cfg);
    const rank = info.rank, next = info.next;
    const total = Math.max(1, s.insight.total);
    const chans = cfg.insight.channels.map((ch) => {
      const val = s.insight.byChannel[ch] || 0; const pc = Math.round(val / total * 100);
      return `<div class="channel-row"><span>${esc(cfg.insight.channelNames[ch])}</span><div class="meter"><div class="meter-fill verdigris" style="width:${pc}%"></div></div><span class="val">${fmt(val)}</span></div>`;
    }).join('');
    const ranks = cfg.ranks.map((r) => {
      const stateCls = r.n === rank.n ? ' current' : (r.at > s.insight.total ? ' locked' : '');
      return `<div class="rank-row${stateCls}"><div class="rn">${r.n}</div><div><div class="rank-row-name">${esc(r.name)}${r.n === rank.n ? ' <span class="chip gold">You are here</span>' : ''}</div><div class="rank-row-opens">${esc(r.opens)}</div></div><div class="rank-row-at">${fmt(r.at)}</div></div>`;
    }).join('');
    const logs = s.insight.log.slice(-24).reverse().map((l) => `<li><span>${esc(l.label)} <span class="muted small">· Day ${l.day} · ${esc(cfg.insight.channelNames[l.channel])}</span></span><span class="xp">+${l.xp}</span></li>`).join('');
    const prog = next ? Math.round(Math.max(0, Math.min(1, info.progress)) * 100) : 100;
    const toNext = next ? `${fmt(next.at - s.insight.total)} Insight to Rank ${next.n} — ${esc(next.name)}` : 'The ladder ends here. The glasshouse is yours.';
    return `<div class="view-head"><div><h1 class="view-title">The Ladder</h1><div class="view-sub">Money buys scale; Insight buys verbs. Levels never fall. Nothing routine pays, every award decays on repetition, and breadth is worth more than grind.</div></div></div>
      <section class="ladder-hero">
        <div><div class="rank-big">Rank ${rank.n} of ${cfg.ranks.length}</div><div class="rank-name">${esc(rank.name)}</div><div class="rank-opens">${esc(rank.opens)}</div>
          <div class="bar-big"><span style="width:${prog}%"></span></div><div class="muted small">${toNext}</div></div>
        <div><div class="total-num">${fmt(s.insight.total)}</div><div class="total-lab">Insight in all</div></div>
      </section>
      <div class="ladder-grid">
        <div>
          <section class="card"><div class="card-title">Insight by channel</div>${chans}
            <p class="rule-note" style="margin-top:10px">Cultivation pays for correct diagnosis (15 common, 60 obscure — doubled if caught early), a course of treatment carried through (20), a rescue from below ${cfg.insight.cultivation.riskVigour} condition (80 + 20 per day at risk), first bloom (150) and new species (200). Market pays 20 × (price ÷ guide)² per sale. Workshop pays for first dealings with a keeper (100), new structures, recipes, grafts, shipments, commissions and Codex discoveries. After ${cfg.insight.cultivation.learnedAfter} recoveries of a species it is <b>Learned</b>: further diagnosis and treatment pay ${Math.round(cfg.insight.cultivation.learnedFactor * 100)}%. Repeat awards halve each time they are paid again (never below ${Math.round(cfg.insight.decay.minimumFactor * 100)}%).</p>
          </section>
          <section class="card" style="margin-top:14px"><div class="card-title">Recent Insight</div>${logs ? `<ul class="log-list">${logs}</ul>` : '<p class="empty-note">No Insight yet. Look closely, guess, treat — and see what answers.</p>'}</section>
        </div>
        <section class="card"><div class="card-title">The ten ranks</div><div class="ranks-list">${ranks}</div></section>
      </div>`;
  }

  // ---------- events ----------
  // ---------- 3D close-up of one plant ----------
  openCloseup(bedIndex, clientX, clientY) {
    const app = this.app, s = app.state, bed = s.beds[bedIndex];
    if (!bed || !bed.plant || app.capture) return;
    // clean up any overlay or closing timer from a previous opening
    clearTimeout(this._closeupTimer); clearTimeout(this._closeupFlashTimer); clearTimeout(this._netTimer);
    this._closeupDrag = null; this.closeupRenderer = null;
    app.closeup = null;
    const oldRoot = document.getElementById('closeup-root'); if (oldRoot) oldRoot.innerHTML = '';
    app.selectedBed = bedIndex; app.instrument = null;
    app.commit(); // the room and specimen panel behind now show this bay
    app.closeup = {
      bedIndex, closing: false,
      originX: clientX == null ? window.innerWidth / 2 : clientX,
      originY: clientY == null ? window.innerHeight / 2 : clientY,
      flash: null, flashToken: 0, tool: null,
    };
    document.body.classList.add('closeup-open');
    this._renderCloseup(true);
  }

  closeCloseup(immediate = false) {
    const app = this.app; if (!app.closeup) return;
    if (immediate) { this._finishCloseup(); return; }
    if (app.closeup.closing) return;
    app.closeup.closing = true; app.closeup.busy = false;
    clearTimeout(this._netTimer);
    this._closeupDrag = null;
    const backdrop = document.querySelector('#closeup-root .closeup-backdrop');
    if (backdrop) { backdrop.classList.remove('open'); backdrop.classList.add('closing'); }
    if (this.closeupRenderer) this.closeupRenderer.startClosing();
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearTimeout(this._closeupTimer);
    this._closeupTimer = setTimeout(() => this._finishCloseup(), reduced ? 50 : 440);
  }

  _finishCloseup() {
    clearTimeout(this._closeupTimer); this._closeupTimer = null;
    clearTimeout(this._closeupFlashTimer); clearTimeout(this._netTimer); this._netTimer = null;
    const app = this.app, root = document.getElementById('closeup-root');
    this.closeupRenderer = null; this._closeupDrag = null; this._closeupPointers.clear(); this._closeupPinch = null; this._closeupZoomPct = null; app.closeup = null;
    if (root) root.innerHTML = '';
    document.body.classList.remove('closeup-open');
    app.commit();
  }

  _renderCloseup(forceNew = false) {
    const app = this.app; if (!app.closeup) return;
    const root = document.getElementById('closeup-root'); if (!root) return;
    const s = app.state, bedIndex = app.closeup.bedIndex, bed = s.beds[bedIndex], p = bed && bed.plant;
    if (!p) { this.closeCloseup(true); return; }
    let backdrop = root.querySelector('.closeup-backdrop');
    if (forceNew || !backdrop || !document.getElementById('closeup-canvas')) {
      const dx = app.closeup.originX - window.innerWidth / 2, dy = app.closeup.originY - window.innerHeight / 2;
      root.innerHTML = `<div class="closeup-backdrop" role="dialog" aria-modal="true" aria-label="3D close-up">
        <div class="closeup-shell" style="--cu-x:${dx.toFixed(0)}px;--cu-y:${dy.toFixed(0)}px">
          <header class="closeup-head">
            <button class="btn small ghost closeup-back" data-action="closeup-close" aria-label="Back to the glasshouse">← Back</button>
            <div class="closeup-heading"><span class="closeup-eyebrow">3D close-up</span><strong id="closeup-title"></strong><span id="closeup-sub"></span></div>
            <div class="closeup-day" id="closeup-day"></div>
          </header>
          <div class="closeup-body">
            <div class="closeup-stage" id="closeup-stage">
              <canvas id="closeup-canvas" tabindex="0"></canvas>
              <div class="closeup-tip" id="closeup-tip" hidden></div>
              <div class="closeup-flash" id="closeup-flash" aria-live="polite"></div>
              <div class="closeup-held" id="closeup-held" hidden></div>
              <div class="closeup-drag-note" aria-hidden="true">Drag to look around · scroll or pinch to zoom</div>
              <div class="closeup-viewctl" id="closeup-viewctl" role="group" aria-label="View controls">
                <button class="cu-viewbtn" data-action="closeup-zoom-in" aria-label="Zoom in" title="Zoom in (+ or scroll up)">+</button>
                <span class="cu-zoom-readout" id="closeup-zoom-readout" aria-label="Zoom level">100%</span>
                <button class="cu-viewbtn" data-action="closeup-zoom-out" aria-label="Zoom out" title="Zoom out (− or scroll down)">−</button>
                <button class="cu-viewbtn cu-viewbtn-reset" data-action="closeup-reset-view" aria-label="Reset view" title="Reset view (0)">⟲</button>
              </div>
              <div class="closeup-hand" id="closeup-hand" aria-hidden="true" hidden>
                <svg viewBox="0 0 76 88" width="62" height="72">
                  <defs>
                    <linearGradient id="cuGlove" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6e0"/><stop offset="0.55" stop-color="#ead8bb"/><stop offset="1" stop-color="#bfa176"/></linearGradient>
                    <linearGradient id="cuCuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4d593"/><stop offset="0.5" stop-color="#c59b52"/><stop offset="1" stop-color="#6f5127"/></linearGradient>
                    <filter id="cuHandShadow" x="-30%" y="-30%" width="170%" height="170%"><feDropShadow dx="0" dy="3" stdDeviation="2.6" flood-color="#000" flood-opacity="0.55"/></filter>
                  </defs>
                  <g class="pose pose-open" filter="url(#cuHandShadow)" stroke="#3a2b1e" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
                    <path d="M22 64 L25 81 Q38 87 52 80 L55 62 Z" fill="url(#cuCuff)"/>
                    <path d="M25 73 Q38 79 52 73" fill="none" stroke="#6d4f27" stroke-width="1.3" opacity="0.7"/>
                    <path d="M27 55 Q16 52 9 42 Q6 36 11 33 Q16 31 21 37 L31 47 Z" fill="url(#cuGlove)"/>
                    <path d="M27 42 Q28 36 36 36 L52 37 Q58 39 57 48 L55 67 Q42 73 28 66 Z" fill="url(#cuGlove)"/>
                    <path d="M31 43 L24 17 Q22 8 28 7 Q34 6 36 15 L40 40 Z" fill="url(#cuGlove)"/>
                    <path d="M39 41 L37 10 Q36 2 42 2 Q48 2 48 11 L49 40 Z" fill="url(#cuGlove)"/>
                    <path d="M48 41 L51 15 Q52 8 57 9 Q62 10 60 19 L57 44 Z" fill="url(#cuGlove)"/>
                    <path d="M55 46 L61 27 Q63 21 68 23 Q72 25 69 33 L62 53 Q59 57 55 54 Z" fill="url(#cuGlove)"/>
                    <path d="M22 64 Q38 70 55 62 L56 70 Q38 78 23 72 Z" fill="url(#cuCuff)"/>
                    <circle cx="30" cy="73" r="1.8" fill="#ffe1a0" stroke="#6b4d25" stroke-width="1"/><circle cx="46" cy="73" r="1.8" fill="#ffe1a0" stroke="#6b4d25" stroke-width="1"/>
                  </g>
                  <g class="pose pose-hold" filter="url(#cuHandShadow)" stroke="#3a2b1e" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
                    <path d="M10 59 Q32 47 66 22" fill="none" stroke="#5c3f1d" stroke-width="8" stroke-linecap="round"/>
                    <path d="M10 59 Q32 47 66 22" fill="none" stroke="url(#cuCuff)" stroke-width="5.5" stroke-linecap="round"/>
                    <path d="M26 52 Q15 50 9 40 Q6 33 12 31 Q18 30 22 37 L32 45 Z" fill="url(#cuGlove)"/>
                    <path d="M27 39 Q29 32 38 33 L53 36 Q60 41 58 51 L54 66 Q42 73 28 66 Z" fill="url(#cuGlove)"/>
                    <path d="M31 39 Q27 33 32 29 Q37 26 41 32 L44 41 Z" fill="url(#cuGlove)"/>
                    <path d="M39 39 Q36 32 42 29 Q48 27 51 34 L52 42 Z" fill="url(#cuGlove)"/>
                    <path d="M48 40 Q46 34 52 32 Q57 31 59 38 L58 47 Z" fill="url(#cuGlove)"/>
                    <path d="M55 44 Q55 38 61 38 Q66 39 65 46 L62 55 Q58 59 54 55 Z" fill="url(#cuGlove)"/>
                    <path d="M22 64 L25 81 Q38 87 52 80 L55 62 Z" fill="url(#cuCuff)"/>
                    <path d="M22 64 Q38 70 55 62 L56 70 Q38 78 23 72 Z" fill="url(#cuCuff)"/>
                    <circle cx="30" cy="73" r="1.8" fill="#ffe1a0" stroke="#6b4d25" stroke-width="1"/><circle cx="46" cy="73" r="1.8" fill="#ffe1a0" stroke="#6b4d25" stroke-width="1"/>
                  </g>
                </svg>
              </div>
            </div>
            <aside class="closeup-card" id="closeup-card" aria-label="Specimen information and available actions"></aside>
          </div>
        </div>
      </div>`;
      const canvas = document.getElementById('closeup-canvas');
      canvas.style.cursor = 'grab';
      let closeupRenderer = null;
      if (!this._threeCloseupUnavailable) {
        try { closeupRenderer = new ThreeCloseupRenderer(canvas, app.config); }
        catch (err) { this._threeCloseupUnavailable = true; closeupRenderer = null; }
      }
      if (!closeupRenderer) closeupRenderer = new CloseupRenderer(this._replaceCanvas(canvas), app.config);
      this.closeupRenderer = closeupRenderer;
      this._closeupPointers.clear(); this._closeupPinch = null; this._closeupZoomPct = null;
      const stage = document.getElementById('closeup-stage');
      if (stage) stage.classList.toggle('tool-mode', !!this.closeupRenderer.toolMode);
      // The painted Canvas 2D fallback has no orbit or zoom camera, so hide its view buttons.
      const viewctl = document.getElementById('closeup-viewctl');
      if (viewctl && typeof closeupRenderer.zoomBy !== 'function') viewctl.hidden = true;
      backdrop = root.querySelector('.closeup-backdrop');
      void backdrop.offsetWidth; // start the zoom transition from the clicked plant
      backdrop.classList.add('open');
      const backBtn = root.querySelector('.closeup-back');
      if (backBtn) { try { backBtn.focus({ preventScroll: true }); } catch (err) { /* older browsers */ } }
    } else if (!app.closeup.closing) {
      backdrop.classList.add('open');
    }
    this._updateCloseupContent(p, bedIndex);
  }

  _closeupInfoHtml(p, bedIndex) {
    const { config: cfg, state: s } = this.app;
    const bed = s.beds[bedIndex], sp = R.speciesOf(cfg, p), bt = R.bedTypeOf(cfg, bed);
    const stage = R.stageFor(cfg, p.growth), name = R.plantDisplay(p, cfg), cond = conditionInfo(p), rarity = p.rarity || sp.rarity;
    const latin = p.cultivar ? `Grafted from ${p.cultivar.parents ? p.cultivar.parents.join(' x ') : 'a cutting'}` : sp.latin;
    let html = `<div class="cu-head">
        <div class="cu-eyebrow">${esc(R.bedName(s, bedIndex))} · ${esc(bt.name)}</div>
        <div class="cu-name-row"><h2>${esc(name)}</h2><span class="chip ${p.dead ? 'bad' : p.severity > 0 ? 'warn' : 'good'}">${esc(p.dead ? 'Dead' : stage.name)}</span>${p.modified ? '<span class="chip dark">Implanted</span>' : ''}</div>
        <div class="cu-latin">${esc(latin)}</div>
      </div>`;
    if (p.cultivar) html += `<p class="cu-cultivar"><span class="chip gold">Cultivar</span> ${esc(p.cultivar.name)} — ${esc(sp.name)} · generation ${p.cultivar.generation || 1}</p>`;
    html += `<p class="cu-glance">${esc(R.glanceFor(cfg, p))}</p>`;
    if (!p.dead) {
      html += `<div class="cu-meters">
          <div class="meter-row"><span>Growth</span><div class="meter"><div class="meter-fill gold" style="width:${pct(p.growth)}%"></div></div><span class="val">${Math.round(p.growth)}%</span></div>
          <div class="meter-row"><span>Condition</span><div class="meter"><div class="meter-fill" style="width:${pct(p.vigour)}%"></div></div><span class="val ${cond.cls}">${esc(cond.word)}</span></div>
        </div>`;
      html += `<div class="traits cu-traits">
          <span class="chip gold">Rarity ${'◆'.repeat(Math.min(7, rarity))}</span>
          <span class="chip">Bloom form ${Math.round(p.traits.bloomSize || 0)}</span>
          <span class="chip">Scent ${Math.round(p.traits.scent || 0)}</span>
          <span class="chip">Variegation ${Math.round(p.traits.variegation || 0)}%</span>
          <span class="chip">Hardiness ${Math.round(p.traits.hardiness || 0)}</span>
          ${p.lure ? '<span class="chip gold">Show lure</span>' : ''}
          ${p.wardDays > 0 ? `<span class="chip good">Warded ${p.wardDays}d</span>` : ''}
        </div>`;
      (p.implants || []).forEach((id) => { html += `<span class="chip dark cu-implant">${esc(cfg.items[id] ? cfg.items[id].name : id)}</span>`; });
      html += `<p class="note-line cu-mechanic">${esc(sp.mechanic)}${sp.illegal ? ' <span class="bad">Illegal to grow in daylight.</span>' : ''}</p>`;
      const pests = (p.pests || []).filter((x) => x.count > 0);
      if (pests.length) {
        const pestHint = this.closeupRenderer && this.closeupRenderer.toolMode ? 'Pick up the net, then click its cluster' : 'Click its cluster on the plant to catch one';
        html += `<div class="cu-pests"><div class="cu-small-title">Pests upon it</div>${pests.map((pe) => `<div class="cu-pest-row"><span>${esc(cfg.pests.list[pe.pestId].name)} ×${pe.count}</span><small>${pestHint}</small></div>`).join('')}</div>`;
      }
    } else {
      html += `<p class="note-line cu-mechanic">Only the husk remains. The dead keep no remedies and will not recover.</p>`;
    }
    const hots = this.closeupRenderer ? this.closeupRenderer.ensure(s, bedIndex).hotspots : [];
    const toolMode = !!(this.closeupRenderer && this.closeupRenderer.toolMode);
    if (toolMode) {
      const tools = hots.filter((h) => h.kind === 'tool'), held = this.app.closeup ? this.app.closeup.tool : null;
      const heldTool = held ? tools.find((t) => t.toolId === held) : null;
      html += `<div class="cu-actions-title">${heldTool ? `In your hand — ${esc(heldTool.label)}` : 'Tools on the desk'}</div><ul class="cu-legend cu-tools">${tools.map((t) => `<li class="${t.enabled ? '' : 'off'}${held === t.toolId ? ' held' : ''}"><span class="cu-hs-dot"></span><span class="cu-hs-text"><b>${esc(t.label)}</b><small>${esc(t.tool ? t.tool.label : t.where)}${t.enabled ? '' : ` — ${esc(t.reason || 'Not available now')}`}</small></span>${held === t.toolId ? '<span class="chip gold">In hand</span>' : ''}</li>`).join('')}</ul>`;
      html += `<p class="cu-footnote">Move the <b>floating hand</b> to a tool on the desk and click to pick it up, then ${p.dead ? 'click the husk to clear it.' : `click the pot or plant${(p.pests || []).some((x) => x.count > 0) ? ' or a pest cluster' : ''} to use it.`} Click empty space to put a tool down; drag to turn the plant.${hots.some((h) => h.kind === 'junk') ? ' There is junk on the old desk — click each piece to tidy it away.' : ''} <b>Esc</b> or <b>Back</b> returns to the glasshouse.</p>`;
    } else {
      html += `<div class="cu-actions-title">Here you can</div><ul class="cu-legend">${hots.map((h) => `<li class="${h.enabled ? '' : 'off'}"><span class="cu-hs-dot"></span><span class="cu-hs-text"><b>${esc(h.label)}</b><small>${esc(h.where)}${h.enabled ? '' : ` — ${esc(h.reason || 'unavailable')}`}</small></span></li>`).join('')}</ul>`;
      html += `<p class="cu-footnote">Drag the model to turn it a little. ${p.dead ? 'Click the husk to clear it.' : `Click the pot, the leaves${hots.some((h) => h.kind === 'cutting') ? ', the brass snip' : ''}${hots.some((h) => h.kind === 'seed') ? ', the seed pod' : ''}${hots.some((h) => h.kind === 'item') ? ' and the bottles' : ''}${hots.some((h) => h.kind === 'pest') ? ' or the pests' : ''} to act.`} <b>Esc</b> or <b>Back</b> returns to the glasshouse.</p>`;
    }
    return html;
  }

  _updateCloseupContent(p, bedIndex) {
    const app = this.app, cfg = app.config, s = app.state, bed = s.beds[bedIndex], name = R.plantDisplay(p, cfg), bt = R.bedTypeOf(cfg, bed);
    const r = this.closeupRenderer, toolMode = !!(r && r.toolMode);
    if (toolMode) {
      // Drop a held tool if the latest state change removed it (an empty bottle, a cleared husk) and tell the renderer which tool is in hand.
      r.ensure(s, bedIndex);
      if (app.closeup.tool && !r.hotspots.some((h) => h.kind === 'tool' && h.toolId === app.closeup.tool)) app.closeup.tool = null;
      r.selectedTool = app.closeup.tool || null;
    }
    const title = document.getElementById('closeup-title'); if (title) title.textContent = name;
    const sub = document.getElementById('closeup-sub'); if (sub) sub.textContent = bt.name + ' \u00b7 ' + R.bedName(s, bedIndex);
    const day = document.getElementById('closeup-day'); if (day) day.textContent = 'Day ' + s.day + ' \u00b7 ' + R.weatherNow(s, cfg).label + ' \u00b7 ' + R.actionsLeft(s, cfg) + ' of ' + R.dayCapacity(s, cfg) + ' interventions left';
    const card = document.getElementById('closeup-card'); if (card) card.innerHTML = this._closeupInfoHtml(p, bedIndex);
    const heldHs = toolMode && app.closeup.tool && r ? r.hotspots.find((h) => h.kind === 'tool' && h.toolId === app.closeup.tool) : null;
    const held = document.getElementById('closeup-held');
    if (held) {
      if (heldHs) {
        held.hidden = false;
        const heldNote = heldHs.enabled ? '' : (/strength is spent/.test(heldHs.reason || '') ? ' \u00b7 day' + String.fromCharCode(8217) + 's strength spent' : ' \u00b7 ' + esc(heldHs.reason || 'unavailable'));
        held.innerHTML = '<span class="held-kicker">In hand</span><b>' + esc(heldHs.label) + '</b><span>' + esc(heldHs.tool.label) + heldNote + ' \u00b7 click empty air to put down</span>';
      } else held.hidden = true;
    }
    const hand = document.getElementById('closeup-hand'); if (hand) hand.classList.toggle('holding', !!heldHs);
    const canvas = document.getElementById('closeup-canvas');
    if (canvas) canvas.setAttribute('aria-label', toolMode ? '3D close-up of ' + name + ' and its pot on a tool desk. Move the floating hand to pick up a tool, then click the pot, plant or pests to use it. Click empty air to put the tool down; drag to rotate; Back or Escape returns to the glasshouse.' : '3D close-up of ' + name + ' and its pot. Drag to rotate. ' + (p.dead ? 'Click the husk to clear it.' : 'Click the pot to water, the leaves to mist, and the brass tools or bottles to act.') + ' Back or Escape returns to the glasshouse.');
    this._paintCloseupFlash();
  }

  _paintCloseupFlash() {
    const el = document.getElementById('closeup-flash'); if (!el) return;
    const f = this.app.closeup && this.app.closeup.flash;
    if (f && f.until > performance.now()) { el.textContent = f.text; el.className = `closeup-flash show ${f.kind || ''}`; }
    else { el.textContent = ''; el.className = 'closeup-flash'; }
  }

  _closeupFlash(text, kind = '') {
    const app = this.app; if (!app.closeup) return;
    const token = ++app.closeup.flashToken;
    app.closeup.flash = { text, kind, until: performance.now() + 2700, token };
    this._paintCloseupFlash();
    clearTimeout(this._closeupFlashTimer);
    this._closeupFlashTimer = setTimeout(() => {
      if (this.app.closeup && this.app.closeup.flash && this.app.closeup.flash.token === token) { this.app.closeup.flash = null; this._paintCloseupFlash(); }
    }, 2700);
  }

  _hideCloseupTip() { const tip = document.getElementById('closeup-tip'); if (tip) tip.hidden = true; }

  _updateFloatingHand(e) {
    const app = this.app, r = this.closeupRenderer, hand = document.getElementById('closeup-hand'), stage = document.getElementById('closeup-stage');
    if (!hand || !stage) return;
    const onCanvas = !!(e && e.target && e.target.id === 'closeup-canvas');
    if (!r || !r.toolMode || (!onCanvas && !this._closeupDrag)) { hand.hidden = true; if (r) r.pointerIn = false; return; }
    const sr = stage.getBoundingClientRect(), x = e.clientX - sr.left, y = e.clientY - sr.top;
    hand.hidden = false;
    hand.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    hand.classList.toggle('holding', !!(app.closeup && app.closeup.tool));
    hand.classList.toggle('grabbing', !!this._closeupDrag);
    r.pointerX = x; r.pointerY = y; r.pointerIn = true;
  }

  _closeupHover(e) {
    const app = this.app, r = this.closeupRenderer; if (!app.closeup || app.closeup.closing || !r) return;
    const hs = r.pick(e.clientX, e.clientY);
    r.hoverId = hs ? hs.id : null;
    if (e.target && e.target.id === 'closeup-canvas') e.target.style.cursor = r.toolMode ? 'none' : (hs ? (hs.enabled ? 'pointer' : 'not-allowed') : 'grab');
    const tip = document.getElementById('closeup-tip'); if (!tip) return;
    if (!hs) { tip.hidden = true; return; }
    tip.hidden = false; tip.className = 'closeup-tip' + (hs.enabled ? '' : ' off');
    tip.innerHTML = '<span class="tip-where">' + esc(hs.where) + '</span><b>' + esc(hs.label) + '</b>' + (hs.enabled ? '' : '<small>' + esc(hs.reason || 'Not available now') + '</small>');
    const anchor = r.projectedHotspots.find((h) => h.id === hs.id), stage = document.getElementById('closeup-stage');
    if (anchor && stage) {
      const sr = stage.getBoundingClientRect(), tw = tip.offsetWidth || 210, th = tip.offsetHeight || 58;
      let left = anchor.x + 20, top = anchor.y - 28;
      if (left + tw > sr.width - 8) left = anchor.x - tw - 20;
      if (left < 8) left = 8; if (top < 8) top = 8; if (top + th > sr.height - 8) top = sr.height - th - 8;
      tip.style.left = left + 'px'; tip.style.top = top + 'px';
    }
  }

  // Keeps the zoom readout and +/− buttons in step with the camera while it eases in or out.
  _syncCloseupViewUi() {
    const r = this.closeupRenderer, app = this.app;
    if (!r || !app.closeup) return;
    const wrap = document.getElementById('closeup-viewctl'); if (!wrap) return;
    if (typeof r.zoomBy !== 'function') { wrap.hidden = true; return; }
    wrap.hidden = false;
    const pct = Math.round((r.targetZoom != null ? r.targetZoom : 1) * 100);
    if (pct === this._closeupZoomPct) return;
    this._closeupZoomPct = pct;
    const read = document.getElementById('closeup-zoom-readout'); if (read) read.textContent = pct + '%';
    const zin = wrap.querySelector('[data-action="closeup-zoom-in"]'), zout = wrap.querySelector('[data-action="closeup-zoom-out"]');
    if (zin) zin.disabled = r.targetZoom >= (r.zoomMax || 1.6) - 0.002;
    if (zout) zout.disabled = r.targetZoom <= (r.zoomMin || 0.65) + 0.002;
  }

  // Scroll wheel over the close-up stage zooms toward the pot and leaves; the side card still scrolls normally.
  _onCloseupWheel(e) {
    const app = this.app, r = this.closeupRenderer;
    if (!app.closeup || app.closeup.closing || !r || typeof r.zoomBy !== 'function') return;
    const stage = document.getElementById('closeup-stage');
    if (!stage || !e.target || (e.target !== r.canvas && e.target.id !== 'closeup-stage')) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 0.045 : e.deltaMode === 2 ? 0.5 : 0.0016;
    const delta = Math.max(-1.4, Math.min(1.4, -e.deltaY * unit));
    r.zoomBy(Math.exp(delta * 0.72));
    this._syncCloseupViewUi();
  }

  _onCloseupPointerDown(e) {
    const app = this.app, r = this.closeupRenderer;
    if (!app.closeup || app.closeup.closing || !r || !e.target || e.target.id !== 'closeup-canvas') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this._closeupPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this._closeupPointers.size >= 2 && typeof r.zoomBy === 'function') {
      // Two fingers: pinch to zoom. The plant does not turn until every finger has lifted.
      const pts = Array.from(this._closeupPointers.values());
      this._closeupPinch = { d0: Math.max(24, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)), z0: r.targetZoom };
      this._closeupDrag = null;
      if (r.stopOrbit) r.stopOrbit();
      const hand = document.getElementById('closeup-hand'); if (hand) hand.classList.remove('pressing', 'grabbing');
      this._hideCloseupTip();
      e.preventDefault();
      return;
    }
    if (this._closeupPinch) return;
    if (r.stopOrbit) r.stopOrbit();
    this._closeupDrag = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, yaw0: r.targetYaw, pitch0: r.targetPitch, moved: false, vYaw: 0, vPitch: 0, lastX: e.clientX, lastY: e.clientY, lastT: performance.now() };
    r.hoverId = null; this._hideCloseupTip();
    try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    if (!r.toolMode) e.target.style.cursor = 'grabbing';
    if (e.target.focus) { try { e.target.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
    this._updateFloatingHand(e);
    const hand = document.getElementById('closeup-hand'); if (hand) hand.classList.add('pressing');
    e.preventDefault();
  }

  _onCloseupPointerMove(e) {
    const app = this.app; if (!app.closeup || app.closeup.closing) return;
    const r = this.closeupRenderer; if (!r) return;
    if (this._closeupPointers.has(e.pointerId)) this._closeupPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = this._closeupPinch;
    if (pinch) {
      if (this._closeupPointers.size >= 2 && typeof r.setZoom === 'function') {
        const pts = Array.from(this._closeupPointers.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        r.setZoom(pinch.z0 * d / pinch.d0);
        this._syncCloseupViewUi();
      }
      return;
    }
    const drag = this._closeupDrag;
    if (drag && drag.pointerId === e.pointerId) {
      const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) {
        if (typeof r.clampOrbit === 'function') {
          // Wide orbit: all the way round the pot, and up to a steep look down over the leaves.
          const o = r.clampOrbit(drag.yaw0 + dx * 0.0078, drag.pitch0 + dy * 0.0042);
          const now = performance.now(), dt = Math.max(8, now - drag.lastT);
          drag.vYaw = ((e.clientX - drag.lastX) / dt) * 0.0078 * 1000;
          drag.vPitch = ((e.clientY - drag.lastY) / dt) * 0.0042 * 1000;
          drag.lastX = e.clientX; drag.lastY = e.clientY; drag.lastT = now;
          if (r.stopOrbit) r.stopOrbit();
          r.targetYaw = o.yaw; r.targetPitch = o.pitch;
        } else {
          r.targetYaw = Math.max(-0.82, Math.min(0.82, drag.yaw0 + dx * 0.0062));
          r.targetPitch = Math.max(0.04, Math.min(0.34, drag.pitch0 + dy * 0.003));
        }
        this._hideCloseupTip();
      }
      this._updateFloatingHand(e);
      return;
    }
    if (e.target && e.target.id === 'closeup-canvas') { this._updateFloatingHand(e); this._closeupHover(e); }
    else { this._updateFloatingHand(null); if (r.hoverId) { r.hoverId = null; this._hideCloseupTip(); } }
  }

  _onCloseupPointerUp(e) {
    const app = this.app, r = this.closeupRenderer; if (!app.closeup || !r) return;
    this._closeupPointers.delete(e.pointerId);
    if (this._closeupPinch) {
      if (this._closeupPointers.size < 2) this._closeupPinch = null;
      return;
    }
    const drag = this._closeupDrag; if (!drag || drag.pointerId !== e.pointerId) return;
    this._closeupDrag = null;
    const canvas = document.getElementById('closeup-canvas');
    if (canvas) { if (!r.toolMode) canvas.style.cursor = 'grab'; try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
    const hand = document.getElementById('closeup-hand'); if (hand) { hand.classList.remove('pressing', 'grabbing'); }
    if (!drag.moved && !app.closeup.closing) {
      const hs = r.pick(e.clientX, e.clientY);
      if (hs) this._activateHotspot(hs);
      else if (r.toolMode && app.closeup.tool && !app.closeup.busy) {
        app.closeup.tool = null; r.selectedTool = null; this._hideCloseupTip(); r.hoverId = null;
        this._closeupFlash('Tool returned to the desk.', 'ok'); app.commit();
      } else this._closeupHover(e);
    } else if (drag.moved && typeof r.impulseOrbit === 'function') {
      // A flick keeps the plant turning for a moment, then settles.
      r.impulseOrbit(drag.vYaw * 0.55, drag.vPitch * 0.5);
    }
    if (r && r.toolMode) this._updateFloatingHand(e);
  }

  _onCloseupCancel(e) {
    this._closeupPointers.delete(e.pointerId);
    if (this._closeupPinch && this._closeupPointers.size < 2) this._closeupPinch = null;
    const drag = this._closeupDrag; if (drag && drag.pointerId === e.pointerId) {
      this._closeupDrag = null; const c = document.getElementById('closeup-canvas'); if (c && !(this.closeupRenderer && this.closeupRenderer.toolMode)) c.style.cursor = 'grab';
      const hand = document.getElementById('closeup-hand'); if (hand) hand.classList.remove('pressing', 'grabbing');
    }
  }

  _activateHotspot(hs) {
    const app = this.app, cfg = app.config, s = app.state; if (!app.closeup || app.closeup.closing) return;
    const i = app.closeup.bedIndex, p = s.beds[i] && s.beds[i].plant; if (!p) return;
    const r = this.closeupRenderer;
    if (app.closeup.busy) return;
    // ---- clutter on the old desk: free to tidy away with a click, with or without a tool in hand ----
    if (hs.kind === 'junk' && r && r.toolMode) {
      if (!tidyDeskPiece(s, i, hs.junkIndex)) return;
      if (r.triggerFx) r.triggerFx('burst', [hs.anchor ? hs.anchor[0] : 0, 0.2, hs.anchor ? hs.anchor[2] : 1.2], [214, 190, 148]);
      this._closeupFlash((hs.label || 'Junk') + ' tidied away.', 'ok');
      app.commit();
      return;
    }
    // ---- tool-desk mode (Three.js close-up): pick up a tool, then use it on a target ----
    if (r && r.toolMode && hs.kind === 'tool') {
      const toolHs = r.toolModels && r.toolModels.get(hs.toolId);
      const spec = toolHs ? toolHs.spec : null;
      if (!spec) { this._closeupFlash('That tool is no longer on the desk.', 'warn'); return; }
      if (!spec.enabled) { this._closeupFlash(spec.reason || 'That tool cannot be used just now.', 'warn'); return; }
      app.closeup.tool = spec.id; r.selectedTool = spec.id; r.hoverId = null; this._hideCloseupTip();
      this._closeupFlash(spec.name + ' in hand. Click the pot, plant or pests to use it; click empty air to put it down.', 'ok');
      app.commit();
      return;
    }
    if (r && r.toolMode && hs.kind === 'target') {
      const toolId = app.closeup.tool;
      if (!toolId) { this._closeupFlash('Pick up a tool from the desk first.', 'warn'); return; }
      const sc = r.scene, toolHs = sc && sc.hotspots ? sc.hotspots.find((h) => h.kind === 'tool' && h.toolId === toolId) : null;
      if (!toolHs) { app.closeup.tool = null; r.selectedTool = null; this._closeupFlash('That tool is back on the desk. Pick another up.', 'warn'); app.commit(); return; }
      const act = toolActionFor(toolHs.tool, hs, s, cfg, i);
      if (!act.ok) { this._closeupFlash(act.reason || 'That tool will not work there.', 'warn'); return; }
      if (act.kind === 'net') {
        const pe = (p.pests || []).find((x) => x.pestId === act.pestId && x.count > 0);
        if (!pe) { this._closeupFlash('The pest is gone.', 'warn'); return; }
        // Animate the sweep first; then the net returns to the desk while the existing capture bar opens.
        app.closeup.busy = true;
        if (r.triggerHeld) r.triggerHeld('net');
        if (r.triggerFx) r.triggerFx('mist', [hs.anchor ? hs.anchor[0] : 0, (hs.anchor ? hs.anchor[1] : 1.6) + 0.1, hs.anchor ? hs.anchor[2] : 0.3], [226, 232, 220]);
        this._closeupFlash('The net sweeps toward the ' + (cfg.pests.list[act.pestId] ? cfg.pests.list[act.pestId].name : 'pest') + '...', 'ok');
        clearTimeout(this._netTimer);
        this._netTimer = setTimeout(() => {
          const a = this.app; if (!a.closeup || a.closeup.closing) return;
          a.closeup.busy = false; a.closeup.tool = null; r.selectedTool = null; r.hoverId = null; this._hideCloseupTip();
          a.capture = { bedIndex: i, pestId: act.pestId, lamp: false, startedAt: performance.now(), result: null, pos: 0 };
          a.commit();
          const btn = document.getElementById('capture-strike'); if (btn) btn.focus();
        }, 340);
        return;
      }
      const res = performToolAction(act, s, cfg, i);
      const texts = { water: 'Watered to the root.', mist: 'A cool mist settles on the leaves.', cutting: 'Cutting taken.', seed: 'Seed collected.', item: toolHs.tool.name + ' used.', clear: 'The husk is cleared.' };
      const fxType = act.kind === 'water' ? 'water' : act.kind === 'mist' ? 'mist' : act.kind === 'cutting' ? 'cut' : act.kind === 'clear' ? null : 'burst';
      const fxAnchor = act.kind === 'water' ? [0, 1.0, 0.1] : (hs.anchor || [0, 1.5, 0.2]);
      const fxColor = act.kind === 'water' ? [142, 206, 232] : act.kind === 'mist' ? [196, 232, 228] : act.kind === 'cutting' ? [244, 204, 128] : [238, 204, 132];
      if (!res || !res.ok) { this._closeupFlash(res && res.message ? res.message : 'That cannot be done.', 'warn'); return; }
      if (fxType && r.triggerFx) r.triggerFx(fxType, fxAnchor, fxColor);
      if (r.triggerHeld) r.triggerHeld(act.kind);
      this._closeupFlash(texts[act.kind] || res.message || 'Done.', 'ok');
      app.commit();
      return;
    }
    if (!hs.enabled) { this._closeupFlash(hs.reason || 'That cannot be done just now.', 'warn'); return; }
    const finish = (res, okText, fxType, anchor, color) => {
      if (!res || !res.ok) { this._closeupFlash(res && res.message ? res.message : 'That cannot be done.', 'warn'); return; }
      if (this.closeupRenderer && fxType) this.closeupRenderer.triggerFx(fxType, anchor, color);
      this._closeupFlash(okText || res.message || 'Done.', 'ok');
      app.commit();
    };
    // ---- direct-click mode (kept for the Canvas 2D fallback renderer) ----
    switch (hs.kind) {
      case 'water': finish(R.applyAction(s, cfg, 'water', i), 'Watered to the root.', 'water', [0, 1.0, 0.1], [142, 206, 232]); break;
      case 'mist': finish(R.applyAction(s, cfg, 'mist', i), 'A cool mist settles on the leaves.', 'mist', hs.anchor, [196, 232, 228]); break;
      case 'cutting': finish(R.takeCutting(s, cfg, i), 'Cutting taken.', 'cut', hs.anchor, [244, 204, 128]); break;
      case 'seed': finish(R.takeSeed(s, cfg, i), 'Seed collected.', 'burst', hs.anchor, [244, 218, 142]); break;
      case 'item': {
        const def = cfg.items[hs.itemId];
        finish(R.useItem(s, cfg, i, hs.itemId), def ? def.name + ' used.' : '', 'burst', hs.anchor, [238, 198, 132]); break;
      }
      case 'pest': {
        if (R.actionsLeft(s, cfg) <= 0) { this._closeupFlash("The day's strength is spent. End the day and take your rest.", 'warn'); break; }
        const pe = (p.pests || []).find((x) => x.pestId === hs.pestId && x.count > 0);
        if (!pe) { this._closeupFlash('The pest is gone.', 'warn'); break; }
        app.capture = { bedIndex: i, pestId: hs.pestId, lamp: false, startedAt: performance.now(), result: null, pos: 0 };
        app.commit();
        const btn = document.getElementById('capture-strike'); if (btn) btn.focus();
        break;
      }
      case 'clear': {
        const res = R.clearBed(s, cfg, i);
        if (!res.ok) { this._closeupFlash(res.message, 'warn'); break; }
        app.commit();
        break;
      }
      default: break;
    }
  }

  _toast(text) {
    const root = document.getElementById('toast-root');
    const old = root.querySelector('.toast.flash');
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'toast flash';
    el.innerHTML = `<div class="toast-text">${esc(text)}</div>`;
    root.appendChild(el);
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { if (el.isConnected) el.remove(); }, 2600);
  }

  _value(selector) {
    const el = document.querySelector(selector);
    return el ? String(el.value == null ? '' : el.value) : '';
  }

  async _copy(text, okMessage, selectId) {
    let done = false;
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); done = true; }
    } catch (err) { done = false; }
    if (!done) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select();
        done = document.execCommand('copy');
        ta.remove();
      } catch (err) { done = false; }
    }
    if (done) { this._toast(okMessage); return true; }
    const el = selectId ? document.getElementById(selectId) : null;
    if (el) { el.focus(); if (el.select) el.select(); }
    this._toast(el ? 'Your browser would not copy it for me — the text is selected, so press Ctrl+C.' : 'Your browser blocked copying just now. Try once more.');
    return false;
  }

  _onClick(e) {
    // Room clicks: tidy junk, walk over to an old table or workbench, or open a close-up.
    if (e.target && e.target.id === 'room-canvas' && !this.app.closeup) { this._onRoomCanvasClick(e); return; }
    // Shop clicks: goods on the 3D counter run the same action as their ledger button.
    if (e.target && e.target.id === 'shop-canvas' && this.app.view === 'arcade') { this._onShopCanvasClick(e); return; }
    const target = e.target.closest('[data-action]');
    if (!target) return;
    this._act(target, e);
  }

  // Perform one data-action. `target` is normally the clicked element; shop clicks pass a
  // plain { dataset } stand-in so the 3D counter and the ledger share every case below.
  _act(target, e) {
    const action = target.dataset.action;
    const app = this.app, cfg = app.config, s = app.state;
    if (target.tagName === 'A') e.preventDefault();
    if (target.disabled) return;
    const doCommit = () => app.commit();
    const handle = (res, closeModal = false) => {
      if (!res || res.ok === false) { this._toast(res && res.message ? res.message : 'That cannot be done.'); if (app.capture) { app.capture = null; if (closeModal) app.modal = null; doCommit(); } return; }
      if (closeModal) { app.modal = null; app.capture = null; }
      doCommit();
    };
    switch (action) {
      case 'nav': app.view = target.dataset.view; app.modal = null; app.capture = null; app.instrument = null; if (app.view !== 'glasshouse') { app.roomDrawer = false; app.roomFocus = null; this._hideRoomHover(); } if (app.view !== 'arcade') { app.shopDrawer = false; app.shopSel = null; this._shopHover = null; } doCommit(); break;
      case 'toggle-room-full': { app.roomFull = !(app.roomFull !== false); app.roomFocus = null; app.roomDrawer = false; this._hideRoomHover(); this.render(); break; }
      case 'room-focus-table': { const i = Number(target.dataset.index); if (OLD_TABLES[i]) { app.roomFocus = { kind: 'table', index: i }; this._hideRoomHover(); this.render(); if (!e.detail) this._focusSoon('#gh-focus .btn.primary, #gh-focus .btn'); } break; }
      case 'room-focus-bay': { const i = Number(target.dataset.bed); if (Number.isInteger(i) && i >= 0 && i < s.beds.length) { app.selectedBed = i; app.roomFocus = { kind: 'bay', index: i }; this._hideRoomHover(); this.render(); if (!e.detail) this._focusSoon('#gh-focus .btn.primary, #gh-focus .btn'); } break; }
      case 'room-step': {
        const kind = target.dataset.kind, dir = Number(target.dataset.dir) || 1, f = this._validRoomFocus();
        if (kind === 'table') app.roomFocus = { kind: 'table', index: stepIndex(f && f.kind === 'table' ? f.index : 0, dir, OLD_TABLES.length) };
        else { const ni = stepIndex(app.selectedBed, dir, s.beds.length); if (ni >= 0) { app.selectedBed = ni; app.roomFocus = { kind: 'bay', index: ni }; } }
        this._hideRoomHover(); this.render(); if (!e.detail) this._focusSoon(`.gh-focus [data-action="room-step"][data-dir="${dir}"]`); break;
      }
      case 'room-overview': { const f = this._validRoomFocus(); app.roomFocus = null; this._hideRoomHover(); this.render(); if (!e.detail) this._focusSoon(f && f.kind === 'table' ? `.gh-table-btn[data-index="${f.index}"]` : '.gh-table-btn'); break; }
      case 'room-drawer': { app.roomDrawer = !app.roomDrawer; this.render(); const btn = document.querySelector('.gh-drawer-close') || document.querySelector('.gh-hud [data-action="room-drawer"]'); if (btn) { try { btn.focus({ preventScroll: true }); } catch (err) { /* ignore */ } } break; }
      case 'tidy-old-table': { const i = Number(target.dataset.index); if (tidyOldTable(s, i)) { app.commit(); this._toast(`Old worktable ${OLD_TABLES[i].numeral} cleared of junk.`); if (!e.detail) this._focusSoon('#gh-focus [data-action="room-overview"]'); } break; }
      case 'select-bed': { const b = Number(target.dataset.bed); if (b >= 0 && b < s.beds.length) { app.selectedBed = b; } doCommit(); break; }
      case 'instrument': { const id = target.dataset.instrument; app.instrument = app.instrument === id ? null : id; doCommit(); break; }
      case 'act': { const res = R.applyAction(s, cfg, target.dataset.act, app.selectedBed); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'end-day': {
        const res = R.endDay(s, cfg); doCommit();
        const p = R.livingPlant(s.beds[app.selectedBed]);
        if (p && p.dead) this._toast(`The ${R.plantDisplay(p, cfg)} is dead.`);
        break;
      }
      case 'item-use': handle(R.useItem(s, cfg, app.selectedBed, target.dataset.item)); break;
      case 'take-cutting': handle(R.takeCutting(s, cfg, app.selectedBed)); break;
      case 'take-seed': handle(R.takeSeed(s, cfg, app.selectedBed)); break;
      case 'clear-bed': handle(R.clearBed(s, cfg, app.selectedBed)); break;
      case 'plant': { const res = R.plantFromStock(s, cfg, app.selectedBed, target.dataset.kind, Number(target.dataset.index)); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'ask-build': app.modal = { type: 'build' }; doCommit(); break;
      case 'build-bed': { const res = R.buyBed(s, cfg, target.dataset.type); if (res.ok) { app.modal = null; doCommit(); } else this._toast(res.message); break; }
      case 'open-closeup': {
        const idx = app.selectedBed, p = s.beds[idx] && s.beds[idx].plant;
        if (!p) { this._toast('There is nothing in this bay to inspect.'); break; }
        this.openCloseup(idx, e.clientX, e.clientY); break;
      }
      case 'closeup-close': this.closeCloseup(); break;
      case 'closeup-zoom-in': { const r = this.closeupRenderer; if (r && typeof r.zoomBy === 'function') { r.zoomBy(1.18); this._syncCloseupViewUi(); } break; }
      case 'closeup-zoom-out': { const r = this.closeupRenderer; if (r && typeof r.zoomBy === 'function') { r.zoomBy(1 / 1.18); this._syncCloseupViewUi(); } break; }
      case 'closeup-reset-view': { const r = this.closeupRenderer; if (r && typeof r.resetView === 'function') { r.resetView(); this._syncCloseupViewUi(); } break; }
      case 'modal-close': app.modal = null; if (app.clearInvite) app.clearInvite(); doCommit(); break;
      case 'modal-backdrop': if (e.target === target) { app.modal = null; if (app.clearInvite) app.clearInvite(); doCommit(); } break;
      case 'ask-wipe': app.modal = { type: 'wipe' }; doCommit(); break;
      case 'confirm-wipe': app.modal = null; app.newGame(); break;
      case 'dismiss-rank': s.pendingRankUp = null; doCommit(); break;
      case 'valve': { const res = R.setValve(s, cfg, target.dataset.valve); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'arcade-tab': {
        const tab = target.dataset.tab, kk = cfg.shops.list[tab];
        if (target.dataset.locked === '1' && kk) { this._toast(`${kk.name} opens at Rank ${kk.rankReq}.`); break; }
        app.arcadeTab = tab; app.shopSel = null; this._shopHover = null;
        if (this.shopRenderer) { this.shopRenderer.hoverId = null; this.shopRenderer.selectedId = null; this.shopRenderer.pointerU = 0.5; this.shopRenderer.pointerV = 0.5; }
        doCommit(); break;
      }
      case 'shop-step': {
        app.arcadeTab = stepKeeper(s, cfg, this._shopKeeper(), Number(target.dataset.dir) || 1);
        app.shopSel = null; this._shopHover = null;
        if (this.shopRenderer) { this.shopRenderer.hoverId = null; this.shopRenderer.selectedId = null; }
        doCommit(); break;
      }
      case 'shop-ledger': { app.shopDrawer = !app.shopDrawer; this.render(); const btn = document.querySelector('.shop-drawer .gh-drawer-close') || document.querySelector('.shop-hud [data-action="shop-ledger"]'); if (btn) { try { btn.focus({ preventScroll: true }); } catch (err) { /* ignore */ } } break; }
      case 'toggle-arcade-full': { app.arcadeFull = !(app.arcadeFull !== false); app.shopDrawer = false; app.shopSel = null; this._shopHover = null; this.render(); break; }
      case 'goto-fence': app.arcadeTab = 'fence'; app.shopSel = null; doCommit(); break;
      case 'buy': { const res = R.buyItem(s, cfg, target.dataset.keeper, target.dataset.item); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'sell-part': handle(R.sellPart(s, cfg, target.dataset.part, 999)); break;
      case 'sell-cutting': handle(R.sellCutting(s, cfg, Number(target.dataset.index))); break;
      case 'sell-curio': handle(R.sellCurio(s, cfg, target.dataset.item)); break;
      case 'sell-plant': { const bedBefore = s.beds[Number(target.dataset.bed)]; const res = R.sellPlant(s, cfg, Number(target.dataset.bed), target.dataset.channel); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'deliver-commission': handle(R.deliverCommission(s, cfg, Number(target.dataset.bed))); break;
      case 'enter-show': { const res = R.enterShow(s, cfg, Number(target.dataset.bed)); if (res.ok) { app.view = 'show'; doCommit(); } else this._toast(res.message); break; }
      case 'craft': { const res = R.craft(s, cfg, target.dataset.recipe); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'graft': { const a = document.getElementById('graft-a'), b = document.getElementById('graft-b'); if (!a || !b) break; const res = R.graft(s, cfg, Number(a.value), Number(b.value)); if (res.ok) { app.selectedBed = Number(a.value); doCommit(); this._toast(res.message); } else this._toast(res.message); break; }
      case 'fit-implant': { const res = R.applyImplant(s, cfg, Number(target.dataset.bed), target.dataset.item); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'shakedown': { const res = R.resolveShakedown(s, cfg, target.dataset.accept === '1'); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'wake-sopor': { const res = R.wakeFromSopor(s, cfg); if (res.ok) { doCommit(); this._toast(res.message); } else this._toast(res.message); break; }
      case 'spend-favour': { const res = R.spendFavour(s, cfg, target.dataset.reward); if (res.ok) { doCommit(); this._toast(res.message); } else this._toast(res.message); break; }
      case 'capture-start': {
        if (R.actionsLeft(s, cfg) <= 0) { this._toast("The day's strength is spent."); break; }
        const bed = s.beds[Number(target.dataset.bed)]; const p = R.livingPlant(bed);
        if (!p || !(p.pests || []).some((x) => x.pestId === target.dataset.pest && x.count > 0)) { this._toast('The pest is gone.'); break; }
        app.capture = { bedIndex: Number(target.dataset.bed), pestId: target.dataset.pest, lamp: false, startedAt: performance.now(), result: null, pos: 0 };
        doCommit();
        const btn = document.getElementById('capture-strike'); if (btn) btn.focus();
        break;
      }
      case 'capture-lamp-toggle': { if (app.capture && !app.capture.result && (s.inventory.items.pheromone_lamp || 0) > 0) { app.capture.lamp = !app.capture.lamp; doCommit(); } break; }
      case 'capture-strike': this.strike(); break;
      case 'capture-close': app.capture = null; doCommit(); break;

      // ---------- The Post: async multiplayer ----------
      case 'copy-weekly': { const w = SH.weeklyInfo(cfg); this._copy(w.code, 'Weekly tenancy code copied.', 'weekly-code'); break; }
      case 'start-weekly': {
        const w = SH.weeklyInfo(cfg);
        if (w.code === s.share.code) { this._toast('You are already tending this week’s tenancy.'); break; }
        app.modal = { type: 'tenancy-confirm', seed: w.seed, code: w.code, weekly: { id: w.id, monday: w.monday, sunday: w.sunday } };
        doCommit(); break;
      }
      case 'copy-code': this._copy(s.share.code, 'Tenancy code copied.', 'tenancy-code'); break;
      case 'copy-invite': {
        const base = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? `${location.origin}${location.pathname}` : '';
        this._copy(`${base}#tenancy=${s.share.code}`, 'Invitation link copied. Whoever opens it can begin this exact tenancy.', 'tenancy-link'); break;
      }
      case 'join-tenancy': {
        const parsed = SH.parseTenancyCode(this._value('#tenancy-input'), cfg);
        if (!parsed.ok) { this._toast(parsed.error); break; }
        if (parsed.code === s.share.code) { this._toast('You are already tending this tenancy.'); break; }
        const w = SH.weeklyInfo(cfg);
        app.modal = { type: 'tenancy-confirm', seed: parsed.seed, code: parsed.code, weekly: parsed.seed === w.seed ? { id: w.id, monday: w.monday, sunday: w.sunday } : null };
        doCommit(); break;
      }
      case 'accept-tenancy': {
        const m = app.modal;
        if (!m || m.type !== 'tenancy-confirm') break;
        app.newGame({ seed: m.seed, weekly: m.weekly || null, challengeFrom: m.weekly ? 'the Weekly Tenancy' : 'a friend’s tenancy code' });
        this._toast('A new tenancy begins: Day 1, the same seed and weather as everyone on its code.');
        break;
      }
      case 'accept-invite': {
        const m = app.modal;
        if (!m || m.type !== 'invite') break;
        app.newGame({ seed: m.invite.seed, weekly: m.invite.weekly || null, challengeFrom: 'an invitation' });
        this._toast('The invitation is accepted. Your glasshouse starts from Day 1 with its new neighbours in mind.');
        break;
      }
      case 'copy-result': this._copy(SH.encodeResult(s, cfg), 'Result card copied. Send it to the other growers on this tenancy.', 'result-card'); break;
      case 'import-result': {
        const raw = this._value('#result-input').trim();
        const maxLen = (cfg.share && cfg.share.maxCodeLength) || 5000;
        if (raw.length > maxLen) { this._toast('That is far longer than a result card should be. Paste only the GLH1R line.'); break; }
        const dec = SH.decodeResult(raw, cfg);
        if (!dec.ok) { this._toast(dec.error); break; }
        const ent = dec.entry;
        const own = SH.cleanText(s.share.displayName, 24) || SH.defaultGrowerName(s);
        if (ent.code !== s.share.code) { this._toast('That result belongs to another tenancy. Only growers on your tenancy’s code can stand on this board.'); break; }
        if (ent.who.toLowerCase() === own.toLowerCase()) { this._toast('That card is signed with your own name. Sign your own result with a different name, or ask them to.'); break; }
        const key = ent.who.toLowerCase();
        const at = s.share.board.findIndex((x) => String(x.who).toLowerCase() === key);
        if (at >= 0) s.share.board[at] = { ...ent };
        else {
          const max = (cfg.share && cfg.share.maxBoard) || 32;
          if (s.share.board.length >= max) { this._toast(`The board is full (${max} cards). Remove someone first.`); break; }
          s.share.board.push({ ...ent });
        }
        doCommit();
        this._toast(`${ent.who} entered on the board: ${fmt(ent.insight)} Insight on Day ${ent.day}.`);
        break;
      }
      case 'remove-result': { const who = target.dataset.who; s.share.board = s.share.board.filter((x) => String(x.who) !== who); doCommit(); break; }
      case 'copy-card': {
        const from = this._value('#share-name').trim() || SH.defaultGrowerName(s);
        const built = SH.buildShowCard(s, cfg, Number(target.dataset.bed), { from, note: this._value('#card-note') });
        if (!built.ok) { this._toast(built.error); break; }
        this._copy(SH.encodeShowCard(built.card, cfg), `${built.card.n} is ready to send. Paste the card to a friend.`);
        break;
      }
      case 'import-card': {
        const raw = this._value('#card-import').trim();
        const maxLen = (cfg.share && cfg.share.maxCodeLength) || 5000;
        if (raw.length > maxLen) { this._toast('That is far longer than a Show Card should be. Paste only the GLH1C line.'); break; }
        const dec = SH.decodeShowCard(raw, cfg);
        if (!dec.ok) { this._toast(dec.error); break; }
        if (s.share.cards.some((c) => c.id === dec.card.id)) { this._toast('That card is already on your correspondence rack.'); break; }
        const maxCards = (cfg.share && cfg.share.maxCards) || 8;
        if (s.share.cards.length >= maxCards) { this._toast(`The rack is full (${maxCards} cards). Remove one before importing another.`); break; }
        s.share.cards.push({ ...dec.card });
        doCommit();
        this._toast(`${dec.card.from}’s ${dec.card.n} is on the rack and will compete at your next show.`);
        break;
      }
      case 'remove-card': { const id = target.dataset.card; s.share.cards = s.share.cards.filter((c) => c.id !== id); doCommit(); break; }
      default: break;
    }
  }

  _onChange(e) {
    const t = e.target;
    if (t && t.matches && t.matches('[data-share-name]')) {
      // Keep the signature as it is typed, without re-rendering the view out
      // from under the field. Copy actions read the input directly; saves and
      // result cards read state.share.displayName.
      this.app.state.share.displayName = SH.cleanText(t.value, 24);
      if (this.app.silentSave) this.app.silentSave();
    }
  }

  _onKey(e) {
    const app = this.app;
    if (app.capture && !app.capture.result && (e.code === 'Space' || e.key === ' ')) { e.preventDefault(); this.strike(); return; }
    const tag = e.target && e.target.tagName ? e.target.tagName : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    // Close-up camera: + / − zoom, 0 resets, arrow keys look around the plant.
    if (app.closeup && !app.closeup.closing && !app.modal && !typing && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const r = this.closeupRenderer;
      if (r && typeof r.zoomBy === 'function' && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_' || e.key === '0')) {
        if (e.key === '0') { if (typeof r.resetView === 'function') r.resetView(); }
        else if (e.key === '+' || e.key === '=') r.zoomBy(1.18); else r.zoomBy(1 / 1.18);
        this._syncCloseupViewUi(); e.preventDefault(); return;
      }
      if (r && typeof r.nudgeOrbit === 'function' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const dy = e.key === 'ArrowLeft' ? -0.22 : e.key === 'ArrowRight' ? 0.22 : 0;
        const dp = e.key === 'ArrowUp' ? 0.11 : e.key === 'ArrowDown' ? -0.11 : 0;
        r.nudgeOrbit(dy, dp); this._hideCloseupTip(); e.preventDefault(); return;
      }
    }
    // In the 3D Arcade, Left / Right walk between the shops that are open to you.
    const shopNav = app.view === 'arcade' && app.arcadeFull !== false && !app.modal && !app.capture && !typing && !e.altKey && !e.ctrlKey && !e.metaKey;
    if (shopNav && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      app.arcadeTab = stepKeeper(app.state, app.config, this._shopKeeper(), dir);
      app.shopSel = null; this._shopHover = null;
      if (this.shopRenderer) { this.shopRenderer.hoverId = null; this.shopRenderer.selectedId = null; }
      this.render();
      e.preventDefault(); return;
    }
    const roomNav = app.view === 'glasshouse' && app.roomFull !== false && !app.closeup && !app.modal && !app.capture && !typing && !e.altKey && !e.ctrlKey && !e.metaKey;
    if (roomNav && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const dir = e.key === 'ArrowRight' ? 1 : -1, f = this._validRoomFocus();
      if (f) {
        if (f.kind === 'table') app.roomFocus = { kind: 'table', index: stepIndex(f.index, dir, OLD_TABLES.length) };
        else { const ni = stepIndex(app.selectedBed, dir, app.state.beds.length); if (ni >= 0) { app.selectedBed = ni; app.roomFocus = { kind: 'bay', index: ni }; } }
        this._hideRoomHover(); this.render();
        const b = document.querySelector(`.gh-focus [data-action="room-step"][data-dir="${dir}"]`);
        if (b) { try { b.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
        e.preventDefault(); return;
      }
    }
    if (e.key === 'Escape') {
      if (app.capture) { app.capture = null; app.commit(); }
      else if (app.closeup) { e.preventDefault(); if (!app.closeup.closing) this.closeCloseup(); }
      else if (app.modal) { app.modal = null; if (app.clearInvite) app.clearInvite(); app.commit(); }
      else if (app.view === 'glasshouse' && app.roomFull !== false) {
        if (this._validRoomFocus()) { app.roomFocus = null; this._hideRoomHover(); this.render(); e.preventDefault(); }
        else if (app.roomDrawer) { app.roomDrawer = false; this.render(); e.preventDefault(); }
      }
      else if (app.view === 'arcade' && app.arcadeFull !== false) {
        if (app.shopDrawer) { app.shopDrawer = false; this.render(); e.preventDefault(); }
        else if (app.shopSel) { app.shopSel = null; this._paintShopFocus(null); e.preventDefault(); }
      }
    }
  }

  strike() {
    const app = this.app, cfg = app.config, s = app.state; const cap = app.capture;
    if (!cap || cap.result) return;
    const zones = R.captureZones(s, cfg, cap.lamp);
    const pos = cap.pos == null ? 0.5 : cap.pos;
    let outcome = 'miss';
    if (pos >= zones.liveStart && pos <= zones.liveEnd) outcome = 'live';
    else if (pos >= zones.killStart && pos <= zones.killEnd) outcome = 'kill';
    const res = R.resolveCapture(s, cfg, cap.bedIndex, cap.pestId, outcome, cap.lamp);
    const message = !res.ok ? res.message : outcome === 'live'
      ? 'A clean, live capture. Every part is intact; the Codex has been updated.'
      : outcome === 'kill'
        ? 'Too slow, or too rough: the pest is killed in the taking. Only scraps are salvageable.'
        : 'It slips away into the rafters. Nothing gained but a lesson.';
    cap.result = { ok: res.ok, message, outcome: res.ok ? outcome : 'miss' };
    app.commit();
  }
}

function state_glut(s, species) { return s.glut && s.glut[species] ? s.glut[species] : 0; }
