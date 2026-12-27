// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-graph-server.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { str, setup, callTool, textOf, rpc, send } = require('./helpers/factory-graph-server-world');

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

test("a call CBM refuses gets CBM's words back, cut and checked, and is not logged: the run asked wrongly, CBM did not fail", async () => {
  const refusing = Object.assign(new Error('symbol not found. Use search_graph first.'), { code: 'cbm-tool-error' });
  const { server, logs } = setup({
    call: () => {
      throw refusing;
    },
  });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'get_code_snippet', { qualified_name: 'secret-term' });
  assert.equal(answer.json.result.isError, true);
  assert.equal(textOf(answer), 'symbol not found. Use search_graph first.');
  assert.deepEqual(logs, []);
  const listing = setup({
    call: () => {
      throw Object.assign(new Error('not found; available_projects: ["secret-other"]'), { code: 'cbm-tool-error' });
    },
  });
  const text = textOf(await callTool(await listing.server.lease('g'), 'search_graph', {}));
  assert.match(text, /not available now/);
  assert.ok(!text.includes('secret-other'));
});

test('a CBM that fails gives the run an error in words, and the log has the name of the tool and the kind of failure, nothing of the call', async () => {
  const failing = Object.assign(new Error('the query SELECT secret-term failed'), { code: 'cbm-exited' });
  const { server, logs } = setup({
    call: () => {
      throw failing;
    },
  });
  const lease = await server.lease('g');
  const answer = await callTool(lease, 'search_graph', { query: 'secret-term' });
  assert.equal(answer.json.result.isError, true);
  assert.equal(textOf(answer), 'The code graph of this repository is not available now: use Read, Grep and Glob.');
  assert.deepEqual(logs, ['factory: code graph server: search_graph failed (cbm-exited)']);
  const plain = setup({
    call: () => {
      throw new Error('boom');
    },
  });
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
  const { server } = setup({
    request: () => {
      throw new Error('no session');
    },
  });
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
  while (waiting.length < 4)
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  const fifth = await callTool(lease, 'search_graph', {});
  assert.equal(textOf(fifth), 'The code graph is busy: wait and ask again.');
  assert.equal(cbm.calls.length, 4);
  hold = false;
  waiting.forEach((resolve) => resolve({ ok: true }));
  assert.deepEqual(
    (await Promise.all(four)).map((answer) => answer.status),
    [200, 200, 200, 200],
  );
  assert.equal((await callTool(lease, 'search_graph', {})).status, 200, 'room again');
});

test('a run that is stopped while its call is in progress gets no answer, and the call is not waited for', async () => {
  let release;
  const { server, cbm } = setup({
    call: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  const lease = await server.lease('g');
  const pending = callTool(lease, 'search_graph', {});
  while (cbm.calls.length === 0)
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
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
    setTimeout(() => {
      lease.revoke();
      req.end('"id":1,"method":"ping"}');
    }, 30);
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
  http.ServerResponse.prototype.writeHead = function writeHead() {
    throw new Error('the socket broke');
  };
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
