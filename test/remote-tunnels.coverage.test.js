// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-tunnels.ts that test/remote-tunnels.test.js leaves out: what cloudflared says when it fails,
// a tunnel and a DNS record that exist already, a tunnel for another port, ngrok taken away, and the server that moves
// to another port.
const srcPaths = require('../testing/paths');
const { fakeSecrets } = require('../testing/fake-secrets');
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
    child.kill = () => {
      child.killed = true;
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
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
    secrets: fakeSecrets().secrets,
    spawn,
    fetch:
      fetch ||
      (async () => {
        throw new Error('no network in this test');
      }),
    log: { info() {}, warn() {}, error() {} },
    port: () => state.port,
    configDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ax-tunnels-cov-')),
    findBinary: (name) => `/opt/bin/${name}`,
    restartDelaysMs: [5],
    onChange: () => {},
  });
  return { tunnels, settings, children, state };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

const ZONE = { 'GET /zones?name=example.com': ok([{ id: 'zone1', name: 'example.com', account: { id: 'acc1' } }]) };
const TUNNEL_NAME = 'GET /accounts/acc1/cfd_tunnel?name=axiboard-ax.example.com&is_deleted=false';
const RECORDS = 'GET /zones/zone1/dns_records?name=ax.example.com';
const CONFIG = { 'PUT /accounts/acc1/cfd_tunnel/tun1/configurations': ok({}) };

test('cloudflared lines that are errors are shown, a refused token is not tried again, and other lines say nothing', async () => {
  const cf = fakeCloudflare({
    ...ZONE,
    [TUNNEL_NAME]: ok([]),
    [RECORDS]: ok([]),
    'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1', token: 'tunnel-token' }),
    ...CONFIG,
    'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, children } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  tunnels.start();
  await settle();
  children[0].print('2026-11-04T21:00:00Z INF Starting tunnel\n', 'stderr');
  assert.equal(tunnels.status().cloudflare.error, null);
  children[0].print('2026-11-04T21:00:01Z ERR failed to connect to the edge\n', 'stderr');
  assert.equal(tunnels.status().cloudflare.error, 'failed to connect to the edge');
  // What an error says is on one line: an "ERR" with a line end after it is passed over for a later one.
  children[0].print('x ERR one\u2028two ERR three\n', 'stderr');
  assert.equal(tunnels.status().cloudflare.error, 'three');
  children[0].print('2026-11-04T21:00:02Z ERR Unauthorized: token is not valid\n', 'stderr');
  children[0].emit('exit', 1, null);
  await tick();
  assert.equal(children.length, 1, 'a token that is refused is not tried again');
  assert.match(tunnels.status().cloudflare.error, /Unauthorized/);
  tunnels.stop();
});

test('a tunnel and a DNS record that are ours already are used again, and a record that is not ours is refused', async () => {
  const routes = {
    ...ZONE,
    [TUNNEL_NAME]: ok([{ id: 'tun1' }]),
    'GET /accounts/acc1/cfd_tunnel/tun1/token': ok('old-token'),
    [RECORDS]: ok([{ id: 'rec9', type: 'CNAME', content: 'tun1.cfargotunnel.com' }]),
    ...CONFIG,
  };
  const cf = fakeCloudflare(routes);
  const { tunnels, settings } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  assert.equal(
    cf.calls.some((call) => call.method === 'POST'),
    false,
    'nothing is created',
  );
  assert.match(settings.get('remoteTunnels'), /"recordId":"rec9"/);
  assert.match(settings.get('remoteTunnels'), /enc\(old-token\)/);

  const taken = fakeCloudflare({ ...routes, [RECORDS]: ok([{ id: 'rec2', type: 'A', content: '1.2.3.4' }]) });
  const other = setup({ fetch: taken.fetch });
  await assert.rejects(other.tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' }), /already has a DNS record: choose another name/);
});

test('a tunnel that exists without its token, and no tunnel without its record, are made whole', async () => {
  const cf = fakeCloudflare({
    ...ZONE,
    [TUNNEL_NAME]: ok([]),
    [RECORDS]: ok([]),
    'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1' }),
    'GET /accounts/acc1/cfd_tunnel/tun1/token': ok('read-token'),
    ...CONFIG,
    'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, settings } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  assert.match(settings.get('remoteTunnels'), /enc\(read-token\)/);
});

test('a tunnel for another port is not started, and says which port to set it up for', async () => {
  const cf = fakeCloudflare({
    ...ZONE,
    [TUNNEL_NAME]: ok([]),
    [RECORDS]: ok([]),
    'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1', token: 'tunnel-token' }),
    ...CONFIG,
    'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, children, state } = setup({ fetch: cf.fetch });
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  state.port = 47200;
  tunnels.start();
  await settle();
  assert.equal(children.length, 0);
  assert.match(tunnels.status().cloudflare.error, /points to port 47100: set Cloudflare up again for port 47200/);
  tunnels.stop();
});

test('ngrok taken away is stopped and forgotten; a server on another port restarts the agents that are set up', async () => {
  const { tunnels, children, settings } = setup();
  tunnels.portChanged();
  await settle();
  assert.equal(children.length, 0, 'nothing runs while access is off');
  await tunnels.setupNgrok({ authtoken: 't' });
  tunnels.start();
  await settle();
  assert.equal(children.length, 1);
  tunnels.portChanged();
  await settle();
  await tick();
  assert.equal(children[0].killed, true);
  assert.equal(children.length, 2, 'ngrok starts again for the new port');
  const removed = tunnels.removeNgrok();
  assert.equal(removed.ngrok.configured, false);
  assert.equal(JSON.parse(settings.get('remoteTunnels')).ngrok, undefined);
  assert.equal(children[1].killed, true);
  tunnels.stop();
});

// --- what Cloudflare says when a call fails ---

test('a failed call is told by its status, its code, or its message, and by its status alone when it has none', async () => {
  const failures = [
    [401, [], /Cloudflare refused reading the domain: the token needs the permission Zone › DNS › Edit\./],
    [403, [{ code: 1 }], /Cloudflare refused reading the domain/],
    [400, [{ code: 10000 }], /Cloudflare refused reading the domain/],
    [400, [{ code: 9109 }], /Cloudflare refused reading the domain/],
    [500, [{ code: 7003, message: 'The zone is asleep' }], /^Error: Cloudflare: The zone is asleep$/],
    [500, [], /^Error: Cloudflare: HTTP 500$/],
  ];
  for (const [status, errors, expected] of failures) {
    const cf = fakeCloudflare({ 'GET /zones?name=example.com': { status, body: { success: false, errors } } });
    const { tunnels } = setup({ fetch: cf.fetch });
    await assert.rejects(tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' }), expected);
  }
});

test('a Cloudflare answer that is not JSON is told by its status', async () => {
  const fetch = async () => ({
    status: 502,
    ok: false,
    json: async () => {
      throw new Error('not JSON');
    },
  });
  const { tunnels } = setup({ fetch });
  await assert.rejects(tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' }), /^Error: Cloudflare: HTTP 502$/);
});

test('a setup that is not complete says what is missing, in the order it is needed', async () => {
  const { tunnels } = setup();
  await assert.rejects(tunnels.setupCloudflare({}), /Paste a Cloudflare API token\./);
  await assert.rejects(tunnels.setupCloudflare({ apiToken: 't' }), /Write the domain, like example\.com\./);
  await assert.rejects(tunnels.setupCloudflare({ apiToken: 't', domain: 'not a domain' }), /Write the domain, like example\.com\./);
  await assert.rejects(tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com' }), /The name must be one word/);
  await assert.rejects(tunnels.setupNgrok({}), /Paste your ngrok authtoken\./);
  await assert.rejects(tunnels.setupNgrok({ authtoken: ' ' }), /Paste your ngrok authtoken\./);
  await assert.rejects(tunnels.setupNgrok({ authtoken: 't', domain: 'not a domain' }), /Write the domain alone/);
  for (const domain of ['ax.example.dev/a\nb', '-ax.example.dev', 'ax-.example.dev', 'example']) await assert.rejects(tunnels.setupNgrok({ authtoken: 't', domain }), /Write the domain alone/, domain);
});

test("ngrok's domain is kept without the scheme and the path written around it", async () => {
  const { tunnels, settings } = setup();
  await tunnels.setupNgrok({ authtoken: 't', domain: ' HTTPS://Ax.Example.dev/some/path ' });
  assert.equal(JSON.parse(settings.get('remoteTunnels')).ngrok.domain, 'ax.example.dev');
});

test('a Cloudflare tunnel set up while remote access is on starts at once', async () => {
  const cf = fakeCloudflare({
    ...ZONE,
    [TUNNEL_NAME]: ok([]),
    [RECORDS]: ok([]),
    'POST /accounts/acc1/cfd_tunnel': ok({ id: 'tun1', token: 'tunnel-token' }),
    ...CONFIG,
    'POST /zones/zone1/dns_records': ok({ id: 'rec1' }),
  });
  const { tunnels, children } = setup({ fetch: cf.fetch });
  tunnels.start();
  await settle();
  assert.equal(children.length, 0);
  await tunnels.setupCloudflare({ apiToken: 't', domain: 'example.com', name: 'ax' });
  await tick();
  assert.equal(children.length, 1);
  assert.equal(children[0].bin, '/opt/bin/cloudflared');
  tunnels.stop();
});

// --- what ngrok says ---

test('ngrok lines that are not JSON, not errors or no error are ignored, and its errors are told with their code unless the code is all', async () => {
  const { tunnels, children } = setup();
  await tunnels.setupNgrok({ authtoken: 't' });
  tunnels.start();
  await settle();
  const say = (entry) => children[0].print(`${typeof entry === 'string' ? entry : JSON.stringify(entry)}\n`);
  for (const ignored of ['not json at all', { lvl: 'info', msg: 'a message' }, { lvl: 'eror', err: '<nil>' }, { lvl: 'eror' }]) say(ignored);
  assert.equal(tunnels.status().ngrok.error, null);
  // A complaint of blank lines says nothing: no error to show, and the next line is still read.
  say({ lvl: 'eror', err: ' \n ' });
  assert.equal(tunnels.status().ngrok.error, null);
  say({ lvl: 'eror', err: 'tunnel session failed' });
  assert.equal(tunnels.status().ngrok.error, 'tunnel session failed');
  say({ lvl: 'eror', err: 'ERR_NGROK_8012' });
  assert.equal(tunnels.status().ngrok.error, 'ERR_NGROK_8012');
  say({ lvl: 'eror', err: 'authentication failed: the token is wrong\nERR_NGROK_105' });
  assert.equal(tunnels.status().ngrok.error, 'authentication failed: the token is wrong (ERR_NGROK_105)');
  children[0].emit('exit', 1, null);
  await tick();
  assert.equal(children.length, 1, 'a token that is refused is not tried again');
  tunnels.stop();
});
