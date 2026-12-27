// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createMcpHttpServer } = require(srcPaths.file('session-control-mcp'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));

const PING = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });

const ping = (port) =>
  fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: { Authorization: 'Bearer token-1', 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: PING,
    signal: AbortSignal.timeout(4000),
  });

test('a request that fails once its answer has begun is cut off, and logged because its token was accepted', async (t) => {
  const entries = [];
  const log = { error: (...args) => entries.push(args), warn() {}, info() {}, debug() {} };
  const control = { tools: () => TOOLS, checkCaller: (id) => ({ ok: true, callerId: id }), call: async () => ({ ok: true, value: [] }) };
  const server = createMcpHttpServer({ control, tokens: { resolve: (token) => (token === 'token-1' ? 'session-1' : null) }, log, appVersion: '1.2.3' });
  const port = await server.start(0);
  t.after(() => server.stop());
  const cause = new Error('socket hung up');
  mock.method(
    http.ServerResponse.prototype,
    'end',
    () => {
      throw cause;
    },
    { times: 1 },
  );
  await assert.rejects(async () => (await ping(port)).text());
  assert.deepEqual(
    entries.map((entry) => entry.at(-1)),
    [cause],
  );
  assert.equal((await ping(port)).status, 200, 'the server goes on');
});
