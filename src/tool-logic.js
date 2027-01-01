// The close-up tool desk: which tools are available from existing rules, what
// each tool does to each target (same rules.js calls), and procedural Three.js
// models for the desk and every tool. No new gameplay mechanics live here.

import * as R from './rules.js';
import { unlocked } from './leveling.js';

export const DESK_POS = {
  water: { x: -2.78, z: 1.26, rot: 0.42, scale: 1.0 },
  mist: { x: -2.02, z: 1.72, rot: 0.12, scale: 1.0 },
  cutting: { x: -1.1, z: 1.88, rot: -0.24, scale: 1.0 },
  seed: { x: 1.08, z: 1.88, rot: 0.22, scale: 1.0 },
  net: { x: 2.25, z: 1.5, rot: -0.42, scale: 1.0 },
  clear: { x: 0.0, z: 1.46, rot: 0.15, scale: 1.0 },
};
export function bottlePositions(n) {
  const step = n > 6 ? 0.2 : 0.23, start = -((n - 1) * step) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: start + i * step, z: 1.97 }));
}
function spentReason() { return "The day's strength is spent. End the day and take your rest."; }

// Tool list shown on the desk. Each descriptor also carries its hotspot anchor
// (desk tools are world-fixed; bottles sit in a row at the front).
export function toolSpecs(state, config, bedIndex) {
  const p = state.beds[bedIndex] && state.beds[bedIndex].plant; if (!p) return [];
  const spent = R.actionsLeft(state, config) <= 0, spentWhy = spent ? spentReason() : '';
  const out = [];
  const add = (id, kind, name, label, where, enabled, reason, anchor, r, extra = {}) => out.push({ id, kind, name, label, where, enabled, reason, anchor, r, ...extra });
  if (p.dead) {
    const d = DESK_POS.clear;
    add('clear', 'clear', 'Husk trowel', 'Clear the husk', 'For clearing away dead growth', true, '', [d.x, 0.26, d.z], 0.36);
    return out;
  }
  const cutOk = p.growth + 1e-9 >= config.grafting.cuttingGrowthMin;
  const hasPests = R.pestCount(p) > 0;
  const d = DESK_POS;
  add('water', 'water', 'Watering can', 'Water to the root', 'For the soil and roots', !spent, spentWhy, [d.water.x, 0.32, d.water.z], 0.38, { rot: d.water.rot, scale: d.water.scale });
  add('mist', 'mist', 'Mister', 'Mist the air', 'For cooling the leaves', !spent, spentWhy, [d.mist.x, 0.36, d.mist.z], 0.34, { rot: d.mist.rot, scale: d.mist.scale });
  add('cutting', 'cutting', 'Brass shears', 'Take a cutting', 'For taking a cutting', !spent && cutOk, spent ? spentWhy : 'Too young to spare a cutting.', [d.cutting.x, 0.25, d.cutting.z], 0.35, { rot: d.cutting.rot, scale: d.cutting.scale });
  if (unlocked(state, config, 'propagation')) add('seed', 'seed', 'Seed pouch', 'Collect seed', 'For collecting seed from a bloom', !spent && R.isBloom(config, p), spent ? spentWhy : 'The specimen must be in bloom before it will set seed.', [d.seed.x, 0.28, d.seed.z], 0.34, { rot: d.seed.rot, scale: d.seed.scale });
  add('net', 'net', 'Pest net', 'Catch one', 'For catching a pest', !spent && hasPests, spent ? spentWhy : 'There are no pests here to catch.', [d.net.x, 0.32, d.net.z], 0.38, { rot: d.net.rot, scale: d.net.scale });
  const usable = Object.entries(state.inventory.items || {}).filter(([id, n]) => n > 0 && config.items[id] && config.items[id].use && ['heal', 'growth', 'trap', 'lure'].includes(config.items[id].use.type));
  const bpos = bottlePositions(usable.length);
  usable.forEach(([id, count], idx) => {
    const it = config.items[id], trap = it.use.type === 'trap';
    add(`item:${id}`, 'item', it.name, `${it.name} ×${count}`, trap ? 'For trapping a pest' : 'A dose from the cabinet', !spent && !(trap && !hasPests), spent ? spentWhy : trap ? 'There is no pest here for the trap to take.' : '', [bpos[idx].x, 0.27, bpos[idx].z], 0.18, { itemId: id, rot: (idx % 2 ? -1 : 1) * 0.12, scale: 1.0, index: idx });
  });
  return out;
}

// Decide what a held tool does to a hovered/clicked target, or why it cannot.
export function toolActionFor(tool, target, state, config, bedIndex) {
  const p = state.beds[bedIndex] && state.beds[bedIndex].plant;
  if (!p) return { ok: false, reason: 'There is nothing here to tend.' };
  if (!tool.enabled) return { ok: false, reason: tool.reason || `${tool.name} cannot be used just now.` };
  const spent = R.actionsLeft(state, config) <= 0;
  if (spent && tool.kind !== 'clear') return { ok: false, reason: spentReason() };
  const tt = target.target, toolName = String(tool.name || 'That tool').toLowerCase();
  if (tt === 'husk') {
    if (tool.kind === 'clear') return { ok: true, kind: 'clear', label: 'Clear the husk', target: 'husk' };
    return { ok: false, reason: `The ${toolName} is no use on a dead husk. Try the husk trowel.` };
  }
  if (tt === 'pest') {
    if (tool.kind === 'net') return { ok: true, kind: 'net', pestId: target.pestId, label: `Sweep up a ${config.pests.list[target.pestId].name}`, target: 'pest' };
    if (tool.kind === 'item') {
      const use = config.items[tool.itemId] && config.items[tool.itemId].use;
      if (use && use.type === 'trap') return { ok: true, kind: 'item', itemId: tool.itemId, label: `Set the ${tool.name} on a pest`, target: 'pest' };
      return { ok: false, reason: `The ${toolName} will not help with a pest. Try the net, or a sticky trap.` };
    }
    return { ok: false, reason: `The ${toolName} will not help with a pest. Pick up the net.` };
  }
  // living plant targets: pot, plant, bloom
  switch (tool.kind) {
    case 'water': return { ok: true, kind: 'water', label: 'Water to the root', target: tt };
    case 'mist': return { ok: true, kind: 'mist', label: 'Mist the air', target: tt };
    case 'cutting':
      if (p.growth + 1e-9 < config.grafting.cuttingGrowthMin) return { ok: false, reason: 'Too young to spare a cutting.' };
      return { ok: true, kind: 'cutting', label: 'Take a cutting', target: tt };
    case 'seed':
      if (!R.isBloom(config, p)) return { ok: false, reason: 'The specimen must be in bloom before it will set seed.' };
      return { ok: true, kind: 'seed', label: 'Collect seed', target: tt };
    case 'net': {
      const pests = (p.pests || []).filter((x) => x.count > 0).sort((a, b) => b.count - a.count);
      if (!pests.length) return { ok: false, reason: 'There are no pests here to catch.' };
      return { ok: true, kind: 'net', pestId: pests[0].pestId, label: 'Catch one', target: tt };
    }
    case 'item': {
      const use = config.items[tool.itemId] && config.items[tool.itemId].use;
      if (use && use.type === 'trap' && R.pestCount(p) <= 0) return { ok: false, reason: 'There is no pest here for the trap to take.' };
      return { ok: true, kind: 'item', itemId: tool.itemId, label: `Use the ${tool.name}`, target: tt };
    }
    case 'clear': return { ok: false, reason: 'The husk trowel is only for clearing the dead.' };
    default: return { ok: false, reason: 'That tool will not work here.' };
  }
}

// Execute an action through the existing rule functions. Net is handled by the
// UI because it opens the existing capture timing bar.
export function performToolAction(act, state, config, bedIndex) {
  switch (act.kind) {
    case 'water': return R.applyAction(state, config, 'water', bedIndex);
    case 'mist': return R.applyAction(state, config, 'mist', bedIndex);
    case 'cutting': return R.takeCutting(state, config, bedIndex);
    case 'seed': return R.takeSeed(state, config, bedIndex);
    case 'item': return R.useItem(state, config, bedIndex, act.itemId);
    case 'clear': return R.clearBed(state, config, bedIndex);
    case 'net': return { ok: true };
    default: return { ok: false, message: 'That will not work here.' };
  }
}
