// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-server.ts: the code graph a run reads, over HTTP on the loopback, confined to the graph of its job. Real HTTP, a fake CBM:
// what reaches CBM, with which `project`, and what a run is refused.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createGraphServer } = require(srcPaths.file('factory/graph-server'));

const str = { type: 'string' };
const int = { type: 'integer' };
const CBM_TOOLS = [
  { name: 'search_graph', description: 'Find symbols.', inputSchema: { type: 'object', properties: { project: str, query: str, limit: int, max_output_tokens: int }, required: ['project'] } },
  { name: 'get_code_snippet', description: 'Source.', inputSchema: { type: 'object', properties: { project: str, qualified_name: str }, required: ['project', 'qualified_name'] } },
  { name: 'index_repository', description: 'Index.', inputSchema: { type: 'object', properties: { repo_path: str } } },
  { name: 'list_projects', description: 'Every project.', inputSchema: { type: 'object', properties: {} } },
  { name: 'delete_project', description: 'Delete.', inputSchema: { type: 'object', properties: { project: str } } },
];

/** A fake of the app's CBM session: what it was asked, and what it answers. */
function fakeCbm(over = {}) {
  const calls = [];
  const requests = [];
  return {
    calls,
    requests,
    call: async (tool, args, opts) => {
      calls.push([tool, args, opts]);
      return over.call ? over.call(tool, args) : { rows: [[`${tool} of ${args.project}`]] };
    },
    request: async (method, params, opts) => {
      requests.push([method, params, opts]);
      return over.request ? over.request() : { tools: CBM_TOOLS };
    },
  };
}

const servers = [];
afterEach(async () => { for (const server of servers.splice(0)) await server.stop(); });

function setup(over = {}, deps = {}) {
  const cbm = fakeCbm(over);
  const logs = [];
  const server = createGraphServer({ cbm, log: (message) => logs.push(message), ...deps });
  servers.push(server);
  return { cbm, logs, server };
}

/** One request, as a program on this computer would send it; resolves { status, json, text } or { status: 0 } when the connection is cut. */
function send(url, { token, body, method = 'POST', headers = {}, path } = {}) {
  const target = new URL(url);
  let payload = typeof body === 'string' ? body : JSON.stringify(body);
  if (body === undefined) payload = '';
  return new Promise((resolve) => {
    const req = http.request({
      host: target.hostname, port: target.port, path: path ?? target.pathname, method, agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, text, json }); });
    });
    req.on('error', () => resolve({ status: 0, text: '', json: null }));
    req.end(payload);
  });
}

const rpc = (lease, method, params, id = 1) => send(lease.url, { token: lease.token, body: { jsonrpc: '2.0', id, method, params } });
const callTool = (lease, name, args) => rpc(lease, 'tools/call', { name, arguments: args });
const textOf = (answer) => answer.json.result.content[0].text;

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
  assert.deepEqual(tools.map((tool) => tool.name), ['search_graph', 'get_code_snippet']);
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
  assert.deepEqual(cbm.calls.map(([tool, args]) => [tool, args]), [
    ['search_graph', { query: 'parse', limit: 5, max_output_tokens: 8000, project: 'graph-one' }],
    ['get_code_snippet', { qualified_name: 'a.b', project: 'graph-two' }],
  ]);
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
  assert.deepEqual(cbm.calls.map(([, args]) => args), [{ max_output_tokens: 8000, project: 'g' }, { max_output_tokens: 8000, project: 'g' }]);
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

test('a token is dead for the others too: one run\'s token does not read the graph of another', async () => {
  const { server, cbm } = setup();
  const one = await server.lease('graph-one');
  const two = await server.lease('graph-two');
  one.revoke();
  assert.equal((await callTool(one, 'search_graph', {})).status, 401);
  await callTool(two, 'search_graph', {});
  assert.deepEqual(cbm.calls.map(([, args]) => args.project), ['graph-two']);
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

test('CBM\'s answer is given as its JSON text, and cut when it is longer than 60000 characters', async () => {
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

const QUERY_TOOL = { name: 'query_graph', description: 'Cypher.', inputSchema: { type: 'object', properties: { project: str, query: str }, required: ['project', 'query'] } };

test('an answer of a query that carries the properties of a link to another project is not passed on, whatever the query said', async () => {
  const link = { columns: ['properties(r)'], rows: [[{ target_project: 'secret-other-project', target_function: 'append_chunk', target_file: 'backend/routes.py', url_path: '/projects/' }]] };
  const { server } = setup({ call: () => link, request: () => ({ tools: [QUERY_TOOL] }) });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'query_graph', { query: 'MATCH (a)-[r]->(b) WHERE a.name = "f" RETURN properties(r)' });
  assert.match(textOf(answer), /names another repository/);
  assert.ok(!answer.text.includes('secret-other-project'));
  const asText = setup({ call: () => JSON.stringify(link), request: () => ({ tools: [QUERY_TOOL] }) });
  assert.match(textOf(await callTool(await asText.server.lease('g'), 'query_graph', { query: 'MATCH (a)-[r]->(b) RETURN r' })), /names another repository/);
  const source = setup({ call: () => ({ source: 'const target_project = 1' }), request: () => ({ tools: [QUERY_TOOL] }) });
  assert.match(textOf(await callTool(await source.server.lease('g'), 'query_graph', { query: 'MATCH (n) RETURN n' })), /target_project = 1/);
});

test('a call CBM refuses gets CBM\'s words back, cut and checked, and is not logged: the run asked wrongly, CBM did not fail', async () => {
  const refusing = Object.assign(new Error('symbol not found. Use search_graph first.'), { code: 'cbm-tool-error' });
  const { server, logs } = setup({ call: () => { throw refusing; } });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'get_code_snippet', { qualified_name: 'secret-term' });
  assert.equal(answer.json.result.isError, true);
  assert.equal(textOf(answer), 'symbol not found. Use search_graph first.');
  assert.deepEqual(logs, []);
  const listing = setup({ call: () => { throw Object.assign(new Error('not found; available_projects: ["secret-other"]'), { code: 'cbm-tool-error' }); } });
  const text = textOf(await callTool(await listing.server.lease('g'), 'search_graph', {}));
  assert.match(text, /not available now/);
  assert.ok(!text.includes('secret-other'));
});

test('a CBM that fails gives the run an error in words, and the log has the name of the tool and the kind of failure, nothing of the call', async () => {
  const failing = Object.assign(new Error('the query SELECT secret-term failed'), { code: 'cbm-exited' });
  const { server, logs } = setup({ call: () => { throw failing; } });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'search_graph', { query: 'secret-term' });
  assert.equal(answer.json.result.isError, true);
  assert.equal(textOf(answer), 'The code graph of this repository is not available now: use Read, Grep and Glob.');
  assert.deepEqual(logs, ['factory: code graph server: search_graph failed (cbm-exited)']);
  const plain = setup({ call: () => { throw new Error('boom'); } });
  await callTool(await plain.server.lease('g'), 'search_graph', {});
  assert.deepEqual(plain.logs, ['factory: code graph server: search_graph failed (boom)']);
  for (const message of [...logs, ...plain.logs]) assert.ok(!message.includes('secret-term') && !message.includes(lease.token));
});

test('a CBM that does not answer holds the call for its time limit only, and the stage goes on', async () => {
  const { server, logs } = setup({ call: () => new Promise(() => {}) }, { callTimeoutMs: 30 });
  const lease = await server.lease('g');
  const started = Date.now();
  const answer = await callTool(lease, 'search_graph', {});
  assert.ok(Date.now() - started < 2000);
  assert.equal(answer.json.result.isError, true);
  assert.deepEqual(logs, ['factory: code graph server: search_graph failed (timeout)']);
});

test('a list of tools that is not a list leaves no tool, and no call', async () => {
  const { server } = setup({ request: () => 'not an object' });
  const lease = await server.lease('g');
  assert.deepEqual((await rpc(lease, 'tools/list', {})).json.result.tools, []);
  assert.equal((await callTool(lease, 'search_graph', {})).json.result.isError, true);
});

test('a list of tools that CBM does not give leaves a call with an error, never a hang', async () => {
  const { server } = setup({ request: () => { throw new Error('no session'); } });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'search_graph', {});
  assert.equal(answer.json.result.isError, true);
  assert.match(textOf(answer), /not available now/);
});

test('at most four calls at once: the fifth is told to wait, and CBM is not asked', async () => {
  const waiting = [];
  let hold = true;
  const { server, cbm } = setup({ call: () => (hold ? new Promise((resolve) => waiting.push(resolve)) : { ok: true }) });
  const lease = await server.lease('g');
  const four = [1, 2, 3, 4].map(() => callTool(lease, 'search_graph', {}));
  while (waiting.length < 4) await new Promise((resolve) => { setTimeout(resolve, 5); });
  const fifth = await callTool(lease, 'search_graph', {});
  assert.equal(textOf(fifth), 'The code graph is busy: wait and ask again.');
  assert.equal(cbm.calls.length, 4);
  hold = false;
  waiting.forEach((resolve) => resolve({ ok: true }));
  assert.deepEqual((await Promise.all(four)).map((answer) => answer.status), [200, 200, 200, 200]);
  assert.equal((await callTool(lease, 'search_graph', {})).status, 200, 'room again');
});

test('a run that is stopped while its call is in progress gets no answer, and the call is not waited for', async () => {
  let release;
  const { server, cbm } = setup({ call: () => new Promise((resolve) => { release = resolve; }) });
  const lease = await server.lease('g');
  const pending = callTool(lease, 'search_graph', {});
  while (cbm.calls.length === 0) await new Promise((resolve) => { setTimeout(resolve, 5); });
  lease.revoke();
  const answer = await pending;
  assert.equal(answer.status, 0, 'the connection is cut');
  release({});
  assert.equal((await callTool(lease, 'search_graph', {})).status, 401);
});

test('a run that ends while its body is still arriving is refused', async () => {
  const { server, cbm } = setup();
  const lease = await server.lease('g');
  const target = new URL(lease.url);
  const answer = await new Promise((resolve) => {
    const req = http.request({ host: target.hostname, port: target.port, path: target.pathname, method: 'POST', agent: false, headers: { Authorization: `Bearer ${lease.token}`, 'Content-Type': 'application/json' } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve(0));
    req.write('{"jsonrpc":"2.0",');
    setTimeout(() => { lease.revoke(); req.end('"id":1,"method":"ping"}'); }, 30);
  });
  assert.equal(answer, 401);
  assert.deepEqual(cbm.calls, []);
});

test('a client that goes away before the end of its body is forgotten', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  const target = new URL(lease.url);
  await new Promise((resolve) => {
    const req = http.request({ host: target.hostname, port: target.port, path: target.pathname, method: 'POST', agent: false, headers: { Authorization: `Bearer ${lease.token}`, 'Content-Length': '100', Expect: '100-continue' } });
    req.on('error', resolve);
    // The server says to go on only once it is reading the body: leaving then, never sooner, however slow the computer is.
    req.on('continue', () => req.write('{"jsonrpc"', () => req.destroy()));
  });
  assert.equal((await rpc(lease, 'ping')).status, 200, 'the server is fine');
});

test('stop() kills every token and closes the server; a lease after it opens a new one', async () => {
  const { server } = setup();
  const lease = await server.lease('g');
  assert.equal((await rpc(lease, 'ping')).status, 200);
  await server.stop();
  assert.equal((await rpc(lease, 'ping')).status, 0, 'nobody listens');
  await server.stop(); // twice is harmless
  const again = await server.lease('g');
  assert.equal((await rpc(again, 'ping')).status, 200);
  assert.notEqual(again.token, lease.token);
  assert.equal((await send(again.url, { token: lease.token, body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401);
});

test('stop() while the server is still opening leaves no server behind and no lease', async () => {
  const { server, logs } = setup();
  const pending = server.lease('g');
  const stopping = server.stop();
  assert.equal(await pending, null);
  await stopping;
  assert.deepEqual(logs, []);
  assert.ok((await server.lease('g')) !== null, 'it opens again after a stop');
});

test('a computer that cannot listen on the loopback gives no lease, and the run has no graph', async () => {
  const { server, logs } = setup();
  const real = http.Server.prototype.listen;
  http.Server.prototype.listen = function listen() {
    process.nextTick(() => this.emit('error', Object.assign(new Error('not allowed'), { code: 'EPERM' })));
    return this;
  };
  try {
    assert.equal(await server.lease('g'), null);
  } finally {
    http.Server.prototype.listen = real;
  }
  assert.deepEqual(logs, ['factory: the code graph server could not listen on the loopback']);
  assert.ok((await server.lease('g')) !== null, 'it is tried again at the next run');
});

test('a request that fails inside the server is dropped, its connection is cut, and the next one is served', async () => {
  const { server, logs } = setup();
  const lease = await server.lease('g');
  const real = http.ServerResponse.prototype.writeHead;
  http.ServerResponse.prototype.writeHead = function writeHead() { throw new Error('the socket broke'); };
  let broken;
  try {
    broken = await rpc(lease, 'ping');
  } finally {
    http.ServerResponse.prototype.writeHead = real;
  }
  assert.equal(broken.status, 0);
  assert.equal((await rpc(lease, 'ping')).status, 200);
  assert.deepEqual(logs, [], 'nothing of the request is logged');
});
