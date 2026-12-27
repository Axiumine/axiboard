// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-control-mcp.ts: the bodies of requests, connections, and errors on them.
const assert = require('node:assert/strict');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { LIMIT, opened, test, within, request, toolCall, toolResult, fakeControl, fakeTokens, serve, connect, rawRequest, rawMessage, exchange, post, PING, PONG, assertRefused, chunked, CHUNKED, captureServers } = require('./helpers/session-control-mcp-rig');

const MAX_BODY = 1_048_576;

test('a body of exactly 1 MB is read, whether its length is given or not', async () => {
  const { port } = await serve();
  const body = PING.padEnd(MAX_BODY, ' ');
  for (const text of [rawRequest(port, { body }), rawRequest(port, { headers: CHUNKED, body: chunked(body) }), rawRequest(port, { headers: CHUNKED, body: chunked(body, { size: MAX_BODY }) })]) {
    const answer = await exchange(port, text);
    assert.deepEqual([answer.status, answer.body], [200, PONG]);
  }
});

test('a body one byte over 1 MB gets 413, and is not used', async () => {
  const { port, control } = await serve();
  const body = JSON.stringify(toolCall(1, 'list_sessions')).padEnd(MAX_BODY + 1, ' ');
  for (const text of [
    rawRequest(port, { body }),
    rawRequest(port, { headers: ['Content-Length: 1048577'] }), // refused by its length alone
    rawRequest(port, { headers: ['Content-Length: 99999999999999'] }),
    rawRequest(port, { headers: CHUNKED, body: chunked(body) }),
    rawRequest(port, { headers: CHUNKED, body: chunked(body, { ended: false }) }), // without waiting for its end
    rawRequest(port, { headers: CHUNKED, body: chunked(body, { size: 1_000_000, ended: false }) }),
  ]) {
    assertRefused(await exchange(port, text), 413, text.slice(0, 200));
  }
  // The limit is in bytes: this has fewer characters.
  const wide = `"${'è'.repeat(MAX_BODY / 2)}"`;
  assert.equal((await post(port, wide)).status, 413);
  assert.deepEqual(control.calls, []);
});

test('a client that waits to be asked for its body is asked only once its token is accepted', async () => {
  const { port } = await serve();
  const expect = 'Expect: 100-continue';
  assertRefused(await exchange(port, rawRequest(port, { token: 'wrong', headers: [expect, 'Content-Length: 50'] })), 401);
  assertRefused(await exchange(port, rawRequest(port, { headers: [expect, 'Content-Length: 1048577'] })), 413);
  assertRefused(await exchange(port, rawRequest(port, { headers: [expect, 'Content-Length: 50', 'Origin: null'] })), 403);

  const connection = connect(port);
  connection.write(rawRequest(port, { headers: [expect, `Content-Length: ${PING.length}`] }));
  assert.equal((await connection.answer()).status, 100);
  connection.write(PING);
  const answer = await connection.answer();
  assert.deepEqual([answer.status, answer.body], [200, PONG]);
  // HTTP/1.0 has no such answer.
  const old = await exchange(port, rawRequest(port, { version: '1.0', headers: [expect], body: PING }));
  assert.deepEqual([old.status, old.body], [200, PONG]);
});

test('a client that is still sending a long body gets its refusal, every time', async () => {
  const { port } = await serve();
  const body = Buffer.alloc(4 * MAX_BODY, 'a');
  const withHttp = (token) =>
    within(
      new Promise((resolve) => {
        const sent = http.request({
          port,
          host: '127.0.0.1',
          path: '/mcp',
          method: 'POST',
          agent: false,
          headers: { Authorization: `Bearer ${token}`, 'Content-Length': body.length },
        });
        sent.on('socket', (socket) => opened.add(socket));
        sent.on('response', (response) => {
          response.resume();
          resolve(response.statusCode);
        });
        sent.on('error', (err) => resolve(err.code));
        sent.end(body);
      }),
      'an answer to http.request',
    );
  const withFetch = (token) => {
    const options = { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body, signal: AbortSignal.timeout(LIMIT) };
    return fetch(`http://127.0.0.1:${port}/mcp`, options).then(
      (response) => response.status,
      (err) => err.cause?.code || err.message,
    );
  };
  for (let round = 0; round < 8; round++) {
    assert.deepEqual([await withHttp('token-1'), await withFetch('token-1')], [413, 413]);
    assert.deepEqual([await withHttp('wrong'), await withFetch('wrong')], [401, 401]);
  }
});

test('after a refusal, the connection closes even if the body never ends', async () => {
  const { port } = await serve();
  const endless = [
    [401, rawRequest(port, { token: 'wrong', headers: ['Content-Length: 1000'] })],
    [413, rawRequest(port, { headers: CHUNKED, body: chunked('a'.repeat(MAX_BODY + 1), { ended: false }) })],
  ];
  await Promise.all(
    endless.map(async ([status, text]) => {
      const connection = connect(port);
      connection.write(text);
      const answer = await connection.answer();
      assert.deepEqual([answer.status, answer.headers.connection], [status, 'close']);
      await connection.closed();
    }),
  );
});

test('a body that stops halfway runs nothing, and the server goes on', async () => {
  const { port, control, log } = await serve();
  const body = JSON.stringify(toolCall(1, 'list_sessions'));
  const whole = rawRequest(port, { body });
  const halves = [
    whole.slice(0, -5), // all but the end of the body
    whole.slice(0, whole.indexOf('\r\n\r\n') + 4), // only the head
    whole.slice(0, 30),
    rawRequest(port, { headers: CHUNKED, body: chunked(body, { ended: false }) }),
    rawRequest(port, { headers: CHUNKED, body: '40\r\n{"json' }),
  ];
  for (const half of halves) {
    for (const leave of [(socket) => socket.destroy(), (socket) => socket.end(), (socket) => socket.resetAndDestroy()]) {
      const connection = connect(port);
      await within(
        new Promise((resolve) => {
          connection.socket.write(half, resolve);
        }),
        'half of a request is sent',
      );
      leave(connection.socket);
      await connection.closed();
    }
  }
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
  assert.deepEqual([control.calls, control.checked, log.entries], [[], [], []]);
});

test('a call whose connection is already gone when its body has arrived does not run', async (t) => {
  const servers = captureServers(t);
  const { port, control, log } = await serve();
  let gone = 0;
  servers[0].prependListener('request', (req) => {
    req.once('end', () => {
      gone += 1;
      req.socket.destroy();
    });
  });
  const connection = connect(port);
  connection.write(rawMessage(port, toolCall(1, 'list_sessions')));
  await connection.closed();
  await delay(5);
  assert.equal(gone, 1, 'its whole body had arrived');
  assert.deepEqual([control.calls, control.checked, log.entries], [[], [], []]);
});

test('text that arrives in pieces is put together as it was', async () => {
  const { port, control } = await serve();
  const body = Buffer.from(JSON.stringify(toolCall('è🙂', 'start_session', { prompt: 'perché 🙂' })));
  const connection = connect(port);
  connection.socket.setNoDelay(true);
  connection.write(rawRequest(port, { headers: [`Content-Length: ${body.length}`] }));
  for (const byte of body) {
    connection.write(Buffer.from([byte]));
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
  assert.deepEqual(JSON.parse((await connection.answer()).body), toolResult('è🙂', '["done"]'));
  assert.deepEqual(control.calls[0].slice(0, 3), ['s1', 'start_session', { prompt: 'perché 🙂' }]);
});

test('several requests on one connection are each checked on their own', async () => {
  const { port, control } = await serve();
  const connection = connect(port);
  const steps = [
    [rawMessage(port, toolCall(1, 'list_sessions')), 200],
    [rawMessage(port, toolCall(2, 'list_sessions'), { token: 'token-2' }), 200],
    [rawMessage(port, { jsonrpc: '2.0', method: 'notifications/initialized' }), 202],
    [rawRequest(port, { body: '{' }), 400],
    [rawMessage(port, toolCall(3, 'list_sessions'), { headers: ['MCP-Protocol-Version: 2025-06-18'] }), 200],
  ];
  for (const [text, status] of steps) {
    connection.write(text);
    assert.equal((await connection.answer()).status, status);
  }
  assert.deepEqual(
    control.calls.map(([callerId]) => callerId),
    ['s1', 's2', 's1'],
  );
  // A token that was accepted before does not help the next request.
  connection.write(rawMessage(port, toolCall(4, 'list_sessions'), { token: null }));
  assertRefused(await connection.answer(), 401);
  await connection.closed();
  assert.equal(control.calls.length, 3);
});

test('requests sent together on one connection are answered in order', async () => {
  const first = Promise.withResolvers();
  const control = fakeControl({
    call: async (_caller, _tool, { n }) => {
      if (n === 1) await first.promise;
      return { ok: true, value: n };
    },
  });
  const { port } = await serve({ control });
  const connection = connect(port);
  connection.write([1, 2, 3].map((n) => rawMessage(port, toolCall(n, 'list_sessions', { n }))).join(''));
  await post(port, request(1, 'ping'));
  assert.equal(connection.hasAnswer(), false);
  first.resolve();
  for (const n of [1, 2, 3]) assert.deepEqual(JSON.parse((await connection.answer()).body), toolResult(n, String(n)));
});

test('an error on one connection or request does not stop the server', async (t) => {
  const servers = captureServers(t);
  const { port, log } = await serve();
  for (const garbage of ['\0\0\0', 'GET\r\n\r\n', 'POST /mcp HTTP/9.9\r\n\r\n', `POST /mcp HTTP/1.1\r\nX: ${'a'.repeat(100_000)}\r\n\r\n`, rawRequest(port, { headers: ['Content-Length: 5', 'Transfer-Encoding: chunked'] }), 'CONNECT example.com:443 HTTP/1.1\r\nHost: x\r\n\r\n']) {
    const connection = connect(port);
    connection.write(garbage);
    await connection.closed();
  }
  // What Node reports while it listens, such as too many open files.
  servers[0].emit('error', Object.assign(new Error('accept EMFILE'), { code: 'EMFILE' }));
  assert.equal(log.entries.length, 1);
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
});

test('an unexpected error outside an answer gets 500 and says nothing, and is logged only once the token is accepted', async () => {
  const cause = new Error('database is locked: /Users/demo/data');
  let lookups = 0;
  let failsAt = 0;
  const tokens = {
    resolve(token) {
      lookups += 1;
      if (lookups === failsAt) throw cause;
      return fakeTokens.resolve(token);
    },
  };
  const { port, log, control } = await serve({ tokens });
  // At the first lookup, anybody may have sent the request.
  for (const token of ['token-1', 'wrong']) {
    [lookups, failsAt] = [0, 1];
    assertRefused(await exchange(port, rawMessage(port, toolCall(1, 'list_sessions'), { token })), 500, token);
    assert.deepEqual(log.entries, [], token);
  }
  // At the second, the token had been accepted.
  [lookups, failsAt] = [0, 2];
  assertRefused(await exchange(port, rawMessage(port, toolCall(1, 'list_sessions'))), 500);
  assert.deepEqual(
    log.entries.map((entry) => entry.at(-1)),
    [cause],
  );
  assert.deepEqual(control.calls, []);
  failsAt = 0;
  assert.equal((await post(port, request(1, 'ping'))).status, 200);
});
