// Boot: load the plans, remember the last tenancy, open the doors.

import { loadConfig } from './config.js';
import { newGame } from './rules.js';
import { readSave, writeSave, migrate } from './state.js';
import { UI } from './ui.js';

const boot = document.getElementById('boot');
const bootText = document.getElementById('boot-text');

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
  app.newGame = () => {
    app.state = newGame(config);
    app.view = 'glasshouse'; app.selectedBed = 0; app.instrument = null; app.arcadeTab = 'stall';
    app.modal = null; app.capture = null;
    writeSave(config.save.key, app.state);
    app.ui.render();
  };
  app.state = restored || newGame(config);
  if (!restored) writeSave(config.save.key, app.state);

  window.__glasshouse = app;
  boot.classList.add('hidden');
  setTimeout(() => { if (boot && boot.parentNode) boot.parentNode.removeChild(boot); }, 700);
  app.ui.render();
  if (restored) app.ui._toast(`The glasshouse remembers you. Day ${app.state.day}.`);
}

start();
