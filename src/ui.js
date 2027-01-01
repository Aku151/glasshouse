// DOM, views, instruments, modals and the little capture game. All rules live in rules.js.

import * as R from './rules.js';
import { rankFor, nextRank, unlocked } from './leveling.js';
import { ConservatoryRenderer } from './render.js';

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
    this._raf = this._raf.bind(this);
    document.addEventListener('click', (e) => this._onClick(e));
    document.addEventListener('change', (e) => this._onChange(e));
    document.addEventListener('keydown', (e) => this._onKey(e));
    requestAnimationFrame(this._raf);
  }

  // ---------- animation loop ----------
  _raf(now) {
    const t = now / 1000;
    const app = this.app;
    if (app.state && app.view === 'glasshouse') {
      const cv = document.getElementById('room-canvas');
      if (cv) {
        if (!this.renderer || this.renderer.canvas !== cv) this.renderer = new ConservatoryRenderer(cv, app.config);
        this.renderer.draw(app.state, app.selectedBed, t);
      }
    }
    if (app.capture) this._drawCapture();
    requestAnimationFrame(this._raf);
  }

  // ---------- top-level render ----------
  render() {
    const app = this.app, cfg = app.config, s = app.state;
    if (!s) return;
    if (app.selectedBed == null || app.selectedBed < 0 || app.selectedBed >= s.beds.length) app.selectedBed = 0;
    if (unlocked(s, cfg, 'patron') && !s.patron) { R.ensurePatron(s, cfg); if (app.silentSave) app.silentSave(); }
    document.getElementById('topbar').innerHTML = this.renderTopbar();
    document.getElementById('nav').innerHTML = this.renderNav();
    document.getElementById('alerts').innerHTML = this.renderAlerts();
    const view = document.getElementById('view');
    view.innerHTML = this.renderView();
    view.dataset.view = app.view;
    document.getElementById('modal-root').innerHTML = this.renderModal();
    document.getElementById('toast-root').innerHTML = this.renderToast();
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
    if (s.showBanUntilDay > s.day) {
      out += `<div class="alert gold" role="status"><div class="alert-text">Your name is off the show entries until <b>Day ${s.showBanUntilDay}</b>.</div></div>`;
    }
    return out;
  }

  renderView() {
    switch (this.app.view) {
      case 'arcade': return this.renderArcade();
      case 'show': return this.renderShow();
      case 'bench': return this.renderBench();
      case 'ladder': return this.renderLadder();
      default: return this.renderGlasshouse();
    }
  }

  // ---------- glasshouse ----------
  renderGlasshouse() {
    const { config: cfg, state: s } = this.app;
    return `<div class="room-layout">
      <div class="room-col">
        <div class="room-frame">
          <div class="room-canvas-wrap"><canvas id="room-canvas" width="1120" height="640" aria-label="The interior of your glasshouse. Click a bay to inspect it."></canvas></div>
        </div>
        <div class="room-caption"><span>Click a bay or choose one below. The brass instruments read only what they are made to read.</span><span>${esc(R.weatherNow(s, cfg).label)} outside</span></div>
        ${this.renderBayStrip()}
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

  renderBayStrip() {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg);
    const items = s.beds.map((bed, i) => {
      const p = bed.plant; const bt = R.bedTypeOf(cfg, bed);
      const name = p ? R.plantDisplay(p, cfg) : `Empty ${bt.name.toLowerCase()}`;
      const sub = p ? (p.dead ? 'Dead' : R.stageFor(cfg, p.growth).name) : bt.name;
      const barCol = p ? (p.dead ? '#7a5a50' : p.severity > 0 ? '#d08a58' : '#8db9a5') : '#4a3f30';
      const barW = p ? Math.max(3, Math.round(p.vigour)) : 0;
      return `<button class="bay-chip${this.app.selectedBed === i ? ' active' : ''}" data-action="select-bed" data-bed="${i}" aria-pressed="${this.app.selectedBed === i}">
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
    const spent = s.actionsUsed >= cfg.day.interventionsPerDay;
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
    const max = cfg.day.interventionsPerDay; const left = Math.max(0, max - s.actionsUsed);
    const spent = left <= 0;
    const pips = Array.from({ length: max }, (_, k) => `<span class="pip${k < left ? ' filled' : ''}"></span>`).join('');
    const noPlant = !p || p.dead;
    const valveOk = unlocked(s, cfg, 'pressureBudget');
    const valve = cfg.boiler.valves[String(s.boiler.valve)];
    const demand = R.totalSteamDemand(s, cfg);
    const vbtns = [1, 2, 3].map((v) => `<button class="valve-btn${s.boiler.valve === v ? ' active' : ''}" data-action="valve" data-valve="${v}" ${valveOk ? '' : 'disabled'} title="${esc(cfg.boiler.valves[String(v)].desc)}">${esc(cfg.boiler.valves[String(v)].name)}</button>`).join('');
    return `<section class="panel-card" aria-label="Interventions">
      <div class="card-title">Interventions <span class="pips" title="${left} of ${max} interventions left today">${pips}</span></div>
      <div class="actions-grid">
        <button class="btn" data-action="act" data-act="water" ${spent || noPlant ? 'disabled' : ''} title="${esc(cfg.actions.water.desc)}"><span class="ico" aria-hidden="true">💧</span>Water<span class="cost">to the root</span></button>
        <button class="btn" data-action="act" data-act="mist" ${spent || noPlant ? 'disabled' : ''} title="${esc(cfg.actions.mist.desc)}"><span class="ico" aria-hidden="true">༄</span>Mist<span class="cost">cool the air</span></button>
        <button class="btn" data-action="act" data-act="stoke" ${spent || s.boiler.coal < cfg.boiler.stoke.coal || s.boiler.pressure >= 100 ? 'disabled' : ''} title="${esc(cfg.actions.stoke.desc)}"><span class="ico" aria-hidden="true">♨</span>Stoke<span class="cost">coal ${s.boiler.coal}</span></button>
      </div>
      <div class="valve-row" role="group" aria-label="Boiler valve">${vbtns}</div>
      <p class="note-line">${valveOk ? `Valve: ${esc(valve.name)}. ${esc(valve.desc)} Bed demand ${one(demand)}. Boiler pressure ${Math.round(s.boiler.pressure)}.` : `Boiler pressure ${Math.round(s.boiler.pressure)} · coal ${s.boiler.coal}. The pressure budget and bed valves open at Rank 5 (Graftsmith); until then the fire warms every bay alike.`}</p>
      <button class="btn primary full big end-day" data-action="end-day">End the day</button>
      <p class="note-line">${spent ? "The day's strength is spent. End the day and take your rest." : `${left} intervention${left === 1 ? '' : 's'} left today. Instruments cost nothing but time.`}</p>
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
  itemDescription(cfg, s, item) {
    const kind = item.kind;
    if (kind === 'item') return cfg.items[item.itemId] ? cfg.items[item.itemId].desc : '';
    if (kind === 'tool') return cfg.tools[item.toolId] ? cfg.tools[item.toolId].desc : '';
    if (kind === 'coal') return `${item.qty} lumps of good black coal for the firebox.`;
    if (kind === 'seed' || kind === 'illegalSeed') {
      const sp = cfg.species[item.species];
      const board = kind === 'seed' && unlocked(s, cfg, 'priceBoard') ? ` Guide price ${sp.guidePrice} sovereigns.` : '';
      return `${sp.latin}. ${sp.mechanic} Grows in ${sp.growthPerDay} growth a day.${board}`;
    }
    if (kind === 'service') return `A boiler overhaul: +${item.amount} steam pressure at once.`;
    return '';
  }

  stockRows(keeperId) {
    const { config: cfg, state: s } = this.app;
    const keeper = cfg.shops.list[keeperId];
    if (!keeper || !keeper.stock) return '';
    const rank = rankFor(s.insight.total, cfg).n;
    return keeper.stock.map((item) => {
      const left = s.shop.stock[keeperId] ? (s.shop.stock[keeperId][item.id] || 0) : 0;
      const rankOk = rank >= (keeper.rankReq || 1) && rank >= (item.rankReq || 1);
      let reason = '';
      if (!rankOk) reason = `Rank ${item.rankReq || keeper.rankReq}`;
      else if (left <= 0) reason = 'Sold out';
      else if (s.coins < item.price) reason = 'Too dear';
      const already = item.kind === 'tool' && s.tools[item.toolId];
      return `<div class="stock-row">
        <div class="stock-info"><div class="stock-name">${esc(item.name)}${already ? ' <span class="chip good">Owned</span>' : ''}</div><div class="stock-desc">${esc(this.itemDescription(cfg, s, item))}</div></div>
        <div class="stock-side"><span class="price">${fmt(item.price)} sovereigns</span><span class="stock-left">${left > 0 ? `${left} left this cycle` : 'none left'}</span>
          <button class="btn small${!reason ? ' primary' : ''}" data-action="buy" data-keeper="${keeperId}" data-item="${item.id}" ${!reason && !already ? '' : 'disabled'}>${already ? 'Owned' : reason || 'Buy'}</button></div>
      </div>`;
    }).join('');
  }

  renderArcade() {
    const { config: cfg, state: s } = this.app;
    const rank = rankFor(s.insight.total, cfg).n;
    const order = ['stall', 'apothecary', 'seedsman', 'blacksmith', 'graftworks', 'patron', 'fence'];
    let tab = this.app.arcadeTab || 'stall';
    if (!order.includes(tab)) tab = 'stall';
    const keeper = cfg.shops.list[tab];
    if (rank < keeper.rankReq) tab = 'stall';
    const tabs = order.map((id) => {
      const k = cfg.shops.list[id]; const locked = rank < k.rankReq;
      return `<button class="arcade-tab${tab === id ? ' active' : ''}${locked ? ' locked' : ''}" data-action="arcade-tab" data-tab="${id}">${esc(k.tab || k.name)}${locked ? ` · R${k.rankReq}` : ''}</button>`;
    }).join('');
    const k = cfg.shops.list[tab];
    let content = '';
    const rel = s.shop.rel[tab] || 0;
    const relName = R.relTier(cfg, rel);
    const relPct = Math.min(100, Math.round(rel / 40 * 100));
    let head = '';
    if (tab === 'stall') {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p></div></div>`;
    } else if (tab === 'patron') {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p></div></div>`;
    } else {
      head = `<div class="keeper-head"><div><h2 class="keeper-name">${esc(k.name)}</h2><div class="keeper-by">${esc(k.keeper)}</div><p class="keeper-tagline">${esc(k.tagline)}</p><p class="keeper-wants"><b>Wants:</b> ${esc(k.wants)}</p></div>
        <div class="rel"><div class="rel-top"><span>Relationship</span><b>${esc(relName)}</b></div><div class="meter" style="margin-top:6px"><div class="meter-fill gold" style="width:${relPct}%"></div></div><div class="rel-top" style="margin-top:4px"><span>${rel} regard</span><span>${s.day >= s.shop.restockDay ? '' : `restocks Day ${s.shop.restockDay}`}</span></div></div></div>`;
    }
    content += head;
    if (tab === 'stall') content += this.renderStallTab();
    else if (tab === 'patron') content += this.renderPatronTab();
    else if (tab === 'fence') content += this.renderFenceTab();
    else if (tab === 'apothecary') content += this.renderApothecaryTab();
    else if (tab === 'seedsman') content += this.renderSeedsmanTab();
    else if (tab === 'graftworks') content += `<div class="section-title">Implants &amp; prosthetics</div><div class="stock-list">${this.stockRows(tab)}</div><p class="note-line">Implants are fitted to a living specimen from the Bench. They drink steam and rust in damp beds; the shows judge natural form, and a scandal costs Reknown and a show ban.</p>`;
    else content += `<div class="stock-list">${this.stockRows(tab)}</div><p class="note-line">Buying raises your regard with ${esc(k.keeper)}. First dealings with any keeper pay 100 Insight (Workshop).</p>`;
    return `<div class="view-head"><div><h1 class="view-title">The Arcade</h1><div class="view-sub">Shops under iron and glass. Stock restocks on the show cycle${s.day >= s.shop.restockDay ? '' : ` — next on Day ${s.shop.restockDay}`}. Each keeper remembers how they have been treated.</div></div></div>
      <div class="arcade-tabs" role="tablist" aria-label="Keepers">${tabs}</div>
      <section class="card arcade-card" role="tabpanel">${content}</section>`;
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
    let banner = '';
    if (banned) banner = `<div class="banner warn">You are barred from the shows until Day ${s.showBanUntilDay}.</div>`;
    else if (open) banner = `<div class="banner gold"><b>The ${esc(circuit.name)} is open today.</b> Enter one specimen in full bloom. The committee closes the book at nightfall.</div>`;
    else banner = `<div class="banner">The next show opens on <b>Day ${s.show.nextDay}</b> — in ${inDays} day${inDays === 1 ? '' : 's'}. Use the time to bring a specimen to bloom and to clothe it in the theme.</div>`;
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
        <div class="specimen-actions"><button class="btn small primary" data-action="graft" ${s.actionsUsed >= cfg.day.interventionsPerDay ? 'disabled' : ''}>Graft them</button><span class="note-line" style="margin:0;align-self:center">Both parents must be at least growing. Traits blend with a jitter of ±${cfg.grafting.jitter}; tags combine; a mixed-species child gains +1 rarity. Costs one intervention.</span></div>`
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
          return `<button class="btn tiny" data-action="fit-implant" data-item="${id}" data-bed="${i}" ${s.actionsUsed >= cfg.day.interventionsPerDay ? 'disabled' : ''}>Fit to ${esc(R.plantDisplay(p, cfg))}</button>`;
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

  _onClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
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
      case 'nav': app.view = target.dataset.view; app.modal = null; app.capture = null; app.instrument = null; doCommit(); break;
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
      case 'modal-close': app.modal = null; doCommit(); break;
      case 'modal-backdrop': if (e.target === target) { app.modal = null; doCommit(); } break;
      case 'ask-wipe': app.modal = { type: 'wipe' }; doCommit(); break;
      case 'confirm-wipe': app.modal = null; app.newGame(); break;
      case 'dismiss-rank': s.pendingRankUp = null; doCommit(); break;
      case 'valve': { const res = R.setValve(s, cfg, target.dataset.valve); if (res.ok) doCommit(); else this._toast(res.message); break; }
      case 'arcade-tab': app.arcadeTab = target.dataset.tab; doCommit(); break;
      case 'goto-fence': app.arcadeTab = 'fence'; doCommit(); break;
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
      case 'capture-start': {
        if (s.actionsUsed >= cfg.day.interventionsPerDay) { this._toast("The day's strength is spent."); break; }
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
      default: break;
    }
  }

  _onChange(e) {
    // selects need no immediate action; buttons read their values.
  }

  _onKey(e) {
    const app = this.app;
    if (app.capture && !app.capture.result && (e.code === 'Space' || e.key === ' ')) { e.preventDefault(); this.strike(); return; }
    if (e.key === 'Escape') {
      if (app.capture) { app.capture = null; app.commit(); }
      else if (app.modal) { app.modal = null; app.commit(); }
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
