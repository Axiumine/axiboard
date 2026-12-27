// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph (codebase-memory-mcp, CBM) in OpenCode sessions
// (opencode-graph.js, design 5d): CBM is added to OpenCode's shared service
// for a session's folder when nobody's server has its name there, comes back
// after a restart of the service and every 5 minutes while a session holds the
// folder, and is taken away only when it is certainly this run's own.
// The service is a fake that answers in the shapes the real OpenCode 2.4.1 and
// 2.4.3 gave in the trials (specs/2026-12-02-opencode-trials-report.md):
//   GET /api/mcp     {"location":{"directory":…},"data":[{"name","status":{"status"},"integrationID"}]}
//   GET /api/config  a list of layers, {"type":"document","path",info} or {"type":"directory","path"};
//                    a file's servers in info.mcp.servers, in both of OpenCode's forms
//   PUT and DELETE /api/experimental/mcp/:server  204, no body (the program's own client)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeGraph, APP, NAME, SERVER, LINK, ensured, FIRST_LOAD_MS, WATCH_EVERY_MS, CHECK_EVERY_MS, settle } = require('./helpers/opencode-graph-world');

// --- Never a server of the user's ---

test('never replaces a server: a name that GET /api/mcp lists, connected or not, is present and gets no PUT', async () => {
  for (const status of ['connected', 'failed', 'disabled', 'needs_auth', 'pending']) {
    const { graph, service } = makeGraph();
    service.configured.set(APP, new Map([[NAME, status]]));
    assert.equal(await graph.ensure(APP, SERVER), 'present', status);
    assert.deepEqual(service.of('PUT'), [], status);
    graph.close();
  }
});

test("a server only the folder's configuration names yet (its first load) is present too, with no PUT", async () => {
  const { graph, service } = makeGraph();
  service.configured.set(APP, new Map([[NAME, 'connected']]));
  service.late.add(APP); // /api/mcp lists it only once OpenCode has started it
  assert.equal(await graph.ensure(APP, SERVER), 'present');
  assert.deepEqual(service.of('PUT'), []);
  assert.deepEqual(
    service.requests.map(([method, apiPath, directory]) => [method, apiPath, directory]),
    [
      ['GET', '/api/mcp', APP],
      ['GET', '/api/config', APP],
    ],
  );
  graph.close();
});

test("with CBM in the user's own configuration (registered), nothing names the folder", async () => {
  const asked = [];
  const { graph, service } = makeGraph({
    registered: (folder) => {
      asked.push(folder);
      return true;
    },
  });
  assert.equal(await graph.ensure(LINK, SERVER), 'present');
  assert.deepEqual(asked, [APP], 'its real folder');
  assert.deepEqual(service.requests, []);
  graph.close();
});

test("an error or an answer that is not OpenCode's is unavailable, and gets no PUT", async () => {
  const answers = {
    'an error': { status: 500, body: null },
    'no answer': { status: 0, body: null },
    'not the list': { status: 200, body: { location: { directory: APP } } },
    'a list elsewhere': { status: 200, body: { servers: [] } },
    'not JSON': { status: 200, body: null },
    'data that is not a list': { status: 200, body: { location: { directory: APP }, data: {} } },
  };
  for (const [what, answer] of Object.entries(answers)) {
    const { graph, service } = makeGraph();
    service.answer = (method, apiPath) => (method === 'GET' && apiPath === '/api/mcp' ? answer : undefined);
    assert.equal(await graph.ensure(APP, SERVER), 'unavailable', what);
    assert.deepEqual(service.of('PUT'), [], what);
    graph.close();
  }
  const { graph, service } = makeGraph();
  service.isUp = false;
  assert.equal(await graph.ensure(APP, SERVER), 'unavailable', 'no service');
  assert.deepEqual(service.requests, []);
  assert.equal(await graph.ensure('/Users/demo/gone', SERVER), 'unavailable', 'no folder');
  graph.close();
});

// --- Adding it ---

test("a missing name gets one PUT, with CBM started in the session's folder and its own cache", async () => {
  const made = makeGraph();
  const { graph, service } = made;
  assert.equal(await ensured(made, APP), 'added');
  assert.deepEqual(service.of('PUT'), [
    [
      'PUT',
      `/api/experimental/mcp/${NAME}`,
      APP,
      {
        config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp', '--tool-profile=scout'], cwd: APP },
      },
    ],
  ]);
  assert.equal(JSON.stringify(service.of('PUT')).includes('CBM_CACHE_DIR'), false, 'CBM keeps its own cache');
  assert.deepEqual(SERVER.config, { type: 'local', command: ['/opt/cbm/codebase-memory-mcp', '--tool-profile=scout'] }, "the caller's is not changed");
  graph.close();
});

test('added waits for connected; a server that fails is unavailable; two calls together for one folder, by its real path and a link, make one PUT', async () => {
  const pending = makeGraph();
  pending.service.statusAfterPut = 'pending';
  let result = null;
  pending.graph.ensure(APP, SERVER).then((value) => {
    result = value;
  });
  await pending.timers.advance(FIRST_LOAD_MS + 600);
  assert.equal(result, null, 'not while it is pending');
  pending.service.runtime.get(APP).get(NAME).status = 'connected';
  await pending.timers.advance(600);
  assert.equal(result, 'added');
  pending.graph.close();

  const failing = makeGraph();
  failing.service.statusAfterPut = 'failed';
  const failed = failing.graph.ensure(APP, SERVER);
  await failing.timers.advance(FIRST_LOAD_MS + 1000);
  assert.equal(await failed, 'unavailable');
  assert.equal(failing.service.of('PUT').length, 1);
  failing.graph.close();

  const made = makeGraph();
  const { graph, service } = made;
  const both = await Promise.all([graph.ensure(APP, SERVER), ensured(made, LINK)]);
  assert.deepEqual(both, ['added', 'added']);
  assert.equal(service.of('PUT').length, 1);
  assert.equal(service.of('PUT')[0][2], APP, 'for the real folder');
  assert.deepEqual(await graph.ensure(APP, SERVER), 'present', 'a later call finds it');
  assert.equal(service.of('PUT').length, 1);
  graph.close();
});

// --- While a session is alive ---

test('it comes back while a session holds the folder: after a new id of the service, and at the check every 5 minutes', async () => {
  const made = makeGraph();
  const { graph, service, timers } = made;
  assert.equal(await ensured(made, APP), 'added');
  // A restart: a new id, and the runtime servers are gone. The folder is loaded for the first time in the new service.
  service.restart();
  await timers.advance(WATCH_EVERY_MS + FIRST_LOAD_MS);
  assert.equal(service.of('PUT').length, 2, 'added again to the new service');
  assert.ok(service.runtime.get(APP).has(NAME));
  // The folder was unloaded (same service): the 5-minute check adds it again.
  service.runtime.clear();
  await timers.advance(CHECK_EVERY_MS - FIRST_LOAD_MS - 1);
  assert.equal(service.of('PUT').length, 2, 'not before 5 minutes');
  await timers.advance(WATCH_EVERY_MS);
  assert.equal(service.of('PUT').length, 3);
  // A user's server of that name in the meantime: left alone.
  service.restart();
  service.configured.set(APP, new Map([[NAME, 'connected']]));
  await timers.advance(WATCH_EVERY_MS);
  assert.equal(service.of('PUT').length, 3);
  assert.deepEqual(service.of('DELETE'), []);
  graph.close();
});

test('after the release of the last session, or close, no timer is left, nothing more is asked, and neither removes anything', async () => {
  const made = makeGraph();
  const { graph, service, timers } = made;
  await ensured(made, APP);
  await graph.ensure(LINK, SERVER); // a second session in the same folder
  graph.release(APP);
  assert.ok(timers.pending.size > 0, 'one session still holds it');
  graph.release(LINK);
  assert.equal(timers.pending.size, 0);
  const asked = service.requests.length;
  service.restart();
  await timers.advance(CHECK_EVERY_MS * 2);
  assert.equal(service.requests.length, asked);
  assert.deepEqual(service.of('DELETE'), []);

  const closing = makeGraph();
  await ensured(closing, APP);
  await ensured(closing, '/Users/demo/web');
  closing.graph.close();
  assert.equal(closing.timers.pending.size, 0);
  const before = closing.service.requests.length;
  closing.service.restart();
  await closing.timers.advance(CHECK_EVERY_MS * 2);
  assert.equal(closing.service.requests.length, before);
  assert.equal(await closing.graph.ensure(APP, SERVER), 'unavailable', 'nothing after close');
  assert.equal(closing.service.requests.length, before);
  assert.deepEqual(closing.service.of('DELETE'), []);

  // A release while the check is still waiting for the service: no PUT after it.
  const slow = makeGraph();
  let answerMcp = null;
  slow.service.answer = (method, apiPath) =>
    method === 'GET' && apiPath === '/api/mcp' && !answerMcp
      ? new Promise((resolve) => {
          answerMcp = resolve;
        })
      : undefined;
  const late = slow.graph.ensure(APP, SERVER);
  await settle();
  slow.graph.release(APP);
  answerMcp({ status: 200, body: { location: { directory: APP }, data: [] } });
  assert.equal(await late, 'unavailable');
  assert.deepEqual(slow.service.of('PUT'), []);
  assert.equal(slow.timers.pending.size, 0);
});
