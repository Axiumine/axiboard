// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote access, settings and windows channels (ipc/remote.ts,
// ipc/settings.ts, ipc/windows.ts): what a window or a phone sends, and what
// each handler asks of main.ts's state and answers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder } = require('../testing/ipc-recorder');
const { load, settingsRig } = require('./helpers/ipc-remote-settings-windows-coverage-world');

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
    moveRemoteAccess: async (port) => {
      log.push(['move', port]);
      return moved;
    },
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
      startPairing: (options) => {
        log.push(['pairing', options]);
        return { code: 'C0DE', expiresAt: 99 };
      },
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
      removeCloudflare: async () => {
        throw new Error('cannot remove');
      },
      removeNgrok: () => {
        throw new Error('ngrok busy');
      },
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
  assert.deepEqual(log, ['cancelPairing', ['revoke', 'd1'], ['disconnect', 'd1'], ['emit', 'remote-device-removed', 'd1'], ['emit', 'remote-access-status', { status: true }], ['revoke', ''], ['emit', 'remote-access-status', { status: true }]]);
});

test('get-setting, patch-setting and set-global-settings read and patch through the settings patcher', async () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('get-setting', 'global'), { theme: 'dark' });
  assert.deepEqual(await rec.invoke('patch-setting', 'k', { a: 1 }), { patched: ['k', { a: 1 }] });
  assert.deepEqual(await rec.invoke('patch-setting', 'k', 'throw'), { ok: false, error: 'patch failed' });
  assert.deepEqual(await rec.invoke('set-global-settings', { b: 2 }), { patched: ['global', { b: 2 }] });
  assert.deepEqual(rec.invoke('save-sidebar-width', 420), { width: 420 });
  assert.deepEqual(await rec.invoke('set-global-settings', 'throw'), { ok: false, error: 'patch failed' });
  assert.deepEqual(
    log.map((entry) => entry[0]),
    ['error', 'error'],
  );
  assert.equal(log[0][1], '[settings]');
});

test('get-global-settings gives the values in force and the options a phone needs', async () => {
  const { rec } = settingsRig();
  assert.deepEqual(await rec.invoke('get-global-settings'), {
    values: { theme: 'dark' },
    options: {
      harnesses: [
        { id: 'claude', label: 'Claude', enabled: true },
        { id: 'codex', label: 'Codex', enabled: true },
      ],
      shellProfiles: [{ id: 'sh', name: 'Shell' }],
      terminalEngine: { engine: 'xterm' },
      templatesDir: '/templates',
      allFromDevices: true,
    },
  });
  const bare = settingsRig({ getSetting: () => null, projects: { templatesRoot: () => '' } });
  const answer = await bare.rec.invoke('get-global-settings');
  assert.deepEqual(answer.values, { theme: 'light' });
  assert.equal(answer.options.templatesDir, null);
});

test('Axiboard Server shows no setting of a microphone or of a screen, which it does not have', async () => {
  const kept = { theme: 'dark', voiceLanguage: 'it', voiceMayWrite: true };
  const gone = { voiceDictationButton: true, voiceWriteWhileSpeaking: true, voiceShortcut: 'F6', voiceMicrophone: 'USB', voiceAlwaysListening: true, voiceMayUseScreen: true, agentsSeeScreen: true, axiboardUsesScreen: true };
  const getSetting = () => ({ ...kept, ...gone });
  const server = settingsRig({ getSetting, isServer: true });
  assert.deepEqual((await server.rec.invoke('get-global-settings')).values, kept);
  const desktop = settingsRig({ getSetting });
  assert.deepEqual((await desktop.rec.invoke('get-global-settings')).values, { ...kept, ...gone });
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
  assert.deepEqual(
    log.filter((entry) => Array.isArray(entry) && entry[0] === 'keep'),
    [],
  );
});

test('delete-setting deletes and tells OpenCode', () => {
  const { rec, log } = settingsRig();
  assert.deepEqual(rec.invoke('delete-setting', 'k'), { ok: true });
  assert.deepEqual(log, [['delete', 'k'], 'settingsChanged']);
});
