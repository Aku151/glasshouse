// Pure helpers for the interactive Arcade shops. No DOM, no Three.js: safe to
// import from Node tests and from the UI. Every hotspot describes one thing on
// a shop counter and the *existing* rule action it calls, so a click in the 3D
// shop does exactly what the matching button in the shop ledger does.

import * as R from './rules.js';
import { rankFor, unlocked } from './leveling.js';

export const KEEPER_ORDER = ['stall', 'apothecary', 'seedsman', 'blacksmith', 'graftworks', 'patron', 'fence'];

// The flavour line shown at the foot of the 3D shop whenever nothing is hovered.
export const SHOP_BLURB = {
  stall: 'Your own trestle table. Click a bloom in full flower to sell it at the market stall — the ledger lists the Wardian case and auction prices too.',
  apothecary: 'Brown bottles and brass scales. Click a bottle to buy it, or a jar of pest parts to sell what you have caught.',
  seedsman: 'A hundred paper drawers. Click a seed packet to buy it, or a cutting in your keeping on the tray to sell it to Old Pell.',
  blacksmith: 'Soot and honest rivets. Click the coal scuttle, a tool on the rack, a lamp or trap, or the valve wheel for a boiler overhaul.',
  graftworks: 'Where the plant ends and the machine begins. Click a brass implant on the counter to buy it, then fit it at the Bench.',
  patron: 'Lady Vane’s brief is on the desk. Click the card to read it, or a qualifying bloom beside it to deliver it.',
  fence: 'A voice behind the grating. Click an illegal bloom to offer it, a brass token to call in a Favour, or a black packet to buy seed.',
};

export function keeperAvailable(state, config, keeperId) {
  const keeper = config.shops.list[keeperId];
  if (!keeper) return false;
  return rankFor(state.insight.total, config).n >= (keeper.rankReq || 1);
}

export function availableKeepers(state, config) {
  return KEEPER_ORDER.filter((id) => keeperAvailable(state, config, id));
}

// Previous / next shop among those the grower may enter. Wraps around; if the
// current tab is locked (rank changed, odd save) the first open shop is returned.
export function stepKeeper(state, config, current, dir) {
  const open = availableKeepers(state, config);
  if (!open.length) return 'stall';
  const i = open.indexOf(current);
  if (i < 0) return open[0];
  const d = dir < 0 ? -1 : 1;
  return open[((i + d) % open.length + open.length) % open.length];
}

export function itemDescription(config, state, item) {
  const kind = item.kind;
  if (kind === 'item') return config.items[item.itemId] ? config.items[item.itemId].desc : '';
  if (kind === 'tool') return config.tools[item.toolId] ? config.tools[item.toolId].desc : '';
  if (kind === 'coal') return `${item.qty} lumps of good black coal for the firebox.`;
  if (kind === 'seed' || kind === 'illegalSeed') {
    const sp = config.species[item.species];
    if (!sp) return '';
    const board = kind === 'seed' && unlocked(state, config, 'priceBoard') ? ` Guide price ${sp.guidePrice} sovereigns.` : '';
    return `${sp.latin}. ${sp.mechanic} Grows in ${sp.growthPerDay} growth a day.${board}`;
  }
  if (kind === 'service') return `A boiler overhaul: +${item.amount} steam pressure at once.`;
  return '';
}

// Which procedural 3D model the shop renderer should build for a stock line.
export function stockModel(item) {
  if (item.kind === 'item') {
    const id = item.itemId || '';
    if (id === 'pheromone_lamp') return 'lamp';
    if (id === 'sticky_trap') return 'trap';
    if (/tonic/.test(id)) return 'tonic';
    if (/spirit/.test(id)) return 'spirit';
    if (/salts/.test(id)) return 'salts';
    if (/serum/.test(id)) return 'serum';
    if (/feed|nutrient/.test(id)) return 'feed';
    if (/^implant_/.test(id)) return 'implant';
    return 'bottle';
  }
  if (item.kind === 'tool') return 'tool:' + (item.toolId || 'net');
  if (item.kind === 'coal') return 'coal';
  if (item.kind === 'service') return 'valve';
  if (item.kind === 'illegalSeed') return 'black_packet';
  if (item.kind === 'seed') return 'packet';
  return 'bottle';
}

function stockHotspots(state, config, keeperId) {
  const keeper = config.shops.list[keeperId];
  if (!keeper || !keeper.stock) return [];
  const rankN = rankFor(state.insight.total, config).n;
  return keeper.stock.map((item) => {
    const left = state.shop.stock[keeperId] ? (state.shop.stock[keeperId][item.id] || 0) : 0;
    const price = R.shopPrice(state, config, keeperId, item);
    const rankOk = rankN >= (keeper.rankReq || 1) && rankN >= (item.rankReq || 1);
    const already = item.kind === 'tool' && !!(state.tools && state.tools[item.toolId]);
    let reason = '';
    if (!rankOk) reason = `Rank ${item.rankReq || keeper.rankReq || 1} required`;
    else if (already) reason = 'Already owned';
    else if (left <= 0) reason = 'Sold out until the shop restocks';
    else if (state.coins < price) reason = `Not enough sovereigns — ${price} needed`;
    const kindWord = item.kind === 'tool' ? 'Tool' : (item.kind === 'seed' || item.kind === 'illegalSeed') ? 'Seed packet'
      : item.kind === 'coal' ? 'Fuel' : item.kind === 'service' ? 'Service' : 'Stock';
    const desc = itemDescription(config, state, item);
    return {
      id: `stock:${item.id}`, kind: 'stock', group: 'stock', model: stockModel(item),
      itemId: item.id, itemKind: item.kind, speciesId: item.species || null, label: item.name,
      where: `${keeper.name} · ${kindWord}`, desc,
      price, priceText: `${price} sovereigns${price < item.price ? ` (was ${item.price})` : ''}`,
      left, stockText: left > 0 ? `${left} left this cycle` : 'none left this cycle',
      enabled: !reason, reason, owned: already,
      act: { action: 'buy', keeper: keeperId, item: item.id },
      say: `Bought ${item.name} for ${price} sovereigns.`,
    };
  });
}

function favourHotspots(state, config, keeperId) {
  const out = [];
  for (const r of (config.blackMarket.favourShop || [])) {
    const have = Math.floor(state.favour || 0);
    const ok = have >= r.cost;
    out.push({
      id: `favour:${r.id}`, kind: 'favour', group: 'trade', model: r.effect === 'illegalSeed' ? 'black_packet' : 'scroll',
      label: r.name, where: `${config.shops.list[keeperId].name} · Favour`,
      desc: r.desc, price: null, priceText: `${r.cost} Favour`,
      enabled: ok, reason: ok ? '' : `Needs ${r.cost} Favour (you have ${have})`,
      act: { action: 'spend-favour', reward: r.id },
      say: r.prose || `${r.name} called in for ${r.cost} Favour.`,
    });
  }
  return out;
}

function bloomHotspot(state, config, bedIndex, channel, where, extraDesc) {
  const bed = state.beds[bedIndex], p = R.livingPlant(bed), sp = R.speciesOf(config, p), name = R.plantDisplay(p, config);
  const price = R.marketValue(state, config, p, channel);
  const stage = R.stageFor(config, p.growth);
  return {
    id: `bloom:${bedIndex}:${channel}`, kind: 'trade', group: 'trade', model: 'plant', bedIndex,
    label: name, where, desc: extraDesc || `${sp.name} at ${stage.name.toLowerCase()}, in ${R.bedName(state, bedIndex)}.`,
    price, priceText: `${price} sovereigns`, enabled: true, reason: '',
    act: { action: 'sell-plant', bed: String(bedIndex), channel },
    say: channel === 'fence' ? `Offered ${name} to the Fence for ${price} sovereigns.` : `Sold ${name} at the market stall for ${price} sovereigns.`,
  };
}

function stallHotspots(state, config) {
  const out = [];
  state.beds.forEach((bed, i) => {
    const p = R.livingPlant(bed); if (!p) return;
    const sp = R.speciesOf(config, p);
    if (sp.illegal || !R.isBloom(config, p)) return;
    const chans = R.marketChannels(state, config, p).filter((c) => ['stall', 'wardian', 'auction'].includes(c.id));
    const stall = chans.find((c) => c.id === 'stall'); if (!stall) return;
    const better = chans.filter((c) => c.id !== 'stall' && c.price > stall.price).sort((a, b) => b.price - a.price)[0];
    const extra = better ? `In full bloom. The ledger offers ${better.label} at ${better.price} sovereigns for this specimen; clicking here sells at the market stall price.` : 'In full bloom, ready for the stall.';
    out.push(bloomHotspot(state, config, i, 'stall', 'The Market Stall · Consign a bloom', extra));
  });
  const curio = Object.entries(state.inventory.items || {}).filter(([id, n]) => n > 0 && config.items[id] && config.items[id].use && config.items[id].use.type === 'vanity');
  for (const [id, n] of curio) {
    const item = config.items[id];
    out.push({
      id: `curio:${id}`, kind: 'curio', group: 'trade', model: 'curio', label: item.name,
      where: 'The Market Stall · Curio', desc: `A curiosity a passer-by will buy. You have ${n}.`,
      price: item.use.value, priceText: `${item.use.value} sovereigns`, enabled: true, reason: '',
      act: { action: 'sell-curio', item: id }, say: `Sold one ${item.name} for ${item.use.value} sovereigns.`,
    });
  }
  return out;
}

function apothecaryHotspots(state, config) {
  const out = stockHotspots(state, config, 'apothecary');
  for (const [id, n] of Object.entries(state.parts || {})) {
    if (!(n > 0)) continue;
    const unit = config.trade.apothecaryParts[id] || 0;
    if (unit <= 0) continue;
    const mat = config.materials[id] || { name: id }, price = unit * n;
    out.push({
      id: `part:${id}`, kind: 'trade', group: 'trade', model: 'jar', label: mat.name,
      where: 'Mrs. Wicker buys · Pest parts', desc: `${n} in your keeping at ${unit} sovereign each. Selling offers the whole lot.`,
      price, priceText: `${price} sovereigns`, suffixText: `×${n}`, enabled: true, reason: '',
      act: { action: 'sell-part', part: id }, say: `Sold ${n} × ${mat.name} for ${price} sovereigns.`,
    });
  }
  return out;
}

function seedsmanHotspots(state, config) {
  const out = stockHotspots(state, config, 'seedsman');
  (state.cuttings || []).forEach((c, idx) => {
    const sp = config.species[c.species]; if (!sp || sp.illegal) return;
    const price = R.cuttingValue(config, c);
    out.push({
      id: `cutting:${idx}`, kind: 'trade', group: 'trade', model: 'cutting', label: `${c.cultivar ? c.cultivar + ' · ' : ''}${sp.name} cutting`,
      where: 'Old Pell buys · Cuttings in your keeping', desc: `${c.cultivar ? 'A named cultivar cutting. ' : 'An unrooted cutting. '}Old Pell pays about a third of the guide price.`,
      price, priceText: `${price} sovereigns`, enabled: true, reason: '',
      act: { action: 'sell-cutting', index: String(idx) }, say: `Sold the ${sp.name} cutting to Old Pell for ${price} sovereigns.`,
    });
  });
  return out;
}

function fenceHotspots(state, config) {
  const out = [];
  state.beds.forEach((bed, i) => {
    const p = R.livingPlant(bed); if (!p) return;
    const sp = R.speciesOf(config, p); if (!sp.illegal) return;
    const name = R.plantDisplay(p, config);
    if (!R.isBloom(config, p)) return;
    const price = R.marketValue(state, config, p, 'fence');
    const heat = Math.round(sp.heatSale * R.hidingFactor(state, config, bed) * 10) / 10;
    const fav = config.blackMarket.favourPerSale;
    out.push(bloomHotspot(state, config, i, 'fence', 'The Fence · Offer an illegal bloom', `In bloom and ready. Pays ${price} sovereigns, Heat +${heat}, Favour +${fav}.`));
    out[out.length - 1].id = `illegalbloom:${i}`;
  });
  out.push(...favourHotspots(state, config, 'fence'));
  out.push(...stockHotspots(state, config, 'fence'));
  return out;
}

function patronHotspots(state, config) {
  const comm = R.commissionDef(state, config);
  if (!comm) return [];
  const req = comm.requires || {};
  const reqText = [req.tag ? `bearing the tag “${req.tag}”` : '', req.minBloomSize ? `bloom form at least ${req.minBloomSize}` : '', req.minScent ? `scent at least ${req.minScent}` : '', req.minRarity ? `rarity at least ${req.minRarity}` : ''].filter(Boolean).join(', ');
  const out = [{
    id: 'commission', kind: 'info', group: 'info', model: 'card', label: comm.title,
    where: 'Lady Vane’s brief', desc: `${comm.desc} Needs: ${reqText || 'any bloom'}. Due Day ${state.patron.deadlineDay}. Pays ${comm.coins} sovereigns and ${comm.reknown} Reknown.`,
    price: comm.coins, priceText: `${comm.coins} sovereigns + ${comm.reknown} Reknown`, enabled: true, reason: '', act: null, say: '',
  }];
  state.beds.forEach((bed, i) => {
    const p = R.livingPlant(bed); if (!p) return;
    if (!R.commissionMeets(config, p, comm)) return;
    const name = R.plantDisplay(p, config);
    out.push({
      id: `deliver:${i}`, kind: 'trade', group: 'trade', model: 'plant', bedIndex: i,
      label: name, where: 'Deliver to Lady Vane', desc: 'Meets the brief. Delivering returns the specimen to her and pays on the spot.',
      price: comm.coins, priceText: `${comm.coins} sovereigns + ${comm.reknown} Reknown`, enabled: true, reason: '',
      act: { action: 'deliver-commission', bed: String(i) },
      say: `Delivered ${name} to Lady Vane: ${comm.coins} sovereigns and ${comm.reknown} Reknown.`,
    });
  });
  return out;
}

// Everything clickable on one keeper's counter, in the order it is laid out.
export function computeHotspots(state, config, keeperId) {
  if (!keeperAvailable(state, config, keeperId)) return [];
  switch (keeperId) {
    case 'stall': return stallHotspots(state, config);
    case 'apothecary': return apothecaryHotspots(state, config);
    case 'seedsman': return seedsmanHotspots(state, config);
    case 'fence': return fenceHotspots(state, config);
    case 'patron': return patronHotspots(state, config);
    default: return stockHotspots(state, config, keeperId);
  }
}

// Changes whenever anything visible on the counter (or its price or reason) changes.
export function shopSignature(hotspots) {
  return JSON.stringify(hotspots.map((h) => [h.id, h.label, h.priceText, h.enabled, h.reason, h.suffixText || '', h.desc, h.left == null ? '' : h.left, h.stockText || '']));
}

// Button wording for the focus card: what a click buys or sells, and for how much.
export function hotspotLabel(hs) {
  if (!hs) return '';
  if (!hs.act) return 'Brief only';
  switch (hs.act.action) {
    case 'buy': return `Buy · ${hs.priceText}`;
    case 'sell-plant': return hs.act.channel === 'fence' ? `Offer to the Fence · ${hs.priceText}` : `Sell at the stall · ${hs.priceText}`;
    case 'sell-part': return `Sell all · ${hs.priceText}`;
    case 'sell-cutting': return `Sell to Old Pell · ${hs.priceText}`;
    case 'sell-curio': return `Sell one · ${hs.priceText}`;
    case 'spend-favour': return `Call it in · ${hs.priceText}`;
    case 'deliver-commission': return `Deliver · ${hs.priceText}`;
    default: return 'Do it';
  }
}

// Where each hotspot's goods and tent-card tag sit on the counter (also used by the
// 3D renderer). Up to seven fit one row on the counter top; busier shops add a raised
// back shelf. x is measured from the centre, y is height, z runs back (negative) to front.
export function slotLayout(n) {
  const out = [];
  if (n <= 0) return out;
  if (n <= 7) {
    const spacing = n <= 5 ? 1.24 : Math.min(0.9, 6.1 / n);
    for (let i = 0; i < n; i++) out.push({ x: (i - (n - 1) / 2) * spacing, y: 1.09, z: 0.3, zone: 'front', scale: 1, tagW: n <= 5 ? 0.92 : 0.84 });
    return out;
  }
  const front = 6, back = n - front;
  for (let i = 0; i < front; i++) out.push({ x: (i - (front - 1) / 2) * 1.04, y: 1.09, z: 0.34, zone: 'front', scale: 0.98, tagW: 0.86 });
  const bs = Math.min(0.82, 5.6 / Math.max(1, back));
  for (let i = 0; i < back; i++) out.push({ x: (i - (back - 1) / 2) * bs, y: 1.86, z: -0.7, zone: 'back', scale: 0.84, tagW: Math.min(0.72, bs - 0.04) });
  return out;
}

// Screen-reader wording for "what a click on the goods will do".
export function hotspotCta(hs) {
  if (!hs) return '';
  if (!hs.act) return 'Brief only — nothing to hand over yet';
  if (!hs.enabled) return hs.reason || 'Not available now';
  const l = hotspotLabel(hs);
  return 'Click to ' + l.charAt(0).toLowerCase() + l.slice(1);
}
