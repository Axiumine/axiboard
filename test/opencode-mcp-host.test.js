// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools on OpenCode's client-mcp connections (opencode-mcp-host.js):
// one connection per real folder, the same JSON-RPC answers as the HTTP server
// (createRpcHandler), cancelling, and reconnecting. The service, the WebSocket
// and the timers are fakes; the answers come from the real handler.
const srcPaths = require('../testing/paths');
const { APP, settle, fakeService, makeHost, request, connected } = require('./helpers/opencode-mcp-host-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { socketOptions, LINGER_MS } = require(srcPaths.file('opencode-mcp-host'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));

const call = (id, name, sessionId, args = {}) => request(id, 'tools/call', { name, arguments: args, _meta: { 'ai.opencode/sessionID': sessionId } });

// --- 3. The protocol ---

test('the connection goes to the route of the real folder, with the name, the password in a header and no proxy', async () => {
  const made = makeHost();
  assert.equal(made.host.retain('/Users/demo/app-link', 'launch-1'), APP);
  await settle();
  const [socket] = made.WebSocket.made;
  assert.equal(socket.url, `ws://127.0.0.1:47971/api/experimental/client-mcp?location[directory]=${encodeURIComponent(APP)}&name=axiboard`);
  assert.deepEqual(socket.options, socketOptions({ Authorization: 'Basic secret' }));
  assert.deepEqual(socketOptions({ a: 'b' }), { headers: { a: 'b' }, maxPayload: 1024 * 1024, perMessageDeflate: false, handshakeTimeout: 10_000, followRedirects: false });
  assert.equal('agent' in socket.options, false, 'no agent: nothing that could follow a proxy');
});

test('the handshake, the tools with their annotations, ping and unknown methods are answered as over HTTP', async () => {
  const made = makeHost();
  const socket = await connected(made);
  socket.receive(request(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'opencode', version: '2.4.1' } }));
  socket.receive({ jsonrpc: '2.0', method: 'notifications/initialized' });
  socket.receive(request(2, 'tools/list'));
  socket.receive(request('three', 'ping'));
  socket.receive(request(4, 'resources/list'));
  socket.receive({ jsonrpc: '2.0', method: 'notifications/whatever' });
  await settle();
  const byId = Object.fromEntries(socket.sent.map((message) => [message.id, message]));
  assert.equal(socket.sent.length, 4, 'notifications get no answer');
  assert.deepEqual(byId[1].result.capabilities, { tools: {} });
  assert.equal(byId[1].result.protocolVersion, '2025-06-18');
  assert.deepEqual(
    byId[2].result.tools.map((tool) => tool.name),
    TOOLS.map((tool) => tool.name),
  );
  assert.deepEqual(byId[2].result.tools.find((tool) => tool.name === 'stop_session').annotations, { readOnlyHint: false, destructiveHint: true, openWorldHint: false });
  assert.deepEqual(byId.three, { jsonrpc: '2.0', id: 'three', result: {} });
  assert.equal(byId[4].error.code, -32601);
});

test('a broken, binary or oversized frame gets an error, and the connection goes on', async () => {
  const made = makeHost();
  const socket = await connected(made);
  socket.receive('{ not json');
  socket.receive(Buffer.from('{}').toString(), true);
  socket.receive(JSON.stringify(request(9, 'ping', { padding: 'x'.repeat(1024 * 1024) })));
  socket.receive([request(1, 'ping')]);
  socket.receive(request(10, 'ping'));
  await settle();
  assert.deepEqual(
    socket.sent.map((message) => [message.id, message.error?.code ?? 'result']),
    [
      [null, -32700],
      [null, -32600],
      [null, -32600],
      [null, -32600],
      [10, 'result'],
    ],
  );
  assert.equal(socket.closedWith, null);
});

test('two calls at once are answered each with its own id; the caller comes from _meta and the folder', async () => {
  const made = makeHost();
  const socket = await connected(made);
  socket.receive(call(1, 'list_projects', 'ses_a', { _meta: { 'ai.opencode/sessionID': 'ses_b' } }));
  socket.receive(call(2, 'list_sessions', 'ses_b'));
  await settle();
  assert.deepEqual(
    made.control.calls.map(({ callerId, name }) => [callerId, name]),
    [
      ['ses_a', 'list_projects'],
      ['ses_b', 'list_sessions'],
    ],
  );
  assert.deepEqual(
    made.asked.map(([meta, folder]) => [meta['ai.opencode/sessionID'], folder]),
    [
      ['ses_a', APP],
      ['ses_b', APP],
    ],
  );
  made.control.calls[1].finish(['second']);
  await settle();
  made.control.calls[0].finish(['first']);
  await settle();
  assert.deepEqual(
    socket.sent.map((message) => [message.id, message.result.content[0].text]),
    [
      [2, '["second"]'],
      [1, '["first"]'],
    ],
  );
});

test('a refused caller and an error in a handler are answered, not thrown', async () => {
  let fails = false;
  const made = makeHost({
    callerOf: () => {
      if (fails) throw new Error('database is locked');
      return { ok: false, error: 'This session was not started by Axiboard, so it cannot use these tools.' };
    },
  });
  const socket = await connected(made);
  socket.receive(call(1, 'list_projects', 'ses_x'));
  await settle();
  fails = true;
  socket.receive(call(2, 'list_projects', 'ses_x'));
  await settle();
  assert.deepEqual(socket.sent[0].result, { content: [{ type: 'text', text: 'This session was not started by Axiboard, so it cannot use these tools.' }], isError: true });
  assert.equal(socket.sent[1].error.code, -32603);
  assert.equal(made.control.calls.length, 0);
});

// --- 5. Folders ---

test('one connection per real folder: a link and its real path share one; a subfolder and a worktree do not', async () => {
  const made = makeHost();
  assert.equal(made.host.retain(APP, 'a'), APP);
  assert.equal(made.host.retain('/Users/demo/app-link', 'b'), APP);
  assert.equal(made.host.retain('/Users/demo/app/', 'c'), APP);
  assert.equal(made.host.retain('/Users/demo/app/sub', 'd'), '/Users/demo/app/sub');
  assert.equal(made.host.retain('/Users/demo/app-worktree', 'e'), '/Users/demo/app-worktree');
  assert.equal(made.host.retain('/Users/demo/gone', 'f'), null, 'a folder that is not there');
  await settle();
  assert.deepEqual(
    made.WebSocket.made.map((socket) => decodeURIComponent(new URL(socket.url).searchParams.get('location[directory]'))),
    [APP, '/Users/demo/app/sub', '/Users/demo/app-worktree'],
  );
});

test('a folder closes 60 s after its last session, and not before; a session in between keeps it', async () => {
  const made = makeHost();
  const socket = await connected(made, APP, 'a');
  made.host.retain(APP, 'b');
  made.host.release(APP, 'a');
  await made.timers.advance(LINGER_MS * 2);
  assert.equal(socket.closedWith, null, 'b still has it');
  made.host.release(APP, 'b');
  await made.timers.advance(LINGER_MS - 1);
  assert.equal(socket.closedWith, null);
  made.host.retain('/Users/demo/app-link', 'c');
  await made.timers.advance(LINGER_MS);
  assert.equal(socket.closedWith, null, 'c came back in time');
  made.host.release(APP, 'c');
  await made.timers.advance(LINGER_MS);
  assert.equal(socket.closedWith, 1000);
  assert.equal(await made.host.ready(APP), false, 'nothing is connected there now');
  assert.equal(made.WebSocket.made.length, 1, 'and nothing connects again');
});

test('ready: the tools were listed, then /api/mcp answered for the folder, then 100 ms passed', async () => {
  const made = makeHost();
  assert.equal(await made.host.ready(APP), false, 'a folder that nobody retained');
  let isReady = null;
  let isLinkReady = null;
  made.host.retain(APP, 'launch-1');
  made.host.ready(APP).then((value) => {
    isReady = value;
  });
  await settle();
  const socket = made.WebSocket.made.at(-1);
  socket.accept();
  made.host.ready('/Users/demo/app-link').then((value) => {
    isLinkReady = value;
  });
  await settle();
  assert.equal(isReady, null, 'not before the tools are listed');
  const before = made.service.queries.length;
  socket.receive(request(1, 'tools/list'));
  await settle();
  assert.deepEqual(made.service.queries.slice(before), [['GET', '/api/mcp', APP]]);
  await made.timers.advance(99);
  assert.equal(isReady, null);
  await made.timers.advance(1);
  assert.deepEqual([isReady, isLinkReady], [true, true]);
  assert.equal(await made.host.ready(APP), true);
  socket.drop(1012);
  await settle();
  let again = null;
  made.host.ready(APP).then((value) => {
    again = value;
  });
  await settle();
  assert.equal(again, null, 'after a reconnection, ready again only once the tools are listed again');
});

test('a service without the route, or too old, is never connected to, and ready says no', async () => {
  const made = makeHost({ service: fakeService({ support: 'no' }) });
  made.host.retain(APP, 'a');
  assert.equal(await made.host.ready(APP), false);
  await made.timers.advance(60_000);
  assert.equal(made.WebSocket.made.length, 0);
  assert.equal(made.timers.count(), 0, 'nothing is tried again');
});

test('quitting the app closes every connection, and nothing connects again', async () => {
  const made = makeHost();
  const first = await connected(made, APP, 'a');
  const second = await connected(made, '/Users/demo/app/sub', 'b');
  made.host.close();
  await settle();
  assert.deepEqual([first.closedWith, second.closedWith], [1000, 1000]);
  assert.equal(made.host.retain(APP, 'c'), null);
  await made.timers.advance(60_000);
  assert.equal(made.WebSocket.made.length, 2);
});

// --- 6. Names ---

test('the name is ours, unless a configured server in that folder has it: then <name>_app there only', async () => {
  const service = fakeService({ configured: { [APP]: ['axiboard', 'other'], '/Users/demo/other': ['axiboard_app'] } });
  const made = makeHost({ service });
  made.host.retain(APP, 'a');
  await settle();
  made.host.retain('/Users/demo/other', 'b');
  await settle();
  const names = () => made.WebSocket.made.map((socket) => new URL(socket.url).searchParams.get('name'));
  assert.deepEqual(names(), ['axiboard_app', 'axiboard']);
  assert.equal(made.host.serverName(APP), 'axiboard_app');
  assert.equal(made.host.serverName('/Users/demo/other'), 'axiboard');
  // Checked again at each connection.
  service.configured[APP] = ['other'];
  made.WebSocket.made[0].accept();
  made.WebSocket.made[0].drop(1012);
  await made.timers.advance(100);
  assert.equal(names()[2], 'axiboard');
});

test("on a folder's first load its configuration names a project's server before /api/mcp lists it: <name>_app at once", async () => {
  // As OpenCode 2.4.3 answered GET /api/config (cli-trials/final, fo_cfgshape): a list of layers, a file's with its
  // servers in info.mcp.servers, in both forms (opencode.json's old one is shown converted).
  const layers = (file, servers) => [
    { type: 'document', path: '/Users/demo/.config/opencode/opencode.json', info: { $schema: 'https://opencode.ai/config.json', model: { providerID: 'p', model: 'm' } } },
    { type: 'directory', path: '/Users/demo/.config/opencode' },
    { type: 'document', path: file, info: { mcp: { servers } } },
  ];
  const local = { type: 'local', command: ['/bin/true'] };
  const folders = ['/Users/demo/old-form', '/Users/demo/new-form', '/Users/demo/another', '/Users/demo/none'];
  const service = fakeService({
    config: {
      [folders[0]]: layers(`${folders[0]}/opencode.json`, { axiboard: local }),
      [folders[1]]: [...layers(`${folders[1]}/.opencode/opencode.jsonc`, { axiboard: local }), { type: 'directory', path: `${folders[1]}/.opencode` }],
      [folders[2]]: layers(`${folders[2]}/opencode.json`, { axiboard_app: local, other: local }),
      [folders[3]]: layers(`${folders[3]}/opencode.json`, {}),
    },
  });
  const made = makeHost({ service });
  for (const folder of folders) {
    made.host.retain(folder, 'a');
    await settle();
  }
  const names = () => made.WebSocket.made.map((socket) => new URL(socket.url).searchParams.get('name'));
  // /api/mcp lists nothing yet in any of them.
  assert.deepEqual(names(), ['axiboard_app', 'axiboard_app', 'axiboard', 'axiboard']);
  assert.deepEqual(
    service.queries.filter(([, apiPath]) => apiPath === '/api/config').map(([, , directory]) => directory),
    folders,
  );
  // Either answer is enough: /api/mcp's alone too, when the configuration cannot be read or has another shape.
  const other = fakeService({
    configured: { '/Users/demo/listed': ['axiboard'] },
    config: {
      '/Users/demo/listed': { status: 500, body: null },
      '/Users/demo/failed': { status: 0, body: null },
      '/Users/demo/object': { mcp: { servers: { axiboard: local } } },
      '/Users/demo/wrapped': { data: layers('/Users/demo/wrapped/opencode.json', { axiboard: local }) },
      '/Users/demo/odd': [null, 'x', { info: null }, { info: { mcp: { servers: ['axiboard'] } } }],
    },
  });
  const second = makeHost({ service: other });
  for (const folder of ['/Users/demo/listed', '/Users/demo/failed', '/Users/demo/object', '/Users/demo/wrapped', '/Users/demo/odd']) {
    second.host.retain(folder, 'a');
    await settle();
  }
  assert.deepEqual(
    second.WebSocket.made.map((socket) => new URL(socket.url).searchParams.get('name')),
    ['axiboard_app', 'axiboard', 'axiboard', 'axiboard', 'axiboard'],
  );
});

// --- 7. Cancelling and reconnecting ---

test('notifications/cancelled stops the wait of that call only, which then gets no answer', async () => {
  const made = makeHost();
  const socket = await connected(made);
  socket.receive(call(7, 'wait_for_sessions', 'ses_a', { sessionIds: ['x'] }));
  socket.receive(call('7', 'wait_for_sessions', 'ses_a', { sessionIds: ['y'] }));
  await settle();
  socket.receive({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7, reason: 'AbortError' } });
  await settle();
  assert.deepEqual(
    made.control.calls.map(({ signal }) => signal.aborted),
    [true, false],
    'only the call with that id, as a number',
  );
  made.control.calls[1].finish({ done: [] });
  await settle();
  assert.deepEqual(
    socket.sent.map((message) => message.id),
    ['7'],
  );
});

test('a closed connection stops its calls, and their results never go on the next connection', async () => {
  const made = makeHost();
  const first = await connected(made);
  first.receive(call(1, 'start_session', 'ses_a', { prompt: 'x' }));
  await settle();
  first.drop(1006);
  await settle();
  assert.equal(made.control.calls[0].signal.aborted, true);
  await made.timers.advance(100);
  const second = made.WebSocket.made.at(-1);
  assert.notEqual(second, first);
  second.accept();
  made.control.calls[0].finish({ sessionId: 'late' });
  await settle();
  assert.deepEqual([first.sent, second.sent], [[], []]);
});
