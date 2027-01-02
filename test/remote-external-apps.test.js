// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard from a paired device (src/main/remote-external-apps.ts), over what the computer really does:
// the same checks, and a token that only the device that made it is told, once.
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createManageApp } = require('../testing/manage-app');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { fakeIpc } = require('../testing/fake-ipc');

const { install } = require(srcPaths.file('src/main/ipc-registry'));
const { createExternalApps } = require(srcPaths.file('src/main/app/external-apps-wiring'));
const { createRemoteApi } = require(srcPaths.file('src/main/remote-api'));
const { readClientNames } = require(srcPaths.file('src/main/external/client-id'));

const SPEC = { name: 'Claude web', level: 'start', readsContent: true, everyProject: false, projectIds: ['app'] };

afterEach(() => readClientNames(() => null));

function setup() {
  const app = createManageApp();
  const ipc = fakeIpc();
  install(ipc.ipcMain);
  const settings = new Map();
  const told = [];
  const logged = [];
  const log = { info: (...words) => logged.push(words), error: (...words) => logged.push(words) };
  createExternalApps({
    ipcMain: ipc.ipcMain,
    database: memoryDatabase(),
    sessionTools: { control: app.control, host: app.host },
    tunnels: () => ({ routes: () => ({ ngrok: 'wss://demo.ngrok.app' }), status: () => ({ cloudflare: { hostname: null }, ngrok: { domain: null } }) }),
    remoteAccess: () => ({ enabled: true }),
    getSetting: (key) => settings.get(key),
    setSetting: (key, value) => settings.set(key, value),
    emit: (...args) => told.push(args),
    log,
    appVersion: '1.2.3',
  });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: 'phone' } });
    return error ?? result;
  };
  return { api, call, told, logged, settings };
}

test('a device turns them on and off, and sees what there is', async () => {
  const { api, call, told, settings } = setup();
  const first = await call('get-external-apps');
  assert.deepEqual([first.isOn, first.hasRemoteAccess, first.clients, first.projects[0]], [false, true, [], { id: 'app', name: 'App' }]);
  assert.deepEqual(first.addresses, [{ tunnel: 'ngrok', url: 'https://demo.ngrok.app/mcp', isUp: true }]);
  assert.equal((await call('set-external-apps-on', true)).isOn, true);
  assert.deepEqual(settings.get('externalApps'), { isOn: true });
  assert.deepEqual(told, [['external-apps-changed']]);
  assert.ok(api.forwardsEvent('external-apps-changed'));
  assert.match(await call('set-external-apps-on', 'yes'), /Wrong parameter 1/);
});

test('a token is in the answer to the device that made it, and nowhere else', async () => {
  const { call, told, logged } = setup();
  const made = await call('add-external-app', SPEC);
  assert.deepEqual(Object.keys(made).sort(), ['name', 'token']);
  assert.match(made.token, /^axb_/);
  const [{ id }] = (await call('get-external-apps')).clients;
  const renewed = await call('renew-external-app', id);
  assert.notEqual(renewed.token, made.token);
  assert.equal(renewed.name, 'Claude web');
  const elsewhere = JSON.stringify([await call('get-external-apps'), told, logged]);
  for (const { token } of [made, renewed]) assert.ok(!elsewhere.includes(token));
  for (const event of told) assert.deepEqual(event, ['external-apps-changed'], 'it says nothing but that something changed');
});

test('what an app may do is changed, and the computer refuses what it refuses to its own window', async () => {
  const { call } = setup();
  await call('add-external-app', SPEC);
  const [{ id }] = (await call('get-external-apps')).clients;
  assert.deepEqual(await call('update-external-app', id, { ...SPEC, level: 'read', readsContent: false }), { ok: true });
  const [client] = (await call('get-external-apps')).clients;
  assert.deepEqual([client.level, client.readsContent, client.projectIds, client.lastUsedAt], ['read', false, ['app'], null]);
  assert.deepEqual(await call('add-external-app', SPEC), { error: 'Another app has this name.' });
  assert.deepEqual(await call('renew-external-app', 'gone'), { error: 'This app is not in the list any more.' });
  assert.deepEqual(await call('update-external-app', id, { ...SPEC, projectIds: ['gone'] }), { error: 'Choose at least one project.' });
  assert.deepEqual(await call('remove-external-app', id), { ok: true });
  assert.deepEqual((await call('get-external-apps')).clients, []);
});

test('only an app as Settings makes it gets there', async () => {
  const { call } = setup();
  for (const spec of [null, { name: 'x' }, { ...SPEC, token: 'mine' }, { ...SPEC, projectIds: 'app' }, { ...SPEC, name: 'x'.repeat(501) }]) assert.match(await call('add-external-app', spec), /Wrong parameter 1/, JSON.stringify(spec));
});
