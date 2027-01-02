// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What ipc-remote-settings-windows.coverage.test.js and ipc-remote-settings-windows-project-windows.coverage.test.js share.

const srcPaths = require('../../testing/paths');
const { recorder } = require('../../testing/ipc-recorder');

const load = (name) => require(srcPaths.file(name));

// --- settings ---

function settingsRig(over = {}) {
  const rec = recorder();
  const log = [];
  const settings = { global: { theme: 'dark' } };
  let disabled = new Set();
  const deps = {
    allHarnesses: () => [
      { id: 'claude', label: 'Claude', buildLaunchArgs: () => [], readModelCatalog: undefined },
      { id: 'codex', label: 'Codex', buildLaunchArgs: () => [], readModelCatalog: () => [{ id: 'm' }] },
      { id: 'plain', label: 'Plain' },
    ],
    deleteSetting: (key) => log.push(['delete', key]),
    disabledHarnessIds: () => disabled,
    effectiveSettings: (projectPath) => ({ effectiveFor: projectPath }),
    getHarness: (id) => ({ codex: { readModelCatalog: () => [{ id: 'm' }] }, claude: {} })[id] || null,
    getSetting: (key) => settings[key],
    shellProfileChoices: async (settings, again) => [{ id: 'sh', name: 'Shell', extra: 1, again, saved: settings?.theme ?? null }],
    harnessSetChanged: () => log.push('harnessSetChanged'),
    keepOneHarnessOn: (list, before, launchable) => {
      log.push(['keep', list, before && [...before], launchable]);
      return list.length > 1 ? list.slice(1) : list;
    },
    launchableHarnessIds: () => ['claude', 'codex'],
    log: { error: (...args) => log.push(['error', ...args]), warn: (...args) => log.push(['warn', ...args]) },
    opencodeTools: { settingsChanged: () => log.push('settingsChanged') },
    projects: { templatesRoot: () => '/templates' },
    setSetting: (key, value) => {
      settings[key] = value;
      log.push(['set', key, value]);
      if (key === 'global') disabled = new Set((value && value.disabledHarnesses) || []);
    },
    SETTING_DEFAULTS: { theme: 'light' },
    SettingsModel: { effectiveGlobalValues: (global, defaults) => ({ ...defaults, ...global }) },
    settingsPatcher: {
      saveSidebarWidth: (width) => ({ width }),
      patch: async (key, patch) => {
        if (patch === 'throw') throw new Error('patch failed');
        return { patched: [key, patch] };
      },
    },
    terminalEngineStatus: { engine: 'xterm' },
    ...over,
  };
  load('ipc/settings').register(rec.ipcMain, deps);
  return { rec, log, settings };
}

// --- windows ---

function fakeWin(id, { destroyed = false, onTop = false } = {}) {
  return { id, isDestroyed: () => destroyed, isAlwaysOnTop: () => onTop, webContents: { id, isDestroyed: () => destroyed, send: (...args) => fakeWin.sent.push([id, ...args]) } };
}
fakeWin.sent = [];

windowsRig.contents = new Map();

function windowsRig(over = {}) {
  windowsRig.contents.clear();
  const rec = recorder();
  const log = [];
  const projectWindows = new Map();
  const deps = {
    bringForward: (win) => log.push(['forward', win.id]),
    BrowserWindow: { fromWebContents: (contents) => (contents && contents.id === 'known' ? fakeWin('known', { onTop: true }) : null) },
    mainWindow: null,
    openProjectWindow: (projectId, tab) => ['open', projectId, tab],
    openToolWindow: (kind) => log.push(['tool', kind]),
    PROJECT_WINDOW_RUN: new Set(['open-session']),
    PROJECT_WINDOW_TABS: new Set(['files', 'git', 'note']),
    projectWindows,
    rememberOpenWindows: () => log.push('remember'),
    sessionWindows: {
      ...Object.fromEntries(
        ['open', 'focus', 'close', 'run', 'move', 'viewing'].map((name) => [
          name,
          (...args) => {
            log.push([name, ...args]);
            return name;
          },
        ]),
      ),
      isSessionWindow: (contents) => contents.id === 3,
    },
    // Every window the test made, by the id of its contents.
    webContents: { fromId: (id) => windowsRig.contents.get(id) },
    windowPin: { setWindowOnTop: (event, on) => ['pin', on] },
    ...over,
  };
  load('ipc/windows').register(rec.ipcMain, deps);
  return { rec, log, projectWindows, deps };
}

module.exports = { load, settingsRig, fakeWin, windowsRig };
