// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of opencode-graph.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeGraph, ensured, LINK, NAME, APP, CHECK_EVERY_MS, SERVER, FIRST_LOAD_MS, fakeService, WATCH_EVERY_MS } = require('./helpers/opencode-graph-world');

// --- Taking it away ---

test("it is removed only when it is certainly ours: added by this run, on the same service, and still not in the user's configuration", async () => {
  // Ours: one DELETE, for the real folder, and the folder is not checked any more.
  const ours = makeGraph();
  await ensured(ours, LINK);
  assert.equal(await ours.graph.remove(LINK), true);
  assert.deepEqual(ours.service.of('DELETE'), [['DELETE', `/api/experimental/mcp/${NAME}`, APP, null]]);
  assert.equal(ours.timers.pending.size, 0);
  ours.service.restart();
  await ours.timers.advance(CHECK_EVERY_MS);
  assert.equal(ours.service.of('PUT').length, 1, 'not added again');
  assert.equal(await ours.graph.remove(APP), false, 'once');
  assert.equal(ours.service.of('DELETE').length, 1);

  // Present, not added: the user's, or another copy's, or an earlier run's.
  const present = makeGraph();
  present.service.configured.set(APP, new Map([[NAME, 'connected']]));
  await present.graph.ensure(APP, SERVER);
  assert.equal(await present.graph.remove(APP), false);

  // Added, then the service restarted: a server of that name now is not ours.
  const restarted = makeGraph();
  await ensured(restarted, APP);
  restarted.service.restart();
  restarted.service.configured.set(APP, new Map([[NAME, 'connected']]));
  assert.equal(await restarted.graph.remove(APP), false);

  // Added, then the user put CBM in their configuration.
  const registered = makeGraph();
  await ensured(registered, APP);
  registered.isRegistered.now = () => true;
  assert.equal(await registered.graph.remove(APP), false);

  // Never added in this folder, or the service is gone, or the app closed.
  const other = makeGraph();
  await ensured(other, APP);
  assert.equal(await other.graph.remove('/Users/demo/web'), false);
  other.service.isUp = false;
  assert.equal(await other.graph.remove(APP), false);
  const closed = makeGraph();
  await ensured(closed, APP);
  closed.graph.close();
  assert.equal(await closed.graph.remove(APP), false);

  for (const made of [present, restarted, registered, other, closed]) {
    assert.deepEqual(made.service.of('DELETE'), []);
    made.graph.close();
  }
});

test('a removal during the check of the folder waits for it, and takes away what it added', async () => {
  const { graph, service, timers } = makeGraph();
  service.statusAfterPut = 'pending';
  const adding = graph.ensure(APP, SERVER);
  await timers.advance(FIRST_LOAD_MS);
  assert.equal(service.of('PUT').length, 1);
  const removing = graph.remove(APP);
  await timers.advance(30_000);
  assert.equal(await removing, true);
  assert.equal(await adding, 'unavailable');
  assert.equal(service.of('DELETE').length, 1);
  assert.equal(timers.pending.size, 0);
});

// --- Never in the way ---

test('OpenCode older than 2.4.1, or without the route (404): unavailable, said once in the log, and asked again only at the next check', async () => {
  const old = makeGraph({ service: fakeService({ version: '2.4.0' }) });
  assert.equal(await old.graph.ensure(APP, SERVER), 'unavailable');
  assert.deepEqual(old.service.requests, [], 'nothing asked of an older service');
  assert.equal(old.log.lines.filter((line) => line.includes('2.4.1')).length, 1);
  await old.timers.advance(CHECK_EVERY_MS);
  assert.equal(old.log.lines.filter((line) => line.includes('2.4.1')).length, 1, 'said once');
  old.graph.close();

  const made = makeGraph();
  const { graph, service, timers, log } = made;
  service.answer = (method, apiPath) => (method === 'PUT' && apiPath.startsWith('/api/experimental/mcp/') ? { status: 404, body: null } : undefined);
  assert.equal(await ensured(made, APP), 'unavailable');
  assert.equal(log.lines.filter((line) => line.includes('2.4.1')).length, 1);
  await timers.advance(WATCH_EVERY_MS * 10);
  assert.equal(service.of('PUT').length, 1, 'not again at once');
  await timers.advance(CHECK_EVERY_MS);
  assert.equal(service.of('PUT').length, 2, 'at the next check');
  assert.equal(log.lines.filter((line) => line.includes('2.4.1')).length, 1, 'said once');
  graph.close();
});

// --- A folder's first load (R84) and a refused PUT ---

test("a folder named for the first time is asked again about 1 s later before a PUT: OpenCode lists a project's own server late", async () => {
  const { graph, service, timers } = makeGraph();
  // OpenCode 2.4.1 on a folder's first load: /api/mcp lists the project's server only after 0.5 s, and /api/config does not name it.
  service.answer = (method, apiPath, directory) => {
    if (method !== 'GET' || apiPath !== '/api/mcp' || timers.now() < 500) return undefined;
    return { status: 200, body: { location: { directory }, data: [{ name: NAME, status: { status: 'connected' }, integrationID: `mcp_${NAME}` }] } };
  };
  const ensured = graph.ensure(APP, SERVER);
  await timers.advance(900);
  assert.deepEqual(service.of('PUT'), [], 'not before it is asked again');
  await timers.advance(200);
  assert.equal(await ensured, 'present');
  assert.deepEqual(service.of('PUT'), [], "the project's own server is never replaced");
  assert.deepEqual(
    service.requests.map(([method, apiPath]) => `${method} ${apiPath}`),
    ['GET /api/mcp', 'GET /api/config', 'GET /api/mcp', 'GET /api/config'],
  );
  graph.close();
});

test('a folder already named in this service is not waited for again; after a restart of the service it is', async () => {
  const made = makeGraph();
  const { graph, service, timers } = made;
  const asked = []; // what was asked, and when
  const { request } = service;
  service.request = (method, apiPath, options) => {
    asked.push([`${method} ${apiPath}`, timers.now()]);
    return request(method, apiPath, options);
  };
  assert.equal(await ensured(made, APP), 'added');
  const CHECK_AND_PUT = ['GET /api/mcp', 'GET /api/config', `PUT /api/experimental/mcp/${NAME}`, 'GET /api/mcp'];
  // The folder was unloaded (same service): the check of 5 minutes asks once, and adds it at once.
  service.runtime.clear();
  asked.length = 0;
  await timers.advance(CHECK_EVERY_MS + WATCH_EVERY_MS);
  assert.deepEqual(
    asked.map(([what]) => what),
    CHECK_AND_PUT,
  );
  assert.equal(new Set(asked.map(([, at]) => at)).size, 1, 'all at the same moment');
  // A new service: the folder is loaded for the first time there, so it is asked again a second later, before the PUT.
  service.restart();
  asked.length = 0;
  await timers.advance(WATCH_EVERY_MS + FIRST_LOAD_MS);
  assert.deepEqual(
    asked.map(([what]) => what),
    ['GET /api/mcp', 'GET /api/config', ...CHECK_AND_PUT],
  );
  assert.equal(asked[2][1] - asked[0][1], FIRST_LOAD_MS);
  graph.close();
});

test('a release or a removal during the wait of a first load leaves no PUT', async () => {
  for (const end of ['release', 'remove', 'close']) {
    const { graph, service, timers } = makeGraph();
    const ensured = graph.ensure(APP, SERVER);
    await timers.advance(300);
    if (end === 'close') graph.close();
    else await Promise.all([graph[end](APP), timers.advance(0)]);
    await timers.advance(2000);
    assert.equal(await ensured, 'unavailable', end);
    assert.deepEqual(service.of('PUT'), [], end);
    assert.equal(timers.pending.size, 0, end);
  }
});

test('a PUT the service refuses with anything but 404 is said once in the log for each service', async () => {
  const { graph, service, timers, log } = makeGraph();
  service.answer = (method, apiPath) => (method === 'PUT' && apiPath.startsWith('/api/experimental/mcp/') ? { status: 500, body: null } : undefined);
  const refused = (line) => line.includes('refused');
  const first = graph.ensure(APP, SERVER);
  await timers.advance(1000);
  assert.equal(await first, 'unavailable');
  assert.deepEqual(log.lines.filter(refused), ["[opencode] OpenCode's service refused the code graph's server (HTTP 500)"]);
  // Asked again (after 2 s, 4 s …): refused again, not said again.
  await timers.advance(20_000);
  assert.ok(service.of('PUT').length > 1);
  assert.equal(log.lines.filter(refused).length, 1);
  const second = graph.ensure('/Users/demo/web', SERVER);
  await timers.advance(1000);
  assert.equal(await second, 'unavailable');
  assert.equal(log.lines.filter(refused).length, 1, 'nor for another folder');
  // Another service: said once more.
  service.restart();
  await timers.advance(WATCH_EVERY_MS + 1000);
  assert.equal(log.lines.filter(refused).length, 2);
  assert.equal(
    log.lines.some((line) => line.includes('2.4.1')),
    false,
    'not said to be too old',
  );
  graph.close();
});
