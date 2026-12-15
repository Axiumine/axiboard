// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-tunnels.ts that test/remote-tunnels.test.js leaves out: what cloudflared says when it fails,
// a tunnel and a DNS record that exist already, a tunnel for another port, ngrok taken away, and the server that moves
// to another port.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRemoteTunnels } = require(srcPaths.file('remote-tunnels'));

function fakeSpawn() {
  const children = [];
  const spawn = (bin, args, options) => {
    const child = new EventEmitter();
    Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter(), bin, args, env: options.env, killed: false });
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('exit', null, 'SIGTERM')); };
    child.print = (text, stream = 'stdout') => child[stream].emit('data', Buffer.from(text));
    children.push(child);
    return child;
  };
  return { spawn, children };
}

function fakeCloudflare(routes) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    const route = url.replace('https://api.cloudflare.com/client/v4', '');
    const method = options.method || 'GET';
    calls.push({ method, path: route, body: options.body ? JSON.parse(options.body) : undefined });
    const answer = routes[`${method} ${route}`] ?? { status: 404, body: { success: false, errors: [{ code: 7003, message: `No route for ${method} ${route}` }] } };
    const { status = 200, body } = answer;
    return { status, ok: status < 400, json: async () => body };
  };
  return { fetch, calls };
}

const ok = (result) => ({ body: { success: true, errors: [], result } });

function setup({ fetch, port = 47100 } = {}) {
  const settings = new Map();
  const { spawn, children } = fakeSpawn();
  const state = { port };
  const tunnels = createRemoteTunnels({
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
    encrypt: (text) => `enc(${text})`,
    decrypt: (text) => text.replace(/^enc\((.*)\)$/, '$1'),
    spawn,
    fetch: fetch || (async () => { throw new Error('no network in this test'); }),
    log: { info() {}, warn() {}, error() {} },
    port: () => state.port,
    configDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ax-tunnels-cov-')),
    findBinary: (name) => `/opt/bin/${name}`,
    restartDelaysMs: [5],
    onChange: () => {},
  });
  return { tunnels, settings, children, state };
}

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

const ZONE = { 'GET /zones?name=example.com': ok([{ id: 'zone1', name: 'example.com', account: { id: 'acc1' } }]) };
const TUNNEL_NAME = 'GET /accounts/acc1/cfd_tunnel?name=axiboard-ax.example.com&is_deleted=false';
const RECORDS = 'GET /zones/zone1/dns_records?name=ax.example.com';
const CONFIG = { 'PUT /accounts/acc1/cfd_tunnel/tun1/configurations': ok({}) };

test('cloudflared lines that are errors are shown, a refused token is not tried again, and other lines say nothing', async () => {
  const cf = fakeCloudflare({
    ...ZONE, [TUNNEL_NAME]: ok([]), [RECORDS]: ok([]), 'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1', token: 'tunnel-token' }),
    ...CONFIG, 'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, children } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  tunnels.start();
  children[0].print('2026-11-04T21:00:00Z INF Starting tunnel\n', 'stderr');
  assert.equal(tunnels.status().cloudflare.error, null);
  children[0].print('2026-11-04T21:00:01Z ERR failed to connect to the edge\n', 'stderr');
  assert.equal(tunnels.status().cloudflare.error, 'failed to connect to the edge');
  children[0].print('2026-11-04T21:00:02Z ERR Unauthorized: token is not valid\n', 'stderr');
  children[0].emit('exit', 1, null);
  await tick();
  assert.equal(children.length, 1, 'a token that is refused is not tried again');
  assert.match(tunnels.status().cloudflare.error, /Unauthorized/);
  tunnels.stop();
});

test('a tunnel and a DNS record that are ours already are used again, and a record that is not ours is refused', async () => {
  const routes = {
    ...ZONE, [TUNNEL_NAME]: ok([{ id: 'tun1' }]), 'GET /accounts/acc1/cfd_tunnel/tun1/token': ok('old-token'),
    [RECORDS]: ok([{ id: 'rec9', type: 'CNAME', content: 'tun1.cfargotunnel.com' }]), ...CONFIG,
  };
  const cf = fakeCloudflare(routes);
  const { tunnels, settings } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  assert.equal(cf.calls.some((call) => call.method === 'POST'), false, 'nothing is created');
  assert.match(settings.get('remoteTunnels'), /"recordId":"rec9"/);
  assert.match(settings.get('remoteTunnels'), /enc\(old-token\)/);

  const taken = fakeCloudflare({ ...routes, [RECORDS]: ok([{ id: 'rec2', type: 'A', content: '1.2.3.4' }]) });
  const other = setup({ fetch: taken.fetch });
  await assert.rejects(other.tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' }), /already has a DNS record: choose another name/);
});

test('a tunnel that exists without its token, and no tunnel without its record, are made whole', async () => {
  const cf = fakeCloudflare({
    ...ZONE, [TUNNEL_NAME]: ok([]), [RECORDS]: ok([]), 'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1' }),
    'GET /accounts/acc1/cfd_tunnel/tun1/token': ok('read-token'), ...CONFIG, 'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, settings } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  assert.match(settings.get('remoteTunnels'), /enc\(read-token\)/);
});

test('a tunnel for another port is not started, and says which port to set it up for', async () => {
  const cf = fakeCloudflare({
    ...ZONE, [TUNNEL_NAME]: ok([]), [RECORDS]: ok([]), 'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1', token: 'tunnel-token' }),
    ...CONFIG, 'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, children, state } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  state.port = 47200;
  tunnels.start();
  assert.equal(children.length, 0);
  assert.match(tunnels.status().cloudflare.error, /points to port 47100: set Cloudflare up again for port 47200/);
  tunnels.stop();
});

test('ngrok taken away is stopped and forgotten; a server on another port restarts the agents that are set up', async () => {
  const { tunnels, children, settings } = setup();
  tunnels.portChanged();
  assert.equal(children.length, 0, 'nothing runs while access is off');
  tunnels.setupNgrok({ authtoken: 't' });
  tunnels.start();
  assert.equal(children.length, 1);
  tunnels.portChanged();
  await tick();
  assert.equal(children[0].killed, true);
  assert.equal(children.length, 2, 'ngrok starts again for the new port');
  const removed = tunnels.removeNgrok();
  assert.equal(removed.ngrok.configured, false);
  assert.equal(JSON.parse(settings.get('remoteTunnels')).ngrok, undefined);
  assert.equal(children[1].killed, true);
  tunnels.stop();
});
