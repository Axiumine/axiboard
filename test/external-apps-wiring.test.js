// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard put together (app/external-apps-wiring.ts), as
// Settings uses them (ipc/external-apps.ts).
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const srcPaths = require('../testing/paths');
const { createManageApp } = require('../testing/manage-app');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { fakeIpc } = require('../testing/fake-ipc');

const { createExternalApps } = require(srcPaths.file('src/main/app/external-apps-wiring'));
const { clientName, readClientNames } = require(srcPaths.file('src/main/external/client-id'));
const { CLIENT_LEVELS, isClientLevel } = require(srcPaths.file('src/common/external-apps'));

const SPEC = { name: ' Claude  web ', level: 'start', readsContent: true, everyProject: false, projectIds: ['app', 'gone'] };

afterEach(() => readClientNames(() => null));

function make({ routes = {}, hostname = null, domain = null, enabled = true } = {}) {
  const app = createManageApp();
  const ipc = fakeIpc();
  const world = { app, settings: new Map(), told: [], tunnels: { routes, hostname, domain } };
  const { serve } = createExternalApps({
    ipcMain: ipc.ipcMain,
    database: memoryDatabase(),
    sessionTools: { control: app.control, host: app.host },
    tunnels: () => ({ routes: () => world.tunnels.routes, status: () => ({ cloudflare: { hostname: world.tunnels.hostname }, ngrok: { domain: world.tunnels.domain } }) }),
    remoteAccess: () => ({ enabled }),
    getSetting: (key) => world.settings.get(key),
    setSetting: (key, value) => world.settings.set(key, value),
    emit: (...args) => world.told.push(args),
    log: { info() {}, error() {} },
    appVersion: '1.2.3',
  });
  return Object.assign(world, { serve, ask: (channel, ...args) => ipc.invoke(`external-apps-${channel}`, ...args) });
}

test('it is off at first, and says what there is to choose from', async () => {
  const world = make({ enabled: false });
  assert.deepEqual(await world.ask('state'), {
    isOn: false,
    hasRemoteAccess: false,
    addresses: [],
    clients: [],
    projects: [
      { id: 'app', name: 'App' },
      { id: 'shop', name: 'Shop' },
      { id: 'old', name: 'Old' },
    ],
  });
  assert.equal((await world.ask('set-on', true)).isOn, true);
  assert.deepEqual(world.settings.get('externalApps'), { isOn: true });
  assert.deepEqual(world.told, [['external-apps-changed']]);
  assert.equal((await world.ask('set-on', 'yes')).isOn, false);
});

test("the addresses are the tunnels', also of one that does not run now", async () => {
  const world = make({ routes: { ngrok: 'wss://demo.ngrok.app' }, hostname: 'axiboard.example.com' });
  assert.deepEqual((await world.ask('state')).addresses, [
    { tunnel: 'cloudflare', url: 'https://axiboard.example.com/mcp', isUp: false },
    { tunnel: 'ngrok', url: 'https://demo.ngrok.app/mcp', isUp: true },
  ]);
});

test('an app is added with its token, and its name is known to the rest of the app', async () => {
  const world = make();
  const { client, token } = await world.ask('add', SPEC);
  assert.match(token, /^axb_/);
  assert.deepEqual([client.name, client.projectIds], ['Claude web', ['app']], 'a project there is not is left out');
  assert.deepEqual((await world.ask('state')).clients, [client]);
  assert.equal(clientName(`client:${client.id}`), 'Claude web');
  assert.equal(clientName('client:nobody'), 'An app outside Axiboard');
});

test('what cannot be saved says why', async () => {
  const world = make();
  const { client } = await world.ask('add', SPEC);
  const refusal = async (patch) => (await world.ask('add', { ...SPEC, name: 'Other', ...patch })).error;
  assert.equal(await refusal({ name: '  ' }), 'Give the app a name.');
  assert.equal(await refusal({ name: 7 }), 'Give the app a name.');
  assert.equal(await refusal({ name: 'x'.repeat(61) }), 'The name can have 60 characters at most.');
  assert.equal(await refusal({ name: 'claude WEB' }), 'Another app has this name.');
  assert.equal(await refusal({ level: 'all' }), 'Choose what the app may do.');
  assert.equal(await refusal({ projectIds: ['gone'] }), 'Choose at least one project.');
  assert.equal(await refusal({ projectIds: 'app' }), 'Choose at least one project.');
  assert.equal((await world.ask('add', undefined)).error, 'Give the app a name.');
  assert.equal((await world.ask('update', client.id, { ...SPEC, level: '' })).error, 'Choose what the app may do.');
});

test('an app is changed, keeping its own name, and one there is not is not', async () => {
  const world = make();
  const { client } = await world.ask('add', SPEC);
  assert.deepEqual(await world.ask('update', client.id, { ...SPEC, everyProject: true }), { ok: true });
  const [now] = (await world.ask('state')).clients;
  assert.deepEqual([now.everyProject, now.projectIds, now.readsContent], [true, [], true]);
  assert.match((await world.ask('update', 'nobody', { ...SPEC, name: 'Other' })).error, /not in the list/);
});

test('a new token, a removal and turning it off close what the app asked', async () => {
  const world = make();
  const { client } = await world.ask('add', SPEC);
  const confirmations = world.app.host.app.confirmations();
  const ask = () => confirmations.request({ sessionId: `client:${client.id}`, from: 'x', tool: 'x', title: 'x', details: [] }).answer;
  const first = ask();
  const renewed = await world.ask('renew', client.id);
  assert.match(renewed.token, /^axb_/);
  assert.deepEqual([renewed.client.id, await first], [client.id, 'closed']);
  const second = ask();
  await world.ask('set-on', true);
  await world.ask('set-on', false);
  assert.equal(await second, 'closed');
  const third = ask();
  assert.deepEqual(await world.ask('remove', client.id), { ok: true });
  assert.equal(await third, 'closed');
  assert.deepEqual(await world.ask('remove', client.id), { ok: false });
  assert.match((await world.ask('renew', client.id)).error, /not in the list/);
});

test('a request is served only while it is on, under the name of a running tunnel', async () => {
  const world = make({ routes: { cloudflare: 'wss://axiboard.example.com' } });
  /** The status a request without a token gets, or null when it is not served. */
  const knock = (host) => {
    const req = Object.assign(new PassThrough(), { url: '/mcp', method: 'POST', headers: { host }, headersDistinct: { host: [host] }, rawHeaders: ['Host', host], socket: { remoteAddress: '127.0.0.1' } });
    let told = null;
    const isServed = world.serve(req, {
      once() {},
      setHeader() {},
      writeHead(status) {
        told = status;
      },
      flushHeaders() {},
      end() {},
    });
    req.end();
    return isServed ? told : null;
  };
  assert.equal(knock('axiboard.example.com'), null);
  await world.ask('set-on', true);
  assert.equal(knock('axiboard.example.com'), 401);
  assert.equal(knock('other.example.com'), 403);
});

test('there are three levels, each of them known', () => {
  assert.deepEqual(
    CLIENT_LEVELS.map((level) => level.value),
    ['read', 'plan', 'start'],
  );
  assert.ok(CLIENT_LEVELS.every((level) => isClientLevel(level.value)));
  assert.equal(isClientLevel('owner'), false);
});
