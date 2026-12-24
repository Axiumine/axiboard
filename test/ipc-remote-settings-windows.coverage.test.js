// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote access, settings and windows channels (ipc/remote.ts,
// ipc/settings.ts, ipc/windows.ts): what a window or a phone sends, and what
// each handler asks of main.ts's state and answers.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder } = require('../testing/ipc-recorder');

const load = (name) => require(srcPaths.file(name));

// --- remote ---

function remoteRig({ running = true, moved = { running: true, error: null } } = {}) {
  const rec = recorder();
  const log = [];
  const stored = [];
  const state = { running, revoked: true };
  const qrCalls = [];
  const deps = {
    remoteAccessStatus: () => ({ status: true }),
    setRemoteAccessEnabled: async (enabled) => ({ enabled }),
    remoteAccessSettings: () => ({ enabled: true, port: 47000 }),
    setSetting: (key, value) => stored.push([key, value]),
    moveRemoteAccess: async (port) => { log.push(['move', port]); return moved; },
    remoteServer: {
      status: () => ({ running: state.running, port: 47000 }),
      disconnectDevice: (id) => log.push(['disconnect', id]),
    },
    remoteTunnels: {
      routes: () => ['route'],
      setupCloudflare: async (params) => {
        if (params.fail) throw new Error('cloudflare said no');
        return { cloudflare: params };
      },
      setupNgrok: (params) => {
        if (params.fail) throw new Error('ngrok said no');
        return { ngrok: params };
      },
      removeCloudflare: async (params) => ({ removedCloudflare: params }),
      removeNgrok: () => ({ removedNgrok: true }),
    },
    remoteAuth: {
      startPairing: (options) => { log.push(['pairing', options]); return { code: 'C0DE', expiresAt: 99 }; },
      identity: () => ({ publicKey: 'PUB' }),
      accessKey: () => 'KEY',
      cancelPairing: () => log.push('cancelPairing'),
      listDevices: () => [{ id: 'd1' }],
      revokeDevice: (id) => {
        log.push(['revoke', id]);
        return state.revoked;
      },
    },
    reachableAddresses: (interfaces, hostname) => [`${hostname}:${interfaces.lo}`],
    os: { networkInterfaces: () => ({ lo: 'iface' }), hostname: () => 'host' },
    pairingLink: (details) => `link:${JSON.stringify(details)}`,
    desktopName: 'Desk',
    qrcode: (typeNumber, level) => ({
      addData: (data) => qrCalls.push(['addData', typeNumber, level, data]),
      make: () => qrCalls.push('make'),
      createSvgTag: (options) => `<svg ${options.cellSize}/${options.margin}>`,
    }),
    emit: (...args) => log.push(['emit', ...args]),
  };
  load('ipc/remote').register(rec.ipcMain, () => deps);
  return { rec, log, stored, state, qrCalls };
}

test('remote-access-status and set-enabled go to main.ts, the flag as a boolean', async () => {
  const { rec } = remoteRig();
  assert.deepEqual(rec.invoke('remote-access-status'), { status: true });
  assert.deepEqual(await rec.invoke('remote-access-set-enabled', 1), { enabled: true });
  assert.deepEqual(await rec.invoke('remote-access-set-enabled', ''), { enabled: false });
});

test('remote-access-set-port refuses a port that is not an integer between 1024 and 65535', async () => {
  const { rec, stored, log } = remoteRig();
  for (const port of [1023, 65536, 80.5, '2000', NaN, undefined]) {
    assert.deepEqual(await rec.invoke('remote-access-set-port', port), { error: 'Choose a port between 1024 and 65535' }, String(port));
  }
  assert.deepEqual([stored, log], [[], []]);
});

test('remote-access-set-port stores the port, and moves the server and the tunnels only when it runs', async () => {
  const stopped = remoteRig({ running: false });
  assert.deepEqual(await stopped.rec.invoke('remote-access-set-port', 1024), { status: true });
  assert.deepEqual(stopped.stored, [['remoteAccess', { enabled: true, port: 1024 }]]);
  assert.deepEqual(stopped.log, []);
  const live = remoteRig();
  assert.deepEqual(await live.rec.invoke('remote-access-set-port', 65535), { status: true });
  assert.deepEqual(live.stored, [['remoteAccess', { enabled: true, port: 65535 }]]);
  assert.deepEqual(live.log, [['move', 65535]]);
});

test('remote-access-set-port answers the window that asked with the reason when the server does not listen on the new port', async () => {
  const busy = remoteRig({ moved: { running: false, error: 'Port 2000 is already in use' } });
  assert.deepEqual(await busy.rec.invoke('remote-access-set-port', 2000), { error: 'Port 2000 is already in use' });
  assert.deepEqual(busy.stored, [['remoteAccess', { enabled: true, port: 2000 }]], 'the port stays chosen: it is tried again');
});

test('remote-access-start-pairing needs the server on, and answers a QR code with the pairing link', () => {
  assert.deepEqual(remoteRig({ running: false }).rec.invoke('remote-access-start-pairing', true), { error: 'Turn remote access on first' });
  const { rec, log, qrCalls } = remoteRig();
  const answer = rec.invoke('remote-access-start-pairing', true);
  const details = { name: 'Desk', addresses: ['host:iface'], port: 47000, publicKey: 'PUB', code: 'C0DE', expiresAt: 99, accessKey: 'KEY', routes: ['route'] };
  assert.deepEqual(answer, { qrSvg: '<svg 4/4>', link: `link:${JSON.stringify(details)}`, expiresAt: 99, addresses: ['host:iface'], port: 47000, routes: ['route'] });
  assert.deepEqual(log, [['pairing', { asLink: true }]]);
  assert.deepEqual(qrCalls, [['addData', 0, 'M', answer.link], 'make']);
  // Only the literal true asks for a link-style code.
  rec.invoke('remote-access-start-pairing', 'yes');
  assert.deepEqual(log.at(-1), ['pairing', { asLink: false }]);
});

test('remote-tunnel-setup and remote-tunnel-remove pick the provider, and answer a failure as an error', async () => {
  const { rec } = remoteRig();
  assert.deepEqual(await rec.invoke('remote-tunnel-setup', 'cloudflare', { token: 't' }), { status: { cloudflare: { token: 't' } } });
  assert.deepEqual(await rec.invoke('remote-tunnel-setup', 'ngrok'), { status: { ngrok: {} } });
  assert.deepEqual(await rec.invoke('remote-tunnel-setup', 'other', {}), { error: 'Unknown tunnel' });
  assert.deepEqual(await rec.invoke('remote-tunnel-setup', 'cloudflare', { fail: true }), { error: 'cloudflare said no' });
  assert.deepEqual(await rec.invoke('remote-tunnel-setup', 'ngrok', { fail: true }), { error: 'ngrok said no' });
  assert.deepEqual(await rec.invoke('remote-tunnel-remove', 'cloudflare', { name: 'n' }), { status: { removedCloudflare: { name: 'n' } } });
  assert.deepEqual(await rec.invoke('remote-tunnel-remove', 'ngrok'), { status: { removedNgrok: true } });
  assert.deepEqual(await rec.invoke('remote-tunnel-remove', 'other'), { error: 'Unknown tunnel' });
});

test('a tunnel that cannot be removed answers its error', async () => {
  const failing = recorder();
  load('ipc/remote').register(failing.ipcMain, () => ({
    remoteTunnels: {
      removeCloudflare: async () => { throw new Error('cannot remove'); },
      removeNgrok: () => { throw new Error('ngrok busy'); },
    },
  }));
  assert.deepEqual(await failing.invoke('remote-tunnel-remove', 'cloudflare', {}), { error: 'cannot remove' });
  assert.deepEqual(await failing.invoke('remote-tunnel-remove', 'ngrok', {}), { error: 'ngrok busy' });
});

test('pairing is cancelled, devices are listed, and a revoked one is disconnected', () => {
  const { rec, log, state } = remoteRig();
  assert.equal(rec.invoke('remote-access-cancel-pairing'), true);
  assert.deepEqual(rec.invoke('remote-access-list-devices'), [{ id: 'd1' }]);
  assert.deepEqual(rec.invoke('remote-access-revoke-device', 'd1'), [{ id: 'd1' }]);
  state.revoked = false;
  assert.deepEqual(rec.invoke('remote-access-revoke-device', undefined), [{ id: 'd1' }]);
  assert.deepEqual(log, [
    'cancelPairing',
    ['revoke', 'd1'], ['disconnect', 'd1'], ['emit', 'remote-device-removed', 'd1'], ['emit', 'remote-access-status', { status: true }],
    ['revoke', ''], ['emit', 'remote-access-status', { status: true }],
  ]);
});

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
    keepOneHarnessOn: (list, before, launchable) => { log.push(['keep', list, before && [...before], launchable]); return list.length > 1 ? list.slice(1) : list; },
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

test('get-setting, patch-setting and set-global-settings read and patch through the settings patcher', async () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('get-setting', 'global'), { theme: 'dark' });
  assert.deepEqual(await rec.invoke('patch-setting', 'k', { a: 1 }), { patched: ['k', { a: 1 }] });
  assert.deepEqual(await rec.invoke('patch-setting', 'k', 'throw'), { ok: false, error: 'patch failed' });
  assert.deepEqual(await rec.invoke('set-global-settings', { b: 2 }), { patched: ['global', { b: 2 }] });
  assert.deepEqual(await rec.invoke('set-global-settings', 'throw'), { ok: false, error: 'patch failed' });
  assert.deepEqual(log.map((entry) => entry[0]), ['error', 'error']);
  assert.equal(log[0][1], '[settings]');
});

test('get-global-settings gives the values in force and the options a phone needs', async () => {
  const { rec } = settingsRig();
  assert.deepEqual(await rec.invoke('get-global-settings'), {
    values: { theme: 'dark' },
    options: {
      harnesses: [{ id: 'claude', label: 'Claude', enabled: true }, { id: 'codex', label: 'Codex', enabled: true }],
      shellProfiles: [{ id: 'sh', name: 'Shell' }],
      terminalEngine: { engine: 'xterm' },
      templatesDir: '/templates',
    },
  });
  const bare = settingsRig({ getSetting: () => null, projects: { templatesRoot: () => '' } });
  const answer = await bare.rec.invoke('get-global-settings');
  assert.deepEqual(answer.values, { theme: 'light' });
  assert.equal(answer.options.templatesDir, null);
});

test('set-setting stores the value, tells OpenCode, and signals a changed set of CLIs', () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('set-setting', 'other', { x: 1 }), { ok: true });
  assert.deepEqual(log, [['set', 'other', { x: 1 }], 'settingsChanged']);
  log.length = 0;
  // The global settings with the same set of CLIs switched off: no signal.
  assert.deepEqual(rec.invoke('set-setting', 'global', { theme: 'light' }), { ok: true });
  assert.deepEqual(log, [['set', 'global', { theme: 'light' }], 'settingsChanged']);
  log.length = 0;
  assert.deepEqual(rec.invoke('set-setting', 'global', { disabledHarnesses: ['codex'] }), { ok: true });
  assert.deepEqual(log, [['keep', ['codex'], [], ['claude', 'codex']], ['set', 'global', { disabledHarnesses: ['codex'] }], 'settingsChanged', 'harnessSetChanged']);
});

test('set-setting keeps one CLI on when a writer switches every one off', () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('set-setting', 'global', { disabledHarnesses: ['claude', 'codex'] }), { ok: true });
  assert.deepEqual(log[1], ['warn', '[harness-toggle] refusing to disable every CLI; keeping claude on']);
  assert.deepEqual(log[2], ['set', 'global', { disabledHarnesses: ['codex'] }]);
  assert.equal(log.at(-1), 'harnessSetChanged');
  // A value that is not global, or has no list, is not checked.
  log.length = 0;
  rec.invoke('set-setting', 'other', { disabledHarnesses: ['a', 'b'] });
  rec.invoke('set-setting', 'global', null);
  assert.deepEqual(log.filter((entry) => Array.isArray(entry) && entry[0] === 'keep'), []);
});

test('delete-setting deletes and tells OpenCode', () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('delete-setting', 'k'), { ok: true });
  assert.deepEqual(log, [['delete', 'k'], 'settingsChanged']);
});

test('get-harnesses lists the CLIs that can launch, with their switch', () => {
  const { rec } = settingsRig({ disabledHarnessIds: () => new Set(['codex']) });
  assert.deepEqual(rec.invoke('get-harnesses'), [{ id: 'claude', label: 'Claude', enabled: true }, { id: 'codex', label: 'Codex', enabled: false }]);
});

test('get-codex-models reads the catalog of Codex, or an empty list without one', () => {
  assert.deepEqual(settingsRig().rec.invoke('get-codex-models'), [{ id: 'm' }]);
  assert.deepEqual(settingsRig({ getHarness: () => ({}) }).rec.invoke('get-codex-models'), []);
  assert.deepEqual(settingsRig({ getHarness: () => null }).rec.invoke('get-codex-models'), []);
  assert.deepEqual(settingsRig({ getHarness: () => ({ readModelCatalog: () => null }) }).rec.invoke('get-codex-models'), []);
});

test('get-shell-profiles makes the profiles again, in the background, and answers them', async () => {
  const { rec } = settingsRig();
  assert.deepEqual(await rec.invoke('get-shell-profiles'), [{ id: 'sh', name: 'Shell', extra: 1, again: true, saved: 'dark' }]);
});

test('get-effective-settings asks for the settings of a project', () => {
  assert.deepEqual(settingsRig().rec.invoke('get-effective-settings', '/p'), { effectiveFor: '/p' });
});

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
      ...Object.fromEntries(['open', 'focus', 'close', 'run', 'move', 'viewing'].map((name) => [name, (...args) => { log.push([name, ...args]); return name; }])),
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

test('zoom-page zooms the page that asks, half a level at a time, back to the start with 0, and nothing for anything else', () => {
  const { rec } = windowsRig();
  let level = 0;
  const page = { getZoomLevel: () => level, setZoomLevel: (next) => { level = next; } };
  for (const step of [1, 1, -1, 'big', 2]) rec.sendWith('zoom-page', { sender: page }, step);
  assert.equal(level, 0.5);
  rec.sendWith('zoom-page', { sender: page }, 0);
  assert.equal(level, 0);
  rec.sendWith('zoom-page', null, 1);
  assert.equal(level, 0);
});

test('open-tool-window and open-project-window hand the request to main.ts', () => {
  const { rec, log } = windowsRig();
  assert.equal(rec.invoke('open-tool-window', 5), true);
  assert.deepEqual(log, [['tool', '5']]);
  assert.deepEqual(rec.invoke('open-project-window', 'p1', 'git'), ['open', 'p1', 'git']);
});

test('focus-project-window brings a live window of that tab forward, and says false otherwise', () => {
  const { rec, log, projectWindows } = windowsRig();
  const live = fakeWin('live');
  projectWindows.set('p1\nfiles', live);
  projectWindows.set('p1\ngit', fakeWin('dead', { destroyed: true }));
  assert.equal(rec.invoke('focus-project-window', 'p1', 'files'), true);
  assert.deepEqual(log, [['forward', 'live']]);
  assert.equal(rec.invoke('focus-project-window', 'p1', 'git'), false);
  assert.equal(rec.invoke('focus-project-window', 'p2', 'files'), false);
  assert.equal(rec.invoke('focus-project-window', 7, 'files'), false);
  assert.equal(rec.invoke('focus-project-window', 'p1', 'unknown'), false);
  assert.equal(log.length, 1);
});

test('switch-project-window-tab moves the window of the asking contents to another tab', () => {
  const { rec, log, projectWindows } = windowsRig();
  const mine = fakeWin('mine');
  projectWindows.set('p1\nfiles', mine);
  const event = { sender: mine.webContents };
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'git'), { switched: true });
  assert.deepEqual([...projectWindows.keys()], ['p1\ngit']);
  assert.equal(projectWindows.get('p1\ngit'), mine);
  assert.deepEqual(log, ['remember']);
  // Already on that tab: nothing moves.
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'git'), { switched: true });
  assert.deepEqual(log, ['remember']);
});

test('switch-project-window-tab refuses the Note, an unknown tab, a stranger and a Note window', () => {
  const { rec, projectWindows, log } = windowsRig();
  const mine = fakeWin('mine');
  projectWindows.set('p1\nfiles', mine);
  const event = { sender: mine.webContents };
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'note'), { switched: false });
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'unknown'), { switched: false });
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: { id: 'stranger' } }, 'git'), { switched: false });
  const inNote = fakeWin('inNote');
  projectWindows.set('p2\nnote', inNote);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: inNote.webContents }, 'git'), { switched: false });
  assert.deepEqual([log, [...projectWindows.keys()]], [[], ['p1\nfiles', 'p2\nnote']]);
});

test('switch-project-window-tab brings the window the tab already has forward, and stays where it is', () => {
  const { rec, projectWindows, log } = windowsRig();
  const mine = fakeWin('mine');
  const other = fakeWin('other');
  projectWindows.set('p1\nfiles', mine);
  projectWindows.set('p1\ngit', other);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: mine.webContents }, 'git'), { switched: false });
  assert.deepEqual(log, [['forward', 'other']]);
  assert.equal(projectWindows.get('p1\nfiles'), mine);
  // A destroyed window of the target tab does not count: this one takes its key.
  projectWindows.set('p1\ngit', fakeWin('gone', { destroyed: true }));
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: mine.webContents }, 'git'), { switched: true });
  assert.equal(projectWindows.get('p1\ngit'), mine);
});

test('switch-project-window-tab ignores a destroyed window of the sender', () => {
  const { rec, projectWindows } = windowsRig();
  const dead = fakeWin('dead', { destroyed: true });
  projectWindows.set('p1\nfiles', dead);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: dead.webContents }, 'git'), { switched: false });
});

test('project-window-run lets a project window have the main window run something', () => {
  const main = fakeWin('main');
  const { rec, projectWindows, log } = windowsRig({ mainWindow: main });
  const child = fakeWin('child');
  projectWindows.set('p1\nfiles', child);
  const event = { sender: child.webContents };
  assert.equal(rec.invokeWith('project-window-run', event, 'open-session', ['s1']), true);
  assert.deepEqual(log, [['forward', 'main']]);
  // The main window is told which window asked, to answer it when the start fails.
  assert.deepEqual(fakeWin.sent.splice(0), [['main', 'project-window-run', 'open-session', ['s1'], 'child']]);
  assert.equal(rec.invokeWith('project-window-run', { sender: { id: 'stranger' } }, 'open-session', []), false);
  assert.equal(rec.invokeWith('project-window-run', event, 'unlisted', []), false);
  assert.equal(rec.invokeWith('project-window-run', event, 'open-session', 'not-a-list'), false);
  assert.equal(log.length, 1);
});

test('project-window-run leaves the user where they are when a session is restarted without being shown', () => {
  const { rec, projectWindows, log } = windowsRig({ mainWindow: fakeWin('main'), PROJECT_WINDOW_RUN: new Set(['restartSession']) });
  const child = fakeWin('child');
  projectWindows.set('p1\nfiles', child);
  const restart = (options) => rec.invokeWith('project-window-run', { sender: child.webContents }, 'restartSession', ['s1', options]);
  assert.equal(restart({ isShown: false }), true);
  assert.deepEqual(log, []);
  assert.equal(restart({ isShown: true }), true);
  assert.deepEqual(log, [['forward', 'main']]);
  assert.equal(fakeWin.sent.splice(0).length, 2);
});

test('relayed-start-failed tells the project window or the session window that asked, and only when the main window says it', () => {
  const [MAIN, PROJECT, SESSION, STRANGER, GONE, MISSING] = [1, 2, 3, 4, 5, 6];
  const main = fakeWin(MAIN);
  const { rec, projectWindows } = windowsRig({ mainWindow: main });
  const project = fakeWin(PROJECT);
  projectWindows.set('p1\nfiles', project);
  for (const win of [main, project, fakeWin(SESSION), fakeWin(STRANGER), fakeWin(GONE, { destroyed: true })]) windowsRig.contents.set(win.id, win.webContents);
  const fromMain = { sender: main.webContents };
  fakeWin.sent.length = 0;
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, PROJECT, 't1', 'no shell'), true);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, SESSION, null, 'claude not found'), true);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, PROJECT, '', 42), true);
  assert.deepEqual(fakeWin.sent.splice(0), [
    [PROJECT, 'relayed-start-failed', 't1', 'no shell'],
    [SESSION, 'relayed-start-failed', null, 'claude not found'],
    [PROJECT, 'relayed-start-failed', null, ''],
  ]);
  // Not the main window asking, a window that is neither of the two kinds, or one that is gone, unknown or not an id.
  assert.equal(rec.invokeWith('relayed-start-failed', { sender: project.webContents }, PROJECT, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, STRANGER, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, GONE, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, MISSING, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, String(PROJECT), 't1', 'x'), false);
  assert.deepEqual(fakeWin.sent, []);
});

test('relayed-start-failed is for the live main window alone', () => {
  for (const mainWindow of [null, fakeWin(1, { destroyed: true })]) {
    const { rec } = windowsRig({ mainWindow });
    assert.equal(rec.invokeWith('relayed-start-failed', { sender: { id: 1 } }, 2, 't1', 'x'), false);
  }
});

test('project-window-run does nothing without a live main window', () => {
  for (const mainWindow of [null, fakeWin('main', { destroyed: true })]) {
    const { rec, projectWindows, log } = windowsRig({ mainWindow });
    const child = fakeWin('child');
    projectWindows.set('p1\nfiles', child);
    assert.equal(rec.invokeWith('project-window-run', { sender: child.webContents }, 'open-session', []), false);
    assert.deepEqual(log, []);
  }
  const { rec, projectWindows } = windowsRig({ mainWindow: fakeWin('main') });
  projectWindows.set('p1\nfiles', fakeWin('child', { destroyed: true }));
  assert.equal(rec.invokeWith('project-window-run', { sender: { id: 'child' } }, 'open-session', []), false);
});

test('get-window-on-top reads the window of the asking contents', () => {
  const { rec } = windowsRig();
  assert.equal(rec.invokeWith('get-window-on-top', { sender: { id: 'known' } }), true);
  assert.equal(rec.invokeWith('get-window-on-top', { sender: { id: 'unknown' } }), false);
});

test('the pin and the session window channels are the ones of the pin and of session-windows', () => {
  const { rec, log } = windowsRig();
  assert.deepEqual(rec.invoke('set-window-on-top', true), ['pin', true]);
  assert.equal(rec.invoke('open-session-window', 's1'), 'open');
  assert.equal(rec.invoke('focus-session-window', 's1'), 'focus');
  assert.equal(rec.invoke('close-session-window', 's1'), 'close');
  assert.equal(rec.invokeWith('session-window-run', { sender: 'W' }, 'run-it', [1]), 'run');
  assert.equal(rec.invokeWith('session-window-run', null, 'run-it', [1]), 'run');
  assert.equal(rec.invokeWith('move-session-to-window', { sender: 'W' }, 's1', 3, 'relay'), 'move');
  assert.equal(rec.invokeWith('move-session-to-window', undefined, 's1', 3), 'move');
  rec.sendWith('session-window-viewing', { sender: 'W' }, 's1');
  rec.sendWith('session-window-viewing', null, 's1');
  assert.deepEqual(log, [
    ['open', 's1'], ['focus', 's1'], ['close', 's1'],
    ['run', 'W', 'run-it', [1]], ['run', undefined, 'run-it', [1]],
    ['move', 'W', 's1', 3, 'relay'], ['move', undefined, 's1', 3, undefined],
    ['viewing', 'W', 's1'], ['viewing', undefined, 's1'],
  ]);
});
