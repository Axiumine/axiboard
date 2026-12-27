// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph in OpenCode sessions where its other tests do not go: a configuration that cannot be read, an
// OpenCode that answers oddly while the graph connects, a check that fires after its folder is gone, and a
// release or removal of a folder nobody holds.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeGraph, FIRST_LOAD_MS } = require(srcPaths.file('opencode-graph'));

const APP = '/work/app';
const NAME = 'codebase-memory-mcp';
const SERVER = { name: NAME, config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp'] } };
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  return {
    pending,
    now: () => now,
    setTimeout(fn, ms) {
      const timer = { at: now + ms, fn };
      pending.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      pending.delete(timer);
    },
    async advance(ms) {
      await settle();
      const end = now + ms;
      for (;;) {
        const [next] = [...pending].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        pending.delete(next);
        now = next.at;
        next.fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

/** OpenCode's service with nothing configured; `answers` replace the reply to one "METHOD /path". */
function fakeService(answers = {}) {
  const service = {
    requests: [],
    async discover() {
      return { ok: true, id: 'svc-1', version: '2.4.3', url: 'http://127.0.0.1:4096' };
    },
    async request(method, apiPath) {
      service.requests.push(`${method} ${apiPath}`);
      const own = answers[`${method} ${apiPath}`]?.();
      if (own) return own;
      if (method === 'GET') return { status: 200, body: apiPath === '/api/mcp' ? { data: [] } : [] };
      return { status: 204, body: null };
    },
  };
  return service;
}

function makeGraph({ service = fakeService(), registered = () => false } = {}) {
  const timers = fakeTimers();
  const log = { info() {}, warn() {} };
  const graph = createOpencodeGraph({
    service,
    timers,
    log,
    registered,
    realpath: (folder) => {
      if (folder.includes('gone')) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return folder;
    },
  });
  return { graph, service, timers };
}

test('a configuration that cannot be read cannot say that the graph is missing: the folder is left alone', async () => {
  const { graph, service } = makeGraph({
    registered: () => {
      throw new Error('unreadable');
    },
  });
  assert.equal(await graph.ensure(APP, SERVER), 'present');
  assert.deepEqual(service.requests, []);
  graph.close();
});

test('odd answers while the server connects are waited out until OpenCode says it is connected', async () => {
  let added = false;
  const polls = [
    { status: 503, body: null },
    { status: 200, body: null },
    { status: 200, body: { data: 'nope' } },
    { status: 200, body: { data: [null, { name: 'other', status: { status: 'connected' } }, { name: NAME }] } },
    { status: 200, body: { data: [{ name: NAME, status: { status: 'connected' } }] } },
  ];
  const service = fakeService({
    'PUT /api/experimental/mcp/codebase-memory-mcp': () => {
      added = true;
      return { status: 204, body: null };
    },
    'GET /api/mcp': () => (added ? polls.shift() : undefined),
  });
  const { graph, timers } = makeGraph({ service });
  const result = graph.ensure(APP, SERVER);
  await timers.advance(FIRST_LOAD_MS + 900);
  assert.equal(await result, 'added');
  assert.equal(polls.length, 0, 'every answer was asked for');
  graph.close();
});

test('a check that fires after the folder was released or the app closed asks nothing and sets no timer', async () => {
  for (const stop of [(graph) => graph.release(APP), (graph) => graph.close()]) {
    const { graph, service, timers } = makeGraph({ registered: () => true });
    assert.equal(await graph.ensure(APP, SERVER), 'present');
    const [check] = [...timers.pending];
    stop(graph);
    assert.equal(timers.pending.size, 0);
    await check.fn();
    assert.equal(timers.pending.size, 0);
    assert.deepEqual(service.requests, []);
  }
});

test('a release of a folder nobody holds changes nothing', async () => {
  const { graph, timers } = makeGraph({ registered: () => true });
  await graph.ensure(APP, SERVER);
  graph.release('/work/other');
  graph.release('/work/gone');
  assert.equal(timers.pending.size, 1, 'the folder that is held is still watched');
  graph.close();
});

test('a folder that is gone is removed under its own name, and nothing was added there', async () => {
  const { graph, service } = makeGraph();
  assert.equal(await graph.remove('/work/gone'), false);
  assert.deepEqual(service.requests, []);
});

test('the graph is taken away when OpenCode answers 200 as well as 204, and kept when it refuses', async () => {
  for (const [status, expected] of [
    [200, true],
    [500, false],
  ]) {
    let added = false;
    const service = fakeService({
      'PUT /api/experimental/mcp/codebase-memory-mcp': () => {
        added = true;
        return { status: 204, body: null };
      },
      'GET /api/mcp': () => (added ? { status: 200, body: { data: [{ name: NAME, status: { status: 'failed' } }] } } : undefined),
      'DELETE /api/experimental/mcp/codebase-memory-mcp': () => ({ status, body: null }),
    });
    const { graph, timers } = makeGraph({ service });
    const result = graph.ensure(APP, SERVER);
    await timers.advance(FIRST_LOAD_MS + 100);
    assert.equal(await result, 'unavailable', 'it was added, and it did not start');
    assert.equal(await graph.remove(APP), expected);
    graph.close();
  }
});
