// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of opencode-service.test.js.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { spawnEnv } = require('../testing/spawn-env');
const { registered, serviceWith, running, FILE, REGISTRATION, MIN_VERSION, isRecentVersion, BASIC, loopbackFetch } = require('./helpers/opencode-service-world');

test('the answer is kept for one service: a new id asks again, an unknown one is never kept', async () => {
  const files = registered();
  let route = 503;
  const { service, fetch } = serviceWith({ files, answer: (...args) => running({ route })(...args) });
  const probes = () => fetch.calls.filter((call) => call.url.includes('client-mcp')).length;
  assert.equal(await service.supportsClientMcp(), 'unknown');
  route = 400;
  assert.equal(await service.supportsClientMcp(), 'yes');
  route = 404;
  assert.equal(await service.supportsClientMcp(), 'yes', 'kept for svc-1');
  assert.equal(probes(), 2);
  files[FILE].text = JSON.stringify({ ...REGISTRATION, id: 'svc-2' });
  await service.discover();
  assert.equal(await service.supportsClientMcp(), 'no', 'svc-2 is asked');
  assert.equal(probes(), 3);
});

test('2.4.1 is the first version with the tools: 2.4.0 is not asked about its route', async () => {
  assert.equal(MIN_VERSION, '2.4.1');
  for (const [version, expected] of [
    ['2.4.0', 'no'],
    ['2.3.9', 'no'],
    ['1.19.6', 'no'],
    ['0.0.0-dev', 'no'],
    ['nonsense', 'no'],
    ['2.4.1', 'yes'],
    ['2.4.3', 'yes'],
    ['v2.5.0', 'yes'],
    ['3.0.0', 'yes'],
    ['2.10.0', 'yes'],
  ]) {
    const { service, fetch } = serviceWith({ files: registered({ version }), answer: running({ version }) });
    assert.equal(await service.supportsClientMcp(), expected, version);
    assert.equal(
      fetch.calls.some((call) => call.url.includes('client-mcp')),
      expected === 'yes',
      version,
    );
  }
  assert.equal(isRecentVersion('2.4.1-beta.1'), true);
  assert.equal(isRecentVersion('2.4'), false);
});

// --- Requests ---

test('a request goes to the folder named in the query, with a JSON body, and gives the status and the answer', async () => {
  const { service, fetch } = serviceWith();
  const answer = await service.request('PUT', '/api/experimental/session/ses_a/instructions/entries/axiboard', {
    directory: '/Users/demo/my app',
    body: { value: 'text' },
  });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.body, { value: 'text' });
  const call = fetch.calls.at(-1);
  assert.equal(call.url, 'http://127.0.0.1:47971/api/experimental/session/ses_a/instructions/entries/axiboard?location[directory]=%2FUsers%2Fdemo%2Fmy%20app');
  assert.equal(call.headers['Content-Type'], 'application/json');
  assert.equal(call.body, '{"value":"text"}');
  assert.deepEqual(await serviceWith({ files: {} }).service.request('GET', '/api/mcp'), { status: 0, body: null }, 'without a service');
  const gone = serviceWith({ answer: (method, at, init) => (at === '/api/info' ? running()(method, at, init) : new Error('ECONNRESET')) });
  assert.deepEqual(await gone.service.request('GET', '/api/mcp'), { status: 0, body: null }, 'a failed connection');
});

test('the address for a WebSocket has the folder and the name, and the password only in a header', async () => {
  const { service } = serviceWith();
  assert.equal(service.socket('/api/experimental/client-mcp', {}), null, 'nothing before the service is found');
  await service.discover();
  assert.equal(service.serviceId(), 'svc-1');
  const target = service.socket('/api/experimental/client-mcp', { 'location[directory]': '/Users/demo/app', name: 'axiboard' });
  assert.equal(target.url, 'ws://127.0.0.1:47971/api/experimental/client-mcp?location[directory]=%2FUsers%2Fdemo%2Fapp&name=axiboard');
  assert.deepEqual(target.headers, { Authorization: BASIC });
});

// --- No proxy, whatever the environment says ---

/** A server that counts what reaches it, and closes what is left at the end. */
async function countingServer(t, onRequest = (_req, res) => res.end('{}')) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.authorization ?? '');
    onRequest(req, res);
  });
  const sockets = new Set();
  server.on('connection', (socket) => {
    seen.connections = (seen.connections ?? 0) + 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('connect', (_req, socket) => {
    seen.push('CONNECT');
    socket.destroy();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { seen, port: server.address().port };
}

test('neither the requests nor the WebSocket go through a proxy, in any case of the variables', { timeout: 20_000 }, async (t) => {
  const proxy = await countingServer(t);
  const service = await countingServer(t, (req, res) => res.end(JSON.stringify({ pid: 1, version: '2.4.1' })));
  const upgrades = [];
  const wsServer = net.createServer((socket) => {
    upgrades.push(socket);
    socket.once('data', (data) => {
      upgrades.push(
        String(data)
          .split('\r\n')
          .find((line) => /^authorization:/i.test(line)),
      );
      socket.destroy();
    });
  });
  wsServer.listen(0, '127.0.0.1');
  await once(wsServer, 'listening');
  t.after(() => {
    for (const socket of upgrades) if (typeof socket !== 'string') socket.destroy();
    wsServer.close();
  });

  const proxyUrl = `http://127.0.0.1:${proxy.port}`;
  const env = { PATH: process.env.PATH, NODE_USE_ENV_PROXY: '1' };
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
    env[name] = proxyUrl;
    env[name.toLowerCase()] = proxyUrl;
  }
  const script = `
    const { loopbackFetch } = require(${JSON.stringify(srcPaths.file('opencode-service.js'))});
    const { socketOptions } = require(${JSON.stringify(srcPaths.file('opencode-mcp-host.js'))});
    const WebSocket = require('ws');
    (async () => {
      const response = await loopbackFetch('http://127.0.0.1:${service.port}/api/info', { method: 'GET', headers: { Authorization: 'Basic c2VjcmV0' } });
      console.log('status', response.status);
      const socket = new WebSocket('ws://127.0.0.1:${wsServer.address().port}/api/experimental/client-mcp', socketOptions({ Authorization: 'Basic c2VjcmV0' }));
      socket.on('error', () => {});
      socket.on('close', () => console.log('closed'));
    })().catch((err) => { console.log('failed', err.message); process.exitCode = 1; });
  `;
  const child = spawn(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: spawnEnv(env), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  const [code] = await Promise.race([
    once(child, 'exit'),
    new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error(`not in time: ${output}`)), 10_000).unref();
    }),
  ]);
  assert.equal(code, 0, output);
  assert.match(output, /status 200/);
  assert.match(output, /closed/);
  assert.deepEqual([...proxy.seen], [], 'the proxy got nothing');
  assert.equal(proxy.seen.connections ?? 0, 0, 'not even a connection');
  assert.deepEqual([...service.seen], ['Basic c2VjcmV0']);
  assert.equal(upgrades.filter((item) => typeof item === 'string')[0], 'Authorization: Basic c2VjcmV0', 'the WebSocket reached the service, with its header');
});

test('loopbackFetch refuses any other address before it connects', async () => {
  for (const url of ['http://192.0.2.1:1/', 'https://127.0.0.1:1/', 'http://example.com/']) {
    await assert.rejects(loopbackFetch(url, { method: 'GET' }), /loopback/, url);
  }
});

test("a discovery takes its caller's signal, as every request does (a Stop's deadline aborts it)", async () => {
  const controller = new AbortController();
  const { service, fetch } = serviceWith();
  controller.abort();
  await service.discover({ signal: controller.signal });
  assert.equal(fetch.calls[0].signal, controller.signal);
  assert.equal(fetch.calls.length, 1);
});

test("a request's own rediscovery takes its signal too: when no service is known yet, and after a 401", async () => {
  const controller = new AbortController();
  // Nothing found yet: the request discovers first.
  const fresh = serviceWith();
  await fresh.service.request('GET', '/api/session/active', { signal: controller.signal });
  assert.deepEqual(
    fresh.fetch.calls.map((call) => [new URL(call.url).pathname, call.signal === controller.signal]),
    [
      ['/api/info', true],
      ['/api/session/active', true],
    ],
  );
  // A 401: the file is read again and the service asked again, with the same signal.
  let refused = true;
  const again = serviceWith({
    answer: (method, at, init) => {
      if (at === '/api/session/active' && refused) {
        refused = false;
        return { status: 401, body: null };
      }
      return running()(method, at, init);
    },
  });
  await again.service.discover();
  await again.service.request('GET', '/api/session/active', { signal: controller.signal });
  assert.deepEqual(
    again.fetch.calls.slice(1).map((call) => [new URL(call.url).pathname, call.signal === controller.signal]),
    [
      ['/api/session/active', true],
      ['/api/info', true],
      ['/api/session/active', true],
    ],
  );
});
