// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-server.ts: the code graph a run reads, over HTTP on the loopback, confined to the graph of its job. Real HTTP, a fake CBM:
// what reaches CBM, with which `project`, and what a run is refused.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, rpc, send, textOf, CBM_TOOLS, callTool } = require('./helpers/factory-graph-server-world');

test('a lease is an address on the loopback and a random token of 43 characters, one for each lease', async () => {
  const { server } = setup();
  const one = await server.lease('graph-one');
  const two = await server.lease('graph-two');
  assert.match(one.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.equal(one.url, two.url, 'one server for every run');
  assert.match(one.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(one.token, two.token);
});

test('the server speaks MCP: it initializes, answers ping and takes notifications without an answer', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  const init = await rpc(lease, 'initialize', { protocolVersion: '2025-03-26' });
  assert.equal(init.status, 200);
  assert.deepEqual(init.json.result, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'axiboard-code-graph', version: '1' } });
  assert.equal((await rpc(lease, 'initialize', { protocolVersion: '1999-01-01' })).json.result.protocolVersion, '2025-06-18');
  assert.equal((await rpc(lease, 'initialize', undefined)).json.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await rpc(lease, 'ping')).json.result, {});
  const note = await send(lease.url, { token: lease.token, body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  assert.equal(note.status, 202);
  assert.equal(note.text, '');
  const unknown = await rpc(lease, 'resources/list', {}, 7);
  assert.deepEqual(unknown.json, { jsonrpc: '2.0', id: 7, error: { code: -32601, message: 'Method not found' } });
});

test('what is not one JSON-RPC message gets an error, and a body that is not JSON gets a parse error', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  for (const body of [[{ jsonrpc: '2.0', id: 1, method: 'ping' }], { id: 1, method: 'ping' }, 'null', '5']) {
    const answer = await send(lease.url, { token: lease.token, body });
    assert.equal(answer.json.error.code, -32600, JSON.stringify(body));
  }
  const bad = await send(lease.url, { token: lease.token, body: '{not json' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, -32700);
  const tool = await rpc(lease, 'tools/call', 'not an object');
  assert.match(textOf(tool), /The tool {2}is not offered/);
});

test('tools/list offers only the reading tools CBM has, without the project argument', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('g');
  const { tools } = (await rpc(lease, 'tools/list', {})).json.result;
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['search_graph', 'get_code_snippet'],
  );
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ['query', 'limit', 'max_output_tokens']);
  assert.deepEqual(tools[1].inputSchema.required, ['qualified_name']);
  await rpc(lease, 'tools/list', {});
  assert.equal(cbm.requests.length, 1, 'CBM is asked once: the list stays for ten minutes');
  assert.deepEqual(cbm.requests[0].slice(0, 2), ['tools/list', {}]);
});

test('the list is read again after ten minutes, and one that came back empty or failed is not kept', async () => {
  let now = 1_000_000;
  let mode = 'empty';
  const listing = () => {
    if (mode === 'fail') throw new Error('down');
    return { tools: mode === 'empty' ? [] : CBM_TOOLS };
  };
  const { server, cbm } = setup({ request: listing }, { now: () => now });
  const lease = await server.lease('g');
  assert.deepEqual((await rpc(lease, 'tools/list', {})).json.result.tools, []);
  mode = 'fail';
  assert.deepEqual((await rpc(lease, 'tools/list', {})).json.result.tools, [], 'CBM down: no tools, no error');
  mode = 'ok';
  assert.equal((await rpc(lease, 'tools/list', {})).json.result.tools.length, 2);
  now += 9 * 60_000;
  await rpc(lease, 'tools/list', {});
  assert.equal(cbm.requests.length, 3);
  now += 2 * 60_000;
  await rpc(lease, 'tools/list', {});
  assert.equal(cbm.requests.length, 4);
});

test('a call reaches CBM with the project of its lease, and never another: the run does not name it', async () => {
  const { server, cbm } = setup();
  const one = await server.lease('graph-one');
  const two = await server.lease('graph-two');
  const first = await callTool(one, 'search_graph', { query: 'parse', limit: 5 });
  const second = await callTool(two, 'get_code_snippet', { qualified_name: 'a.b' });
  assert.equal(first.json.result.isError, false);
  assert.equal(textOf(first), JSON.stringify({ rows: [['search_graph of graph-one']] }));
  assert.equal(textOf(second), JSON.stringify({ rows: [['get_code_snippet of graph-two']] }));
  assert.deepEqual(
    cbm.calls.map(([tool, args]) => [tool, args]),
    [
      ['search_graph', { query: 'parse', limit: 5, max_output_tokens: 8000, project: 'graph-one' }],
      ['get_code_snippet', { qualified_name: 'a.b', project: 'graph-two' }],
    ],
  );
});

test('a call that names a project, an argument that is not offered, or a path outside the repository never reaches CBM', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('graph-one');
  const refusals = [
    ['search_graph', { query: 'x', project: 'graph-two' }, /Do not pass "project"/],
    ['search_graph', { project: 'graph-one' }, /Do not pass "project"/],
    ['search_graph', { query: 'x', format: 'tree' }, /"format" of search_graph is not offered/],
    ['search_graph', { limit: 'many' }, /"limit" must be a whole number/],
    ['get_code_snippet', { qualified_name: 5 }, /"qualified_name" must be a text/],
  ];
  for (const [tool, args, why] of refusals) {
    const answer = await callTool(lease, tool, args);
    assert.equal(answer.json.result.isError, true, tool);
    assert.match(textOf(answer), why);
  }
  assert.deepEqual(cbm.calls, []);
});

test('a tool that writes or lists the projects is not offered and not callable, even one CBM has', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('graph-one');
  for (const name of ['index_repository', 'delete_project', 'list_projects', 'manage_adr', 'nothing_at_all', '']) {
    const answer = await callTool(lease, name, { project: 'graph-one', repo_path: '/somewhere' });
    assert.equal(answer.json.result.isError, true, name);
    assert.equal(textOf(answer), `The tool ${name} is not offered.`);
  }
  assert.deepEqual(cbm.calls, []);
});

test('a call whose arguments are missing or not an object is checked as one without', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('g');
  assert.equal((await rpc(lease, 'tools/call', { name: 'search_graph' })).json.result.isError, false);
  assert.equal((await rpc(lease, 'tools/call', { name: 'search_graph', arguments: [1] })).json.result.isError, false);
  assert.deepEqual(
    cbm.calls.map(([, args]) => args),
    [
      { max_output_tokens: 8000, project: 'g' },
      { max_output_tokens: 8000, project: 'g' },
    ],
  );
});

test('without a token, with a wrong one, or after the run ended, a request is refused and CBM is never asked', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('g');
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_graph', arguments: {} } };
  assert.equal((await send(lease.url, { body })).status, 401);
  assert.equal((await send(lease.url, { token: 'x'.repeat(43), body })).status, 401);
  assert.equal((await send(lease.url, { token: 'short', body })).status, 401);
  assert.equal((await send(lease.url, { headers: { Authorization: 'Basic abc' }, body })).status, 401);
  assert.equal((await send(lease.url, { token: lease.token, body })).status, 200);
  lease.revoke();
  assert.equal((await send(lease.url, { token: lease.token, body })).status, 401);
  assert.equal(cbm.calls.length, 1);
  lease.revoke(); // twice is harmless
});

test("a token is dead for the others too: one run's token does not read the graph of another", async () => {
  const { server, cbm } = setup();
  const one = await server.lease('graph-one');
  const two = await server.lease('graph-two');
  one.revoke();
  assert.equal((await callTool(one, 'search_graph', {})).status, 401);
  await callTool(two, 'search_graph', {});
  assert.deepEqual(
    cbm.calls.map(([, args]) => args.project),
    ['graph-two'],
  );
});

test('a page of a browser, a name that leads to the loopback, another path or another method is refused before the token is looked at', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  const port = new URL(lease.url).port;
  const body = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await send(lease.url, { token: lease.token, body, headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await send(lease.url, { token: lease.token, body, headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await send(lease.url, { token: lease.token, body, headers: { Host: `localhost:${port}` } })).status, 200);
  assert.equal((await send(lease.url, { token: lease.token, body, path: '/other' })).status, 404);
  assert.equal((await send(lease.url, { token: lease.token, method: 'GET' })).status, 405);
  assert.equal((await send(lease.url, { token: lease.token, body, headers: { Expect: 'something-else' } })).status, 417);
});

test('a body above a megabyte is refused', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  const big = await send(lease.url, { token: lease.token, body: `{"jsonrpc":"2.0","id":1,"method":"ping","pad":"${'x'.repeat(1024 * 1024 + 10)}"}` });
  assert.equal(big.status, 413);
});

test("CBM's answer is given as its JSON text, and cut when it is longer than 60000 characters", async () => {
  const { server } = setup({ call: (tool) => (tool === 'search_graph' ? 'plain words from CBM' : { text: 'y'.repeat(70_000) }) });
  const lease = await server.lease('g');
  assert.equal(textOf(await callTool(lease, 'search_graph', {})), 'plain words from CBM');
  const long = textOf(await callTool(lease, 'get_code_snippet', { qualified_name: 'a' }));
  assert.equal(long.length < 60_200, true);
  assert.match(long, /\[cut: the answer was longer than 60000 characters; ask for less]$/);
  assert.equal(long.startsWith('{"text":"yyy'), true);
});

test('an answer of CBM that lists every project it has is never passed on: a graph that is gone says only that it is not available', async () => {
  const listing = { error: 'project not found or not indexed', available_projects: ['secret-other-project', 'another-one'] };
  const { server } = setup({ call: () => listing });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'search_graph', { query: 'x' });
  assert.equal(textOf(answer), 'The code graph of this repository is not available now: use Read, Grep and Glob.');
  assert.ok(!answer.text.includes('secret-other-project'));
  const text = setup({ call: () => 'the list is available_projects: a, b' });
  const other = await text.server.lease('g');
  assert.match(textOf(await callTool(other, 'search_graph', {})), /not available now/);
});
