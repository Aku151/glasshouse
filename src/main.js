// Boot: load the plans, remember the last tenancy, open the doors.

import { loadConfig } from './config.js';
import { newGame } from './rules.js';
import { readSave, writeSave, migrate } from './state.js';
import { parseTenancyCode, weeklyInfo } from './share.js';
import { UI } from './ui.js';

const boot = document.getElementById('boot');
const bootText = document.getElementById('boot-text');

function readInvite(hash, config) {
  const m = String(hash || '').match(/[#&?]tenancy=([^&\s]+)/);
  if (!m) return null;
  let raw = m[1];
  try { raw = decodeURIComponent(raw); } catch (e) { /* use raw */ }
  const parsed = parseTenancyCode(raw, config);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const week = weeklyInfo(config);
  return { ok: true, code: parsed.code, seed: parsed.seed, weekly: parsed.seed === week.seed ? { id: week.id, monday: week.monday, sunday: week.sunday } : null };
}

async function start() {
  let config;
  try {
    config = await loadConfig();
  } catch (err) {
    if (bootText) {
      bootText.innerHTML = `The doors will not open. ${String(err.message || err).replace(/</g, '&lt;')}<br><br>From the game folder run <code>python -m http.server 8010</code> and open <code>http://localhost:8010/</code>, or open the online copy.`;
    }
    return;
  }

  const app = {
    config, state: null, view: 'glasshouse', selectedBed: 0, instrument: null, arcadeTab: 'stall',
    modal: null, capture: null, ui: null,
  };
  const saved = readSave(config.save.key);
  const restored = saved ? migrate(saved, config) : null;

  app.ui = new UI(app);
  app.silentSave = () => writeSave(config.save.key, app.state);
  app.commit = () => { writeSave(config.save.key, app.state); app.ui.render(); };
  app.clearInvite = () => {
    try { if (location.hash && /tenancy=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* file:// */ }
  };
  app.newGame = (opts = {}) => {
    // Keep the grower's pen name across tenancies; everything else begins anew.
    const penName = app.state && app.state.share ? app.state.share.displayName : '';
    app.state = newGame(config, opts);
    if (penName && !app.state.share.displayName) app.state.share.displayName = penName;
    app.view = 'glasshouse'; app.selectedBed = 0; app.instrument = null; app.arcadeTab = 'stall';
    app.modal = null; app.capture = null; app.shopSel = null; app.shopDrawer = false;
    app.clearInvite();
    writeSave(config.save.key, app.state);
    app.ui.render();
  };
  app.state = restored || newGame(config);
  if (!restored) writeSave(config.save.key, app.state);

  // An invitation link (#tenancy=GLH1-...) starts that exact tenancy. With no
  // save it opens straight away; with one, the player is asked first because
  // accepting replaces the current glasshouse.
  const invite = readInvite(location.hash, config);
  if (invite && !invite.ok) app.modal = { type: 'invite-error', message: invite.error };
  else if (invite && invite.ok && (!restored || restored.share.code !== invite.code)) {
    if (!restored) {
      app.state = newGame(config, { seed: invite.seed, weekly: invite.weekly, challengeFrom: 'an invitation' });
      writeSave(config.save.key, app.state);
      app.clearInvite();
    } else {
      app.modal = { type: 'invite', invite };
    }
  } else if (invite && invite.ok) {
    app.clearInvite();
  }

  // Pasting an invitation link into the address bar of an already-open game
  // only fires hashchange, not a fresh boot; catch that too.
  window.addEventListener('hashchange', () => {
    const inv = readInvite(location.hash, config);
    if (!inv) return;
    if (!inv.ok) { app.capture = null; app.modal = { type: 'invite-error', message: inv.error }; app.commit(); return; }
    if (inv.code === app.state.share.code) return;
    app.capture = null; app.view = 'glasshouse'; app.modal = { type: 'invite', invite: inv }; app.commit();
  });

  window.__glasshouse = app;
  boot.classList.add('hidden');
  setTimeout(() => { if (boot && boot.parentNode) boot.parentNode.removeChild(boot); }, 700);
  app.ui.render();
  if (restored && !app.modal) app.ui._toast(`The glasshouse remembers you. Day ${app.state.day}.`);
}

start();
