// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-control-mcp.ts: time limits, starting, stopping and the port, and what is never logged.
const srcPaths = require('../testing/paths');
const { opened, test, within, newServer, request, toolCall, toolResult, fakeControl, createLog, until, serve, connect, rawRequest, rawMessage, exchange, post, PING, assertRefused, CHUNKED, startApp, captureServers } = require('./helpers/session-control-mcp-rig');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { inspect } = require('node:util');
const { TOOLS } = require(srcPaths.file('session-control-tools'));

test('no timeout limits an answer, and Node still limits how long a request may take to arrive', async (t) => {
  const servers = captureServers(t);
  await serve();
  const [server] = servers;
  assert.equal(server.timeout, 0, 'a quiet connection is not closed while it waits for an answer');
  for (const name of ['requestTimeout', 'headersTimeout']) {
    assert.ok(server[name] > 0 && server[name] <= 300_000, `${name}: ${server[name]}`);
  }
});

test('with every limit shortened, a long wait still gets its answer and a slow request is cut off', async (t) => {
  const limit = 400;
  captureServers(t, {
    requestTimeout: limit,
    headersTimeout: limit,
    connectionsCheckingInterval: 20,
    keepAliveTimeout: limit,
    keepAliveTimeoutBuffer: 0, // Node adds a second to it
  });
  const held = [];
  const control = fakeControl({
    call: (_caller, tool) => {
      if (tool !== 'wait_for_sessions') return Promise.resolve({ ok: true, value: 'at once' });
      const { promise, resolve } = Promise.withResolvers();
      held.push(() => resolve({ ok: true, value: 'in the end' }));
      return promise;
    },
  });
  const { port, log } = await serve({ control });

  const alone = connect(port);
  alone.write(rawMessage(port, toolCall(1, 'wait_for_sessions'), { headers: ['Connection: close'] }));
  const kept = connect(port);
  kept.write(rawMessage(port, toolCall(1, 'wait_for_sessions'), { headers: ['Connection: keep-alive'] }));
  const used = connect(port); // its wait is not its first request
  used.write(rawMessage(port, toolCall(1, 'list_sessions')));
  assert.deepEqual(JSON.parse((await used.answer()).body), toolResult(1, '"at once"'));
  used.write(rawMessage(port, toolCall(1, 'wait_for_sessions')));
  await until(() => held.length === 3, 'the three waits start');
  // The limits do apply: this one waits for nothing, and those after it send too slowly.
  const idle = connect(port);
  idle.write(rawMessage(port, toolCall(1, 'list_sessions')));
  await idle.answer();

  const slow = [rawMessage(port, request(1, 'ping')).slice(0, -1), rawRequest(port, { headers: CHUNKED, body: '5\r\n{"id"\r\n' }), rawRequest(port).slice(0, 40), ''].map((text) => {
    const connection = connect(port);
    connection.write(text);
    return connection;
  });
  await Promise.all([idle, ...slow].map((connection) => connection.closed()));
  await delay(limit);
  assert.deepEqual(
    [alone, kept, used].map((connection) => connection.isClosed()),
    [false, false, false],
  );
  for (const release of held) release();
  for (const connection of [alone, kept, used]) {
    assert.deepEqual(JSON.parse((await connection.answer()).body), toolResult(1, '"in the end"'));
  }
  assert.deepEqual(log.entries, []);
});

// --- Starting, stopping and the port ---

/** Another program, on a free port; its port. */
async function listenOnPort() {
  const other = net.createServer((socket) => socket.destroy());
  opened.add(other);
  other.listen(0, '127.0.0.1');
  await within(once(other, 'listening'), 'the other program listens');
  return other.address().port;
}

/** Nothing listens on a port: a connection is refused, and does not just get no answer. */
async function assertNothingListens(port) {
  const socket = net.connect(port, '127.0.0.1');
  opened.add(socket);
  await assert.rejects(within(once(socket, 'connect'), 'a connection is refused'), { code: 'ECONNREFUSED' });
}

test('it listens only on 127.0.0.1, and its url is empty while it does not', async (t) => {
  const servers = captureServers(t);
  const server = newServer();
  assert.equal(server.url(), '');
  const starting = server.start(0);
  assert.equal(server.url(), '');
  const port = await starting;
  assert.equal(server.url(), `http://127.0.0.1:${port}/mcp`);
  assert.deepEqual([servers[0].address().address, servers[0].address().port], ['127.0.0.1', port]);
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
  const stopping = server.stop();
  assert.equal(server.url(), '');
  await stopping;
  assert.equal(servers[0].listening, false);
});

test('start while it runs, or while it starts, returns the port in use', async (t) => {
  const servers = captureServers(t);
  const server = newServer();
  const [port, ...others] = await Promise.all([server.start(0), server.start(0), server.start(1)]);
  assert.deepEqual(others, [port, port]);
  assert.equal(await server.start(0), port);
  assert.equal(await server.start(port + 1), port);
  assert.equal(servers.length, 1);
});

test('a port in use is replaced by a free one', async () => {
  const taken = await listenOnPort();
  const server = newServer();
  const port = await server.start(taken);
  assert.notEqual(port, taken);
  assert.equal(server.url(), `http://127.0.0.1:${port}/mcp`);
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
  // The Host must have the port in use, not the one that was asked for.
  assertRefused(await exchange(port, rawRequest(port, { host: `127.0.0.1:${taken}`, body: PING })), 403);
});

/** Make `listen` fail with each of these codes in turn, then work. The ports it is asked for are recorded. */
function failToListen(t, ...codes) {
  const ports = [];
  captureServers(t, {}, (server) => {
    const { listen } = server;
    server.listen = (port, ...rest) => {
      ports.push(port);
      const code = codes.shift();
      if (!code) return listen.call(server, port, ...rest);
      process.nextTick(() => server.emit('error', Object.assign(new Error(`listen ${code}`), { code })));
      return server;
    };
  });
  return ports;
}

test('so is a port that is not allowed, and any other error rejects', async (t) => {
  const ports = failToListen(t, 'EACCES', null, 'EADDRNOTAVAIL', 'EADDRINUSE', 'EMFILE', 'EADDRINUSE', 'EADDRINUSE', 'EADDRINUSE', null, 'EADDRINUSE', null);
  const log = createLog();
  const server = newServer({ log });
  const port = await server.start(81);
  assert.deepEqual(ports.splice(0), [81, 0]);
  assert.equal(server.url(), `http://127.0.0.1:${port}/mcp`);
  await server.stop();

  await assert.rejects(server.start(82), { code: 'EADDRNOTAVAIL' });
  assert.deepEqual([ports.splice(0), server.url()], [[82], '']);
  await assert.rejects(server.start(83), { code: 'EMFILE' }, 'the free port fails too');
  assert.deepEqual([ports.splice(0), server.url()], [[83, 0], '']);
  await assert.rejects(server.start(0), { code: 'EADDRINUSE' }, 'a free port refused three times is given up');
  assert.deepEqual([ports.splice(0), server.url()], [[0, 0, 0], '']);
  await server.stop();
  assert.equal((await post(await server.start(0), request(1, 'ping'))).status, 200, 'it can start after a failure');
  assert.deepEqual(ports.splice(0), [0]);
  await server.stop();
  assert.equal((await post(await server.start(0), request(1, 'ping'))).status, 200, 'a free port refused once is asked for again');
  assert.deepEqual(ports.splice(0), [0, 0]);
  assert.deepEqual(log.entries, [], 'who starts it gets the error');
});

test('a port that is not one rejects', async () => {
  const server = newServer();
  for (const port of [-1, 65536, 1.5, Number.NaN]) {
    await assert.rejects(server.start(port), { code: 'ERR_SOCKET_BAD_PORT' }, String(port));
    assert.equal(server.url(), '');
  }
});

test('stop can come first, more than once and together, and then it can start again', async () => {
  const server = newServer();
  await server.stop();
  await Promise.all([server.stop(), server.stop()]);
  // A busy machine can give the freed port to somebody else before it is asked for again, and the server then takes a
  // free one, as it should: try again with a new port.
  let port = 0;
  let back = -1;
  for (let tries = 0; tries < 10 && back !== port; tries += 1) {
    await server.stop();
    port = await server.start(0);
    await Promise.all([server.stop(), server.stop()]);
    await server.stop();
    await assertNothingListens(port);
    back = await server.start(port);
  }
  assert.equal(back, port, 'on the same port');
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
  const stopping = server.stop(); // and without waiting for it
  const again = await server.start(0);
  await stopping;
  assert.equal(server.url(), `http://127.0.0.1:${again}/mcp`);
  assert.equal((await post(again, request(1, 'ping'))).status, 200);
});

test('a stop while it starts keeps it from listening, however far it was', async (t) => {
  const tick = () =>
    new Promise((resolve) => {
      process.nextTick(resolve);
    });
  for (const wanted of [0, await listenOnPort()]) {
    for (let ticks = 0; ticks < 12; ticks++) {
      const servers = captureServers(t);
      const server = newServer();
      const started = server.start(wanted).then(
        () => 'started',
        (err) => err.name,
      );
      for (let i = 0; i < ticks; i++) await tick();
      const stopped = server.stop();
      assert.equal(server.url(), '');
      await stopped;
      const outcome = await started;
      await delay(1);
      const what = `${wanted ? 'a port in use' : 'a free port'}, after ${ticks} ticks: ${outcome}`;
      assert.deepEqual(
        servers.map((one) => one.listening),
        [false],
        what,
      );
      assert.equal(server.url(), '', what);
      assert.ok(outcome === 'AbortError' || (outcome === 'started' && ticks > 0), what);
      t.mock.restoreAll();
    }
  }

  const server = newServer();
  const first = assert.rejects(server.start(0));
  server.stop();
  const port = await server.start(0);
  await first;
  assert.equal(server.url(), `http://127.0.0.1:${port}/mcp`, 'the start after it is not stopped');
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
});

test('stop closes every connection, whatever it was doing', async () => {
  const control = fakeControl({ call: () => new Promise(() => {}) }); // it does not even stop when it is told to
  const { server, port, log } = await serve({ control });
  const silent = connect(port);
  await within(once(silent.socket, 'connect'), 'a silent client connects');
  const idle = connect(port);
  idle.write(rawRequest(port, { body: PING }));
  await idle.answer();
  const sending = connect(port);
  sending.write(rawRequest(port, { body: PING }).slice(0, -3));
  const refused = connect(port);
  refused.write(rawRequest(port, { token: 'wrong', headers: ['Content-Length: 1000'] }));
  await refused.answer();
  const waiting = connect(port);
  waiting.write(rawMessage(port, toolCall(1, 'wait_for_sessions')));
  await until(() => control.checked.length === 1, 'the call starts');
  await server.stop();
  await Promise.all([silent, idle, sending, refused, waiting].map((connection) => connection.closed()));
  assert.equal(waiting.hasAnswer(), false);
  assert.deepEqual(log.entries, []);
});

test('a restarted server needs no initialize, and knows the tokens issued before', async () => {
  const app = await startApp();
  const token = app.open('s1');
  assert.equal(await app.callerOf(token), 's1');
  await app.server.stop();
  assert.equal(await app.server.start(app.port), app.port);
  assert.equal(await app.callerOf(token), 's1');
});

// --- Nothing leaks ---

test('no token, header, body, argument or result is ever in a log or in a refusal', async (t) => {
  const printed = ['log', 'info', 'warn', 'error', 'debug'].map((name) => t.mock.method(console, name, () => {}));
  const app = await startApp();
  const token = app.open('s1');
  app.squad('s1', 'other');
  app.open('other');
  const secrets = ['secret-header', 'secret-argument', 'secret-result', 'secret-method', 'secret-id', token, app.row('s1').controlTokenHash];
  const headers = ['X-Private: secret-header'];
  const args = { prompt: 'secret-argument', sessionId: 'secret-argument', sessionIds: ['secret-argument'] };
  const refusals = [];
  const send = async (changes) => {
    refusals.push(await exchange(app.port, rawRequest(app.port, { token, headers, ...changes })));
  };
  const body = JSON.stringify(toolCall('secret-id', 'start_session', args));

  await send({ body, host: 'example.com' });
  await send({ body, target: '/secret-argument' });
  await send({ body, method: 'PUT' });
  await send({ body, token: `${token}x` });
  await send({ body: `${body}{` });
  await send({ headers: [...headers, 'Content-Length: 1048577'] });
  await send({ headers: [...headers, 'Content-Length: 5', 'Transfer-Encoding: chunked'] }); // Node's own refusal
  assert.deepEqual(
    refusals.map((answer) => answer.status),
    [403, 404, 405, 401, 400, 413, 400],
  );
  const { resolve } = app.tokens;
  app.tokens.resolve = () => {
    throw new Error('database is locked');
  };
  await send({ body });
  app.tokens.resolve = resolve;
  for (const answer of refusals) {
    for (const secret of secrets) assert.equal(answer.text.includes(secret), false, `${answer.status} ${secret}`);
  }

  const half = connect(app.port);
  half.write(rawRequest(app.port, { token, headers, body }).slice(0, -3));
  half.socket.end();
  await half.closed();

  const answers = [];
  const answerOf = async (message) => {
    answers.push((await post(app.port, message, { token, headers: { 'X-Private': 'secret-header' } })).text);
  };
  for (const { name } of TOOLS) await answerOf(toolCall(1, name, args));
  await answerOf(request(1, 'secret-method', args));
  await answerOf(request(1, 'tools/call', { name: 5, arguments: args }));
  app.launch = async () => {
    throw new Error('could not start');
  };
  await answerOf(toolCall(1, 'start_session', { prompt: 'secret-argument' }));
  app.readTail = async () => {
    throw new Error("EACCES: permission denied, open '/Users/demo/transcript'");
  };
  await answerOf(toolCall(1, 'read_session', { sessionId: 'other' }));
  app.foldersOff.has = () => {
    throw new Error('database is locked');
  }; // while the caller is checked
  const before = app.log.entries.length;
  await answerOf(toolCall('a', 'start_session', args));
  assert.match(answers.at(-1), /-32603/);
  assert.equal(app.log.entries.length, before + 1);
  delete app.foldersOff.has;
  for (const text of answers) {
    for (const secret of [...secrets, '/Users/demo/transcript']) assert.equal(text.includes(secret), false, `${secret} in ${text}`);
  }
  app.readTail = async () => ({ messages: [{ role: 'user', text: 'secret-result' }] });
  assert.match((await app.use(token, 'read_session', { sessionId: 'other' })).text, /secret-result/, 'only the answer itself has it');

  assert.ok(app.log.entries.length >= 3, 'the unexpected errors are logged');
  const logged = inspect(app.log.entries, { depth: Infinity, showHidden: true, maxStringLength: Infinity, maxArrayLength: Infinity });
  for (const secret of secrets) assert.equal(logged.includes(secret), false, secret);
  for (const print of printed) assert.equal(print.mock.callCount(), 0);
});
