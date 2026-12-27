// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools as a local MCP server: first its answers, without HTTP,
// then the server, over real connections to a free port. The tests of callers
// and of cancelling use the real core and the real tokens, over a small fake of
// the app. The checks of requests also run on the Node inside Electron, as in
// the app (session-control-mcp.test.js). Those of what main.js does with the
// server are in session-control-main.test.js.
const srcPaths = require('../testing/paths');
const { LIMIT, test, NOT_OPEN, TOOLS_OFF, request, toolCall, cancelOf, toolResult, fakeControl, createLog, fakeTokens, serve, rawRequest, rawMessage, exchange, post, PING, PONG, assertRefused } = require('./helpers/session-control-mcp-rig');
const assert = require('node:assert/strict');
const { inspect } = require('node:util');
const { TOOLS, INSTRUCTIONS } = require(srcPaths.file('session-control-tools'));
const { createRpcHandler, cancelledRequest } = require(srcPaths.file('session-control-mcp'));

const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

// --- The answers, without HTTP ---

function createRpc(overrides) {
  const control = fakeControl(overrides);
  const log = createLog();
  const handleRpc = createRpcHandler({ control, log, appVersion: '1.2.3' });
  const asked = []; // one entry each time the caller is asked for
  const { signal } = new AbortController();
  const context = {
    resolveCaller: async () => {
      asked.push(true);
      return { ok: true, callerId: 's1' };
    },
    signal,
  };
  return {
    control,
    log,
    asked,
    signal,
    handle: (message, changes) => handleRpc(message, { ...context, ...changes }),
  };
}

test("initialize answers with the server's instructions, in a protocol version it knows", async () => {
  const rpc = createRpc();
  const versions = [
    ['2025-06-18', '2025-06-18'],
    ['2025-03-26', '2025-03-26'],
    ['2025-11-25', '2025-06-18'],
    ['2024-11-05', '2025-06-18'],
    ['', '2025-06-18'],
    [undefined, '2025-06-18'],
    [null, '2025-06-18'],
    [['2025-03-26'], '2025-06-18'],
  ];
  for (const [asked, answered] of versions) {
    assert.deepEqual(
      await rpc.handle(request(0, 'initialize', { protocolVersion: asked, capabilities: {} })),
      {
        jsonrpc: '2.0',
        id: 0,
        result: {
          protocolVersion: answered,
          capabilities: { tools: {} },
          serverInfo: { name: 'axiboard', version: '1.2.3' },
          instructions: INSTRUCTIONS,
        },
      },
      inspect(asked),
    );
  }
  for (const params of [undefined, null, [], 'x', 1]) {
    assert.equal((await rpc.handle(request(0, 'initialize', params))).result.protocolVersion, '2025-06-18');
  }
});

test("tools/list lists the control's tools, with their annotations, and ping answers with nothing", async () => {
  const rpc = createRpc();
  const { result } = await rpc.handle(request('list', 'tools/list', {}));
  assert.deepEqual(result, { tools: TOOLS });
  for (const tool of TOOLS) {
    const listed = JSON.parse(JSON.stringify(result.tools.find(({ name }) => name === tool.name)));
    assert.deepEqual(Object.keys(listed.annotations).sort(), ['destructiveHint', 'openWorldHint', 'readOnlyHint'], tool.name);
    assert.deepEqual(listed.annotations, tool.annotations);
  }
  const other = createRpc({ tools: () => [{ name: 'other' }] });
  assert.deepEqual((await other.handle(request(1, 'tools/list'))).result, { tools: [{ name: 'other' }] });
  assert.deepEqual(await rpc.handle(request(2, 'ping')), { jsonrpc: '2.0', id: 2, result: {} });
});

test('an unknown method gets -32601, also when it is the name of something every object has', async () => {
  const rpc = createRpc();
  const methods = ['server/discover', 'resources/list', 'notifications/cancelled', 'notifications/initialized', 'Tools/Call', ' ping', '', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 5, null, true, {}, ['ping']];
  for (const method of methods) {
    assert.deepEqual(await rpc.handle(request(7, method, { name: 'list_sessions' })), failure(7, -32601, 'Method not found'), inspect(method));
  }
  assert.deepEqual([rpc.control.calls, rpc.asked, rpc.log.entries], [[], [], []]);
});

test('tools/call passes on who calls, the tool, its arguments and the signal', async () => {
  const rpc = createRpc();
  const args = { sessionIds: ['s2'], until: 'exited' };
  assert.deepEqual(await rpc.handle(toolCall(3, 'wait_for_sessions', args)), toolResult(3, '["done"]'));
  assert.deepEqual(await rpc.handle(toolCall(4, 'list_sessions')), toolResult(4, '["done"]'));
  assert.deepEqual(
    rpc.control.calls.map((call) => call.slice(0, 3)),
    [
      ['s1', 'wait_for_sessions', args],
      ['s1', 'list_sessions', {}],
    ],
  );
  for (const [, , , context] of rpc.control.calls) assert.equal(context.signal, rpc.signal);
  assert.equal(rpc.asked.length, 2, 'once for each call');
});

test("a call's result is its value as JSON, or its error as it is", async () => {
  for (const value of [[], { sessionId: 'x', name: null }, 'text', 0, false, null, [{ text: 'è 🙂 "\n' }]]) {
    const rpc = createRpc({ call: async () => ({ ok: true, value }) });
    const answer = await rpc.handle(toolCall(1, 'list_sessions'));
    assert.deepEqual(answer, toolResult(1, JSON.stringify(value)));
  }
  const failing = createRpc({ call: async () => ({ ok: false, error: 'x' }) });
  assert.deepEqual((await failing.handle(toolCall(1, 'list_sessions'))).result, { content: [{ type: 'text', text: 'x' }], isError: true });
});

test('a caller who is refused gets the reason as a result, and nothing runs', async () => {
  const rpc = createRpc();
  for (const error of [NOT_OPEN, TOOLS_OFF]) {
    for (const resolveCaller of [() => ({ ok: false, error }), async () => ({ ok: false, error })]) {
      assert.deepEqual(await rpc.handle(toolCall(1, 'stop_session', { sessionId: 's2' }), { resolveCaller }), toolResult(1, error, true));
    }
  }
  assert.deepEqual(rpc.control.calls, []);
});

test('the caller is asked for only to run a tool', async () => {
  const rpc = createRpc();
  const messages = [request(1, 'initialize', {}), request(1, 'ping'), request(1, 'tools/list'), request(1, 'server/discover'), request(1, 'tools/call', {}), cancelOf(1), { jsonrpc: '2.0', method: 'tools/call', params: { name: 'list_sessions' } }, [], null];
  for (const message of messages) await rpc.handle(message);
  assert.deepEqual([rpc.asked, rpc.control.calls], [[], []]);
});

test('tools/call with wrong parameters gets -32602 and runs nothing', async () => {
  const rpc = createRpc();
  const wrong = [undefined, null, [], 'list_sessions', 1, {}, { name: null }, { name: 1 }, { name: ['list_sessions'] }, { arguments: {} }, ...[null, [], [{}], 'x', '', 1, 0, true, false].map((args) => ({ name: 'list_sessions', arguments: args }))];
  for (const params of wrong) {
    assert.deepEqual(await rpc.handle(request(5, 'tools/call', params)), failure(5, -32602, 'Invalid params'), inspect(params));
  }
  assert.deepEqual([rpc.asked, rpc.control.calls, rpc.log.entries], [[], [], []]);
});

test('what is not one JSON-RPC 2.0 message gets -32600, with its id only if it has a right one', async () => {
  const rpc = createRpc();
  const call = toolCall(1, 'list_sessions');
  const wrongId = (id) => [{ ...call, id }, null];
  const cases = [
    [[], null],
    [[call], null],
    [[call, call], null],
    [null, null],
    ['ping', null],
    [5, null],
    [true, null],
    [{}, null],
    ...[undefined, null, '', '1.0', '2', 2, 2.0, ['2.0']].map((jsonrpc) => [{ ...call, jsonrpc }, 1]),
    [{ ...call, jsonrpc: '1.0', id: 'a' }, 'a'],
    [{ jsonrpc: '1.0', method: 'ping' }, null],
    ...[null, true, false, {}, [], [1], { id: 1 }].map(wrongId),
    wrongId(JSON.parse('1e400')), // it cannot be sent back
    [{ jsonrpc: '2.0', id: null, result: {} }, null],
  ];
  for (const [message, id] of cases) {
    assert.deepEqual(await rpc.handle(message), failure(id, -32600, 'Invalid Request'), inspect(message));
  }
  assert.deepEqual([rpc.asked, rpc.control.calls, rpc.log.entries], [[], [], []]);
});

test('every other id comes back as it is', async () => {
  const rpc = createRpc();
  for (const id of [0, 1, -1, 1.5, Number.MAX_SAFE_INTEGER, '', '0', '1', ' ', '__proto__', 'null', 'è 🙂', 'x'.repeat(1000)]) {
    const answer = JSON.parse(JSON.stringify(await rpc.handle(toolCall(id, 'list_sessions'))));
    assert.deepEqual(answer, toolResult(id, '["done"]'));
  }
});

test('notifications and responses get no answer, and a tools/call without an id never runs', async () => {
  const rpc = createRpc();
  const callWithoutId = toolCall(1, 'stop_session', { sessionId: 's2' });
  delete callWithoutId.id;
  const silent = [
    callWithoutId,
    { ...callWithoutId, params: null },
    cancelOf(1),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', method: 'ping' },
    { jsonrpc: '2.0', method: 'unknown' },
    { jsonrpc: '2.0', method: 5 },
    { jsonrpc: '2.0' },
    { jsonrpc: '2.0', id: 1, result: {} },
    failure('x', -32000, 'No'),
    { jsonrpc: '2.0', id: 1 },
    { jsonrpc: '2.0', id: 1, params: { name: 'stop_session', arguments: { sessionId: 's2' } } },
  ];
  for (const message of silent) assert.equal(await rpc.handle(message), null, inspect(message));
  assert.deepEqual([rpc.asked, rpc.control.calls, rpc.log.entries], [[], [], []]);
});

test('an unexpected error gets -32603, with its cause only in the log', async () => {
  const cause = new Error('database is locked: /Users/demo/data');
  const fail = () => {
    throw cause;
  };
  const circular = {};
  circular.self = circular;
  const cases = [
    ['who calls', {}, fail],
    ['who calls, later', {}, async () => fail()],
    ['who calls, as nothing', {}, async () => undefined],
    ['the call', { call: async () => fail() }],
    ['the call, at once', { call: fail }],
    ['a result that is not JSON', { call: async () => ({ ok: true, value: circular }) }],
    ['the list of tools', { tools: fail }, undefined, request(9, 'tools/list')],
  ];
  for (const [what, overrides, resolveCaller, message = toolCall(9, 'list_sessions')] of cases) {
    const rpc = createRpc(overrides);
    const answer = await rpc.handle(message, resolveCaller && { resolveCaller });
    assert.deepEqual(answer, failure(9, -32603, 'Internal error'), what);
    assert.equal(rpc.log.entries.length, 1, what);
    assert.ok(
      rpc.log.entries[0].some((part) => part instanceof Error),
      what,
    );
  }
});

test('cancelledRequest: the id that a cancellation names, with its type', () => {
  for (const id of [0, 1, '1', '', 'a', -2]) assert.equal(cancelledRequest(cancelOf(id)), id);
  const others = [
    undefined,
    null,
    1,
    'x',
    [],
    [cancelOf(1)],
    {},
    cancelOf(undefined),
    { ...cancelOf(1), jsonrpc: '1.0' },
    { ...cancelOf(1), id: 5 },
    { ...cancelOf(1), id: null },
    { ...cancelOf(1), method: 'notifications/progress' },
    { ...cancelOf(1), params: null },
    { ...cancelOf(1), params: undefined },
    { ...cancelOf(1), method: undefined },
    request(1, 'tools/call', { requestId: 1 }),
  ];
  for (const message of others) assert.equal(cancelledRequest(message), undefined, inspect(message));
});

test('requests are answered over HTTP as without it', async () => {
  const { port, control } = await serve();
  const initialized = await post(port, request(0, 'initialize', { protocolVersion: '2025-11-25' }));
  assert.equal(initialized.status, 200);
  assert.match(initialized.headers.get('content-type'), /^application\/json/);
  assert.equal(initialized.json.result.protocolVersion, '2025-06-18');
  assert.equal(initialized.json.result.serverInfo.name, 'axiboard');
  assert.equal(initialized.json.result.instructions, INSTRUCTIONS);
  assert.ok(initialized.json.result.capabilities.tools);

  // What Claude sends first. It goes on with `initialize` after this answer.
  const discovered = await post(port, request('d', 'server/discover', {}), { headers: { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'server/discover' } });
  assert.deepEqual([discovered.status, discovered.json], [200, failure('d', -32601, 'Method not found')]);

  assert.deepEqual((await post(port, request(1, 'tools/list'))).json.result.tools, JSON.parse(JSON.stringify(TOOLS)));
  assert.deepEqual((await post(port, toolCall(2, 'list_sessions', {}))).json, toolResult(2, '["done"]'));
  assert.deepEqual(control.calls[0].slice(0, 3), ['s1', 'list_sessions', {}]);
  const wrong = await post(port, request(3, 'tools/call', { name: 5 }));
  assert.deepEqual([wrong.status, wrong.json], [200, failure(3, -32602, 'Invalid params')]);
  const batch = await post(port, [request(1, 'ping')]);
  assert.deepEqual([batch.status, batch.json], [200, failure(null, -32600, 'Invalid Request')]);
});

test('a call that answers with text gives that text, not JSON', async () => {
  const text = 'Shown to the user in Axiboard: axiboard-ui://AAAAAAAAAA (T)\nWhat the user does in it reaches you as a new message.';
  const { port } = await serve({
    control: fakeControl({
      async call() {
        return { ok: true, text };
      },
    }),
  });
  assert.deepEqual((await post(port, toolCall(1, 'show_ui', { title: 'T', ui: 'root = Stack([])' }))).json, toolResult(1, text));
});

test('a first request may be a tools/call, with any protocol version', async () => {
  const { port, control } = await serve();
  for (const version of [null, '2025-06-18', '2026-07-28', '1900-01-01', 'x', '']) {
    const headers = version === null ? {} : { 'MCP-Protocol-Version': version };
    const { status, json } = await post(port, toolCall(1, 'list_sessions'), { headers });
    assert.deepEqual([status, json], [200, toolResult(1, '["done"]')], String(version));
  }
  assert.equal(control.calls.length, 6);
});

test('notifications and responses get 202 with no body', async () => {
  const { port, control } = await serve();
  const messages = [{ jsonrpc: '2.0', method: 'notifications/initialized' }, cancelOf(1), cancelOf(undefined), { jsonrpc: '2.0', id: 1, result: {} }, { jsonrpc: '2.0', method: 'tools/call', params: { name: 'list_sessions' } }];
  for (const message of messages) {
    const answer = await exchange(port, rawMessage(port, message));
    assert.deepEqual([answer.status, answer.body, answer.headers['content-length']], [202, '', '0'], JSON.stringify(message));
  }
  assert.deepEqual([control.calls, control.checked], [[], []]);
});

test('invalid JSON gets HTTP 400 and -32700', async () => {
  const { port, log } = await serve();
  for (const body of ['', ' ', '{', 'x', '{"jsonrpc":"2.0",}', `${PING}${PING}`, '﻿' + PING, 'undefined']) {
    const answer = await exchange(port, rawRequest(port, { body }));
    assert.equal(answer.status, 400, body);
    assert.deepEqual(JSON.parse(answer.body), failure(null, -32700, 'Parse error'), body);
  }
  assert.deepEqual(log.entries, []);
});

test('the checks are made in order, and a refusal says nothing but its status', async () => {
  const control = fakeControl();
  const asked = [];
  const tokens = {
    resolve: (token) => {
      asked.push(token);
      return fakeTokens.resolve(token);
    },
  };
  const { port } = await serve({ control, tokens });
  const tooLong = ['Content-Length: 1048577'];
  const all = { target: '/other', method: 'PUT', token: 'wrong', headers: tooLong };
  const steps = [
    [403, { ...all, headers: ['Origin: http://127.0.0.1', ...tooLong] }],
    [403, { ...all, host: 'example.com' }],
    [404, all],
    [405, { ...all, target: '/mcp' }],
    [401, { ...all, target: '/mcp', method: 'POST' }],
    [413, { headers: tooLong }],
  ];
  for (const [status, changes] of steps) {
    // Only the head is sent: no refusal waits for a body.
    assertRefused(await exchange(port, rawRequest(port, changes)), status, `${status} ${JSON.stringify(changes)}`);
  }
  assert.deepEqual(asked, ['wrong', 'token-1'], 'the token is looked at only once the rest is right');
  assert.deepEqual([control.calls, control.checked], [[], []]);
});

test('a request with any Origin header gets 403', async () => {
  const { port } = await serve();
  const origins = ['null', '', ' ', `http://127.0.0.1:${port}`, `http://localhost:${port}`, 'https://example.com', 'file://'];
  for (const origin of origins) {
    for (const name of ['Origin', 'origin', 'ORIGIN']) {
      const answer = await exchange(port, rawRequest(port, { body: PING, headers: [`${name}: ${origin}`] }));
      assertRefused(answer, 403, `${name}: ${origin}`);
    }
  }
  // As a browser asks before a page's request, and as fetch sends one.
  const preflight = { method: 'OPTIONS', token: null, headers: ['Origin: https://example.com', 'Access-Control-Request-Method: POST'] };
  assertRefused(await exchange(port, rawRequest(port, preflight)), 403);
  assert.equal((await post(port, request(1, 'ping'), { headers: { Origin: 'null' } })).status, 403);
});

test('only the two hosts with the port in use are accepted', async () => {
  const { port } = await serve();
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
    const answer = await exchange(port, rawRequest(port, { host, body: PING }));
    assert.deepEqual([answer.status, answer.body], [200, PONG], host);
  }
  const otherPort = port === 65535 ? 1024 : port + 1;
  const wrong = [
    null,
    '',
    '127.0.0.1',
    'localhost',
    '127.0.0.1:',
    `127.0.0.1:${otherPort}`,
    `localhost:${otherPort}`,
    '127.0.0.1:80',
    `[::1]:${port}`,
    '[::1]',
    `[::ffff:127.0.0.1]:${port}`,
    `0.0.0.0:${port}`,
    `127.0.0.2:${port}`,
    `127.1:${port}`,
    `2130706433:${port}`,
    `example.com:${port}`,
    'example.com',
    `127.0.0.1.example.com:${port}`,
    `localhost.example.com:${port}`,
    `localhost.:${port}`,
    `LOCALHOST:${port}`,
    `127.0.0.1:0${port}`,
    `user@127.0.0.1:${port}`,
    `http://127.0.0.1:${port}`,
    `127.0.0.1:${port},example.com`,
    [`127.0.0.1:${port}`, 'example.com'],
    ['example.com', `127.0.0.1:${port}`],
    [`127.0.0.1:${port}`, `127.0.0.1:${port}`],
  ];
  for (const host of wrong) {
    assertRefused(await exchange(port, rawRequest(port, { host, body: PING })), 403, JSON.stringify(host));
  }
  assertRefused(await exchange(port, rawRequest(port, { host: null, version: '1.0', body: PING })), 403, 'HTTP/1.0');
});

test('another path gets 404, and another method 405', async () => {
  const { port } = await serve();
  const paths = ['/', '/mcp/', '/mcp/x', '//mcp', '/MCP', '/%6dcp', '/mcpx', '/x?/mcp', '*', `http://127.0.0.1:${port}/mcp`];
  for (const target of paths) {
    assertRefused(await exchange(port, rawRequest(port, { target, body: PING })), 404, target);
  }
  const withQuery = await exchange(port, rawRequest(port, { target: '/mcp?token=token-2', body: PING }));
  assert.equal(withQuery.status, 200, 'the path is /mcp');
  for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    assertRefused(await exchange(port, rawRequest(port, { method })), 405, method);
  }
  const get = await fetch(`http://127.0.0.1:${port}/mcp`, {
    headers: { Accept: 'text/event-stream', Authorization: 'Bearer token-1' },
    signal: AbortSignal.timeout(LIMIT),
  });
  assert.deepEqual([get.status, get.headers.get('allow'), await get.text()], [405, 'POST', '']);
});

test('a request without a valid token gets 401', async () => {
  const { port, control } = await serve();
  const body = JSON.stringify({ ...toolCall('token-1', 'list_sessions', { token: 'token-1' }), token: 'token-1' });
  const wrong = [
    [],
    ['Authorization:'],
    ['Authorization: token-1'],
    ['Authorization: Bearer'],
    ['Authorization: Bearer wrong'],
    ['Authorization: Basic token-1'],
    ['Authorization: Bearer token-1 token-1'],
    ['Authorization: Bearer token-1,token-2'],
    ['Authorization: Bearer "token-1"'],
    ['Authorization: xBearer token-1'],
    ['Authorization: Bearertoken-1'],
    ['Authorization: Bearer __proto__'],
    ['Proxy-Authorization: Bearer token-1'],
    ['Cookie: token=token-1'],
    ['X-Authorization: Bearer token-1', 'Mcp-Session-Id: token-1'],
    ['Authorization: Bearer wrong', 'Authorization: Bearer token-1'],
  ];
  for (const headers of wrong) {
    const answer = await exchange(port, rawRequest(port, { target: '/mcp?token=token-1', token: null, headers, body }));
    assertRefused(answer, 401, JSON.stringify(headers));
  }
  assert.equal((await post(port, request(1, 'ping'), { token: null })).status, 401);
  assert.deepEqual([control.calls, control.checked], [[], []]);
  for (const header of ['Authorization: bearer token-1', 'authorization: BEARER  token-1']) {
    const answer = await exchange(port, rawRequest(port, { token: null, headers: [header], body: PING }));
    assert.equal(answer.status, 200, 'the name of the scheme can be in any case');
  }
});
