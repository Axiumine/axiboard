// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way in of the apps outside Axiboard (external/entry.ts), over the real
// listener of the remote access: who gets through, what the others are told,
// and how much one app may ask.
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const net = require('node:net');
const { PassThrough } = require('node:stream');
const srcPaths = require('../testing/paths');
const { createExternalApp } = require('../testing/external-app');

const { ExternalEntry } = require(srcPaths.file('src/main/external/entry'));
const { createListener, isLoopback } = require(srcPaths.file('src/main/remote-listener'));

const HOST = 'axiboard.example.com';
const INITIALIZE = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } };
const toolCall = (id, name = 'list_projects', args = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const PING = { jsonrpc: '2.0', id: 9, method: 'ping' };

/** The entry on a port of its own. `control` replaces the app's tools. */
async function start({ control, web = true, ...deps } = {}) {
  const app = createExternalApp();
  const world = { on: true, now: 1000, errors: [], app };
  const entry = new ExternalEntry({
    isOn: () => world.on,
    hosts: () => [HOST],
    clients: app.clients,
    control: control ?? app.control,
    log: { error: (...args) => world.errors.push(args) },
    appVersion: '1.2.3',
    now: () => world.now,
    ...deps,
  });
  const listener = createListener({ log: { error() {} }, maxPayload: 1000, admit: () => false, onConnection() {}, ...(web ? { web: entry.serve } : {}) });
  const { port } = await listener.start(0);
  after(() => listener.stop());
  /** One request, as a tunnel brings it: `answer` has the status, the headers and what the body says. */
  world.send = (body, { method = 'POST', path = '/mcp', token = app.token, headers = {}, onRequest = () => {} } = {}) =>
    new Promise((resolve, reject) => {
      const authorization = token ? { authorization: `Bearer ${token}` } : {};
      const req = http.request({ host: '127.0.0.1', port, method, path, agent: false, headers: { host: HOST, 'content-type': 'application/json', ...authorization, ...headers } }, (res) => {
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text.startsWith('{') ? JSON.parse(text) : text }));
      });
      req.on('error', reject);
      onRequest(req);
      req.end(typeof body === 'string' ? body : body && JSON.stringify(body));
    });
  world.status = async (...args) => (await world.send(...args)).status;
  return Object.assign(world, { entry, port });
}

/** Tools that end when they are told to, and what became of each call. */
function heldTools() {
  const held = { calls: [], ended: [] };
  held.control = {
    tools: () => [],
    toolsFor: async () => [],
    instructions: () => '',
    call: (_caller, name, _args, { signal }) =>
      new Promise((resolve) => {
        const end = (how) => {
          held.ended.push([name, how]);
          resolve({ ok: true, value: how });
        };
        held.calls.push({ name, end });
        signal.addEventListener('abort', () => end('aborted'));
      }),
  };
  held.until = async (count) => {
    while (held.calls.length < count) await new Promise(setImmediate);
  };
  held.untilEnded = async (count) => {
    while (held.ended.length < count) await new Promise(setImmediate);
  };
  return held;
}

test('an app connects, sees its tools and calls one', async () => {
  const world = await start();
  const hello = await world.send(INITIALIZE);
  assert.equal(hello.status, 200);
  assert.deepEqual([hello.body.result.protocolVersion, hello.body.result.serverInfo.version], ['2025-06-18', '1.2.3']);
  assert.match(hello.body.result.instructions, /Start with list_projects/);
  assert.match(hello.headers['mcp-session-id'], /^[0-9a-f-]{36}$/);
  assert.equal(await world.status({ jsonrpc: '2.0', method: 'notifications/initialized' }), 202);
  const listed = await world.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(listed.body.result.tools.some(({ name }) => name === 'start_session'));
  assert.equal(listed.headers['mcp-session-id'], undefined);
  const called = await world.send(toolCall(3), { path: '/mcp?x=1' });
  assert.match(called.body.result.content[0].text, /"App"/);
  assert.deepEqual(world.errors, []);
});

test('nothing answers at another address, when it is off, or where the listener has none', async () => {
  const world = await start();
  assert.equal(await world.status(PING, { path: '/' }), 404);
  world.on = false;
  assert.equal(await world.status(PING), 404);
  const bare = await start({ web: false });
  assert.equal(await bare.status(PING), 404);
});

test('a request that did not come through a tunnel is not for it', async () => {
  const world = await start();
  const from = (remoteAddress) => world.entry.serve({ url: '/mcp', socket: { remoteAddress } }, {});
  assert.deepEqual([from('192.168.1.5'), from(undefined)], [false, false]);
  assert.deepEqual(['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.0.0.10', '::ffff:10.0.0.1', undefined].map(isLoopback), [true, true, true, false, false, false]);
});

test('without a token it is told nothing but to bring one', async () => {
  const world = await start();
  const none = await world.send(PING, { token: null });
  assert.deepEqual([none.status, none.headers['www-authenticate']], [401, 'Bearer']);
  assert.equal(await world.status(PING, { token: `axb_${'x'.repeat(43)}` }), 401);
  assert.equal(await world.status(PING, { token: 'a-session-token' }), 401);
  assert.deepEqual(world.errors, [], 'anybody could fill the log');
});

test('another name, and a web page, are refused also with a token', async () => {
  const world = await start();
  assert.equal(await world.status(PING, { headers: { host: '127.0.0.1' } }), 403);
  assert.equal(await world.status(PING, { headers: { host: HOST.toUpperCase() } }), 200);
  assert.equal(await world.status(PING, { headers: { origin: 'https://claude.ai' } }), 403);
  // An Origin after more headers than Node keeps by default.
  const many = Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`x-${i}`, '1']));
  assert.equal(await world.status(PING, { headers: { ...many, origin: 'https://claude.ai' } }), 403);
});

test('only a POST, with a body that is JSON and not too long', async () => {
  const world = await start();
  assert.equal(await world.status(undefined, { method: 'GET' }), 405);
  assert.equal(await world.status(undefined, { method: 'DELETE' }), 405);
  const broken = await world.send('{');
  assert.deepEqual([broken.status, broken.body.error.code], [400, -32700]);
  assert.equal(await world.status('x', { headers: { 'content-length': String(1024 ** 3) }, onRequest: (req) => req.on('error', () => {}) }).catch(() => 413), 413);
});

test('a client that asks before it sends its body is told to go on, only with a token', async () => {
  const world = await start();
  let told = 0;
  const onRequest = (req) => {
    req.on('continue', () => {
      told += 1;
    });
  };
  assert.equal(await world.status(PING, { headers: { expect: '100-continue' }, onRequest }), 200);
  assert.equal(await world.status(PING, { headers: { expect: '100-continue' }, token: null, onRequest }), 401);
  assert.equal(told, 1);
  assert.equal(await world.status(PING, { headers: { expect: 'something-else' } }), 417);
});

test('an app has 120 requests a minute, and another one its own', async () => {
  const world = await start();
  const other = world.app.clients.add({ name: 'Other', level: 'read', readsContent: false, everyProject: true, projectIds: [] });
  for (let i = 0; i < 120; i += 1) assert.equal(await world.status(PING), 200);
  const tooMany = await world.send(PING);
  assert.deepEqual([tooMany.status, tooMany.headers['retry-after']], [429, '10']);
  assert.equal(await world.status(PING, { token: other.token }), 200);
  world.now += 60_000;
  assert.equal(await world.status(PING), 200);
});

test('four tool calls at once; what is no tool still passes', async () => {
  const held = heldTools();
  const world = await start({ control: held.control });
  const calls = [1, 2, 3, 4].map((id) => world.send(toolCall(id, `t${id}`)));
  await held.until(4);
  assert.equal(await world.status(toolCall(5, 't5')), 429);
  assert.equal(await world.status(PING), 200);
  held.calls.forEach(({ end }) => end('done'));
  assert.deepEqual(
    (await Promise.all(calls)).map(({ status }) => status),
    [200, 200, 200, 200],
  );
});

test('a connection that closes, and an app that is removed, end their calls', async () => {
  const held = heldTools();
  const world = await start({ control: held.control });
  let request;
  const gone = world
    .send(toolCall(1, 'left'), {
      onRequest: (req) => {
        request = req;
      },
    })
    .catch(() => 'gone');
  await held.until(1);
  request.destroy();
  assert.equal(await gone, 'gone');
  await held.untilEnded(1);
  const removed = world.send(toolCall(2, 'removed'));
  await held.until(2);
  world.entry.abort('another-app');
  world.entry.abort(world.app.client.id);
  await removed;
  assert.deepEqual(held.ended, [
    ['left', 'aborted'],
    ['removed', 'aborted'],
  ]);
});

test('a call is given up only when it is known which one is meant', async () => {
  const held = heldTools();
  const world = await start({ control: held.control });
  const inSession = (session) => ({ headers: { 'mcp-session-id': session } });
  const cancel = (session, requestId) => world.status({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId } }, inSession(session));
  const calls = [world.send(toolCall(7, 'a'), inSession('one')), world.send(toolCall(7, 'b'), inSession('two')), world.send(toolCall(7, 'c'), inSession('two'))];
  await held.until(3);
  assert.equal(await cancel('two', 7), 202);
  assert.equal(await cancel('one', 8), 202);
  assert.deepEqual(held.ended, [], 'two calls have that id, or none has');
  assert.equal(await cancel('one', 7), 202);
  await held.untilEnded(1);
  assert.deepEqual(held.ended, [['a', 'aborted']]);
  held.calls.slice(1).forEach(({ end }) => end('done'));
  await Promise.all(calls);
});

test('an app that is removed while its request arrives is a stranger', async () => {
  const app = createExternalApp();
  let asked = 0;
  const world = await start({ clients: { withToken: (token) => ((asked += 1) === 1 ? app.clients.withToken(token) : null) } });
  assert.equal(await world.status(PING, { token: app.token }), 401);
});

test('of the requests still on their way, an app has eight at most, and as many again once they are over', async () => {
  const world = await start();
  const sockets = Array.from({ length: 8 }, () => net.connect(world.port, '127.0.0.1'));
  for (const socket of sockets) {
    socket.on('error', () => {});
    socket.write(`POST /mcp HTTP/1.1\r\nHost: ${HOST}\r\nAuthorization: Bearer ${world.app.token}\r\nContent-Length: 100\r\n\r\n{`);
  }
  // A minute later each time: the limit of a minute has no part in it.
  const settled = async (wanted) => {
    let status = 0;
    for (let turn = 0; turn < 300 && status !== wanted; turn += 1) {
      world.now += 60_000;
      status = await world.status(PING);
    }
    return status;
  };
  assert.equal(await settled(429), 429);
  for (const socket of sockets) socket.destroy();
  assert.equal(await settled(200), 200);
});

test('a request that breaks off half way is dropped without a word', async () => {
  const world = await start();
  const socket = net.connect(world.port, '127.0.0.1');
  socket.on('error', () => {});
  socket.write(`POST /mcp HTTP/1.1\r\nHost: ${HOST}\r\nAuthorization: Bearer ${world.app.token}\r\nContent-Length: 100\r\n\r\n{`);
  while (world.app.clients.get(world.app.client.id).lastUsedAt === null) await new Promise(setImmediate);
  socket.destroy();
  assert.equal(await world.status(PING), 200);
  assert.deepEqual(world.errors, []);
});

test('a fault is a 500, told to the log only for an app that has a token', async () => {
  const broken = {
    withToken: () => {
      throw new Error('disk');
    },
  };
  const before = await start({ clients: broken });
  assert.equal(await before.status(PING), 500);
  assert.deepEqual(before.errors, []);
  const world = await start({
    now: () => {
      throw new Error('clock');
    },
  });
  assert.equal(await world.status(PING), 500);
  assert.match(String(world.errors[0]), /could not handle a request,Error: clock/);
});

test('a fault after the answer began cuts the connection', async () => {
  const world = await start({ control: { tools: () => [], toolsFor: async () => [], call: assert.fail } });
  const res = {
    headersSent: true,
    destroyed: 0,
    destroy() {
      this.destroyed += 1;
    },
  };
  const req = {
    url: '/mcp',
    socket: { remoteAddress: '::1' },
    get rawHeaders() {
      throw new Error('broken');
    },
    get headers() {
      throw new Error('broken');
    },
    get headersDistinct() {
      throw new Error('broken');
    },
  };
  assert.equal(world.entry.serve(req, res), true);
  await new Promise(setImmediate);
  assert.equal(res.destroyed, 1);
});

test('of many refused requests that do not close, the next is cut without an answer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const world = await start();
  /** A stranger's request whose connection stays open. */
  const knock = () => {
    const req = Object.assign(new PassThrough(), {
      url: '/mcp',
      headers: {},
      headersDistinct: {},
      rawHeaders: [],
      socket: {
        remoteAddress: '127.0.0.1',
        isCut: false,
        destroy() {
          this.isCut = true;
        },
      },
    });
    const res = Object.assign(new EventEmitter(), {
      status: null,
      setHeader() {},
      writeHead(status) {
        this.status = status;
      },
      flushHeaders() {},
      end() {},
    });
    world.entry.serve(req, res);
    return { res, answer: () => [res.status, req.socket.isCut] };
  };
  const strangers = Array.from({ length: 50 }, knock);
  assert.deepEqual(strangers.at(-1).answer(), [403, false]);
  assert.deepEqual(knock().answer(), [null, true]);
  strangers[0].res.emit('close');
  assert.deepEqual(knock().answer(), [403, false], 'one closed, so there is room again');
  assert.equal(await world.status(PING), 200, 'an app with a token is not held back');
});

test('with the clock of the computer', async () => {
  const world = await start({ now: undefined });
  assert.equal(await world.status(PING), 200);
});
