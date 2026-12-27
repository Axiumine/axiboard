// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools with a real OpenCode (design 5b; client-mcp report,
// "Tests to write", point 10), and what the app asks its service about a
// session: its state, its stop and its model and effort (design 5c). Off unless asked:
//   AXIBOARD_TEST_OPENCODE=1 node --test test/opencode-real.test.js
// Run it in a throwaway Linux container without network (--network none),
// never on a computer that has the user's OpenCode data: OpenCode 2 can
// convert a database it finds.
//
// What it needs:
//   - OpenCode 2.4.1 or newer: $OPENCODE_BIN (an absolute path), or else the
//     first `opencode` on PATH;
//   - `script` (util-linux), which gives each TUI a terminal; the tests of the
//     TUI are skipped without it;
//   - /bin/sh, Node 22 or newer, and the app's node_modules (`ws`);
//   - AXIBOARD_TEST_OPENCODE_SLOW=1 adds a call of 590 s (about 10 minutes);
//   - OpenCode's own component for shell commands, opencode-pty, working: the
//     tests of states and stops run a command and fail at once, saying so,
//     when OpenCode falls back to spawning the command itself.
//
// What it changes: only one temporary folder that it creates (under $TMPDIR),
// with HOME, the XDG folders, the app's data folder and a Git repository in
// it. Every OpenCode process gets that HOME and those XDG folders, a minimal
// environment, and a fake model on 127.0.0.1 as its only provider. At the end
// it stops the service and every process it started, and removes the folder.
// $OPENCODE_TEST_PORT, if set, is the service's port.
//
// The app's side is the real one: opencode-tools.js with the service, the
// host, the caller, the sessions, the launch script and the code graph, over a
// fake control core that answers every tool with the id of the session that
// called it. In place of codebase-memory-mcp, a small stdio MCP server
// (fakeGraphServer) records where it starts and each call.
const srcPaths = require('../testing/paths');
const { skip, skipTui, sleep, until, startFakeModel, isolate, fakeGraphServer, listedIn, appSide, startTui, endTui, serviceOf, startService, recordsIn, assertPtyWorks, callsOf } = require('./helpers/opencode-real-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');

// --- The tests ---

test('the service is found and checked, has the route, and the app never starts it', { skip, timeout: 120_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  const { createOpencodeService } = require(srcPaths.file('opencode-service'));
  const service = createOpencodeService({ stateHome: world.at('state'), log: { info() {} } });
  assert.deepEqual(await service.discover(), { ok: false, reason: 'missing' }, 'nothing until the session shell starts it');
  // "opencode v2.4.1": the registration has the number alone.
  const version = world.said(['--version']).split(/\s+/).at(-1).replace(/^v/, '');
  assert.equal(world.said(['service', 'get', 'disabled']), 'false');
  assert.equal(world.opencode(['service', 'start']).status, 0);
  const found = await until(async () => {
    const answer = await service.discover();
    return answer.ok && answer;
  }, 'the service');
  assert.equal(found.version, version);
  assert.equal(await service.supportsClientMcp(), 'yes');
  const registration = world.at('state', 'opencode', 'service.json');
  assert.equal(fs.statSync(registration).mode & 0o777, 0o600);
});

test('a first turn through the launch script, in two TUIs of one folder: each call is its own session, with the instructions', { skip: skipTui, timeout: 180_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  const name = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  model.serverName = name;
  const app = appSide(world);
  t.after(() => app.tools.close());
  const first = startTui(world, app, { key: 'window-1' });
  const second = startTui(world, app, { key: 'window-2' });
  await until(() => callsOf(app, 'window-1').length && callsOf(app, 'window-2').length, 'a call from each session', 90_000);
  // Each call was made as its own session, before OpenCode had a row for it (the keys are the temporary ones).
  assert.deepEqual(
    callsOf(app, 'window-1').map((call) => call.name),
    ['list_sessions'],
  );
  assert.deepEqual(
    callsOf(app, 'window-2').map((call) => call.name),
    ['list_sessions'],
  );
  const { INSTRUCTIONS } = require(srcPaths.file('session-control-tools'));
  for (const launch of [first, second]) {
    const own = model.requests.filter((request) => request.sessionId === launch.launchId);
    assert.ok(own.length > 0, `requests of ${launch.launchId}`);
    const firstRequest = JSON.stringify(own[0].body);
    assert.ok(firstRequest.includes(INSTRUCTIONS.split('\n')[0].slice(0, 60)), 'the instructions are in the first request');
    assert.ok(firstRequest.includes(name), 'and so are the tools, under their name');
  }
  assert.deepEqual(
    app.log.lines.filter((line) => line.startsWith('error')),
    [],
  );
  assert.deepEqual([...app.texts].sort(), [first.launchId, second.launchId].sort(), 'both texts are recorded');
});

test('a subagent acts as its main session', { skip: skipTui, timeout: 180_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  const app = appSide(world);
  t.after(() => app.tools.close());
  const opencodeHarness = require(srcPaths.file('harnesses')).getHarness('opencode');
  const main = startTui(world, app, { key: 'main' });
  model.plans.set(main.launchId, 'subagent');
  await until(() => callsOf(app, 'main').length, 'a call from the subagent', 120_000);
  const children = model.requests.map((request) => request.sessionId).filter((id) => id && id !== main.launchId);
  assert.ok(children.length > 0, 'a subagent made requests');
  assert.equal(opencodeHarness.parentSessionId(children[0]), main.launchId);
  assert.equal(
    app.calls.every((call) => call.callerId === 'main'),
    true,
  );
});

test('after the service restarts, the folder is connected again and a new session has the tools in its first turn', { skip: skipTui, timeout: 240_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  const app = appSide(world);
  t.after(() => app.tools.close());
  startTui(world, app, { key: 'before' });
  await until(() => callsOf(app, 'before').length, 'a call before the restart', 90_000);
  assert.equal(world.opencode(['service', 'restart'], 30_000).status, 0);
  startTui(world, app, { key: 'after' });
  await until(() => callsOf(app, 'after').length, 'a call after the restart', 120_000);
});

test(
  'a call may last 590 s: OpenCode cuts at 600 s, and the tools wait 570 s at most',
  {
    skip: skipTui || (process.env.AXIBOARD_TEST_OPENCODE_SLOW !== '1' && 'set AXIBOARD_TEST_OPENCODE_SLOW=1 for the 10-minute call'),
    timeout: 900_000,
  },
  async (t) => {
    const model = await startFakeModel(t);
    const world = isolate(t, model.port);
    model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
    const app = appSide(world, { waitMs: 590_000 });
    t.after(() => app.tools.close());
    const long = startTui(world, app, { key: 'long' });
    model.plans.set(long.launchId, 'wait');
    await until(() => callsOf(app, 'long').length, 'the long call', 120_000);
    const started = Date.now();
    await until(() => model.requests.some((request) => request.sessionId === long.launchId && request.body.messages?.at(-1)?.role === 'tool'), 'its result', 700_000);
    assert.ok(Date.now() - started >= 580_000);
    const result = JSON.stringify(
      model.requests
        .filter((request) => request.sessionId === long.launchId)
        .at(-1)
        .body.messages.at(-1),
    );
    assert.ok(result.includes('wait_for_sessions'), result.slice(0, 500));
  },
);

// --- States, stops, model and effort (design 5c) ---

test("states: each TUI's own records are its session's, and the service sees a question one waits for", { skip: skipTui, timeout: 240_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  const app = appSide(world);
  t.after(() => app.tools.close());
  await startService(world);
  const quiet = startTui(world, app, { key: 'quiet' });
  model.plans.set(quiet.launchId, 'text');
  // Created but not prompted yet, a session is idle for the service: its turn first.
  await until(() => model.requests.some((request) => request.sessionId === quiet.launchId && request.body.tools?.length), 'its first turn');
  await until(async () => (await app.tools.state('quiet')) === 'idle', 'the first one done');
  // The second asks the user a question: it waits for the answer.
  const asking = startTui(world, app, { key: 'asking' });
  model.plans.set(asking.launchId, 'question');
  await until(async () => (await app.tools.state('asking')) === 'waiting', 'a question is asked', 120_000);
  assert.equal(await app.tools.state('quiet'), 'idle', "another session's question is not this one's");
  // What the first TUI showed meanwhile: whatever its summary said, none of its own records said it worked or waited.
  const { isOwnStatusReport } = require(srcPaths.file('cli-state'));
  const own = recordsIn(quiet.output.text).filter((report) => isOwnStatusReport(report, quiet.launchId));
  assert.equal(
    own.some((report) => report.state === 'attention'),
    false,
    JSON.stringify(own),
  );
  t.diagnostic(`the first TUI's records: ${JSON.stringify(recordsIn(quiet.output.text).map(({ state, id }) => [state, id]))}`);
  assert.equal(
    recordsIn(asking.output.text).some((report) => report.id === asking.launchId && report.state === 'attention'),
    true,
    'the second says it waits, with its id',
  );
  endTui(world, app, asking);
});

test('stop: a session and its subagent, which runs a command through opencode-pty, are stopped, and nothing is deleted', { skip: skipTui, timeout: 240_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  const app = appSide(world);
  t.after(() => app.tools.close());
  const service = await startService(world);
  // Every permission approved by the open TUI (--auto), so the subagent's command runs.
  const main = startTui(world, app, { key: 'main', options: { dangerouslySkipPermissions: true } });
  model.plans.set(main.launchId, 'subagent');
  model.otherPlan = 'shell';
  const opencodeHarness = require(srcPaths.file('harnesses')).getHarness('opencode');
  const active = async () => Object.keys((await service.request('GET', '/api/session/active')).body?.data ?? {});
  const childId = await until(async () => (await active()).find((id) => id !== main.launchId && opencodeHarness.parentSessionId(id) === main.launchId), 'the subagent runs its command', 120_000);
  // Woken by its subagent's result, the main session must not start another one: OpenCode cannot stop that by interrupts.
  model.plans.set(main.launchId, 'text');
  // Its model request comes only once the command has ended: the command itself is looked for.
  await until(
    () =>
      spawnSync('ps', ['-eo', 'args'], { encoding: 'utf8' })
        .stdout.split('\n')
        .some((line) => line.trim() === model.command),
    'its command runs',
  );
  await sleep(2000);
  assertPtyWorks(world);
  const stopped = await app.tools.stop('main', main.session);
  assert.equal(stopped.stopped, true, JSON.stringify(stopped));
  assert.ok(stopped.automations === 'not checked' || Number.isInteger(stopped.automations), JSON.stringify(stopped));
  const left = await active();
  assert.equal(left.includes(main.launchId) || left.includes(childId), false, `still active: ${left}`);
  for (const id of [main.launchId, childId]) assert.equal((await service.request('GET', `/api/session/${id}`)).status, 200, `${id} is still there`);
  const sleeping = spawnSync('ps', ['-eo', 'args'], { encoding: 'utf8' })
    .stdout.split('\n')
    .filter((line) => line.trim() === model.command);
  t.diagnostic(`the subagent's command after the stop: ${sleeping.length ? 'still running' : 'gone'}`);
  endTui(world, app, main);
});

test('model and effort: a new session gets them in its one POST, a resumed one before its TUI opens, and wrong names are refused', { skip: skipTui, timeout: 240_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  model.serverName = require(srcPaths.file('opencode-tools')).serverName(world.at('app-data'), world.env.HOME);
  const app = appSide(world);
  t.after(() => app.tools.close());
  const service = await startService(world);
  const folder = world.at('repo');
  const opencodeHarness = require(srcPaths.file('harnesses')).getHarness('opencode');
  const check = (options, more = {}) => app.tools.checkChoice({ launchId: opencodeHarness.newSessionId(), projectPath: folder, isNew: true, options, shell: '/bin/sh', ...more });
  assert.deepEqual(await check({ opencodeModel: 'fake/nope' }), { error: 'OpenCode has no model named "fake/nope" for this folder. Available: fake/fake, fake/fake2.' });
  const wrongEffort = await check({ opencodeModel: 'fake/fake2', opencodeEffort: 'nope' });
  assert.match(wrongEffort.error, /^The model "fake\/fake2" has no effort named "nope"\. Available: (quick, deep|deep, quick)\.$/);
  // A new session: checked before its start, then created with them.
  const options = { opencodeModel: 'fake/fake2', opencodeEffort: 'deep' };
  const launchId = opencodeHarness.newSessionId();
  const choice = await check(options, { launchId });
  assert.deepEqual(choice, { model: 'fake/fake2', variant: 'deep', isChecked: true });
  const created = startTui(world, app, { key: 'new', options, launchId, choice });
  model.plans.set(launchId, 'text');
  assert.deepEqual(await created.prepared, { ok: true });
  await until(() => model.requests.some((request) => request.sessionId === launchId), 'its first request', 90_000);
  assert.equal(model.requests.find((request) => request.sessionId === launchId).body.model, 'fake2');
  const info = async (id) => (await service.request('GET', `/api/session/${id}`)).body?.data?.model;
  assert.deepEqual(await info(launchId), { providerID: 'fake', id: 'fake2', variant: 'deep' });
  await until(async () => (await app.tools.state('new')) === 'idle', 'its turn is over');
  endTui(world, app, created);
  // Resumed with an effort alone: its own model, set before the TUI opens.
  const resumeChoice = await check({ opencodeEffort: 'quick' }, { launchId, isNew: false });
  assert.deepEqual(resumeChoice, { model: 'fake/fake2', variant: 'quick', isChecked: true });
  const resumed = startTui(world, app, { key: launchId, options: { opencodeEffort: 'quick' }, launchId, isNew: false, choice: resumeChoice });
  assert.deepEqual(await resumed.prepared, { ok: true });
  assert.deepEqual(await info(launchId), { providerID: 'fake', id: 'fake2', variant: 'quick' });
  endTui(world, app, resumed);
  // While it works, its model is not changed.
  const busy = startTui(world, app, { key: 'busy', options: { dangerouslySkipPermissions: true } });
  model.plans.set(busy.launchId, 'shell');
  await until(async () => (await app.tools.state('busy')) === 'working', 'it works', 120_000);
  assert.deepEqual(await check({ opencodeModel: 'fake/fake2' }, { launchId: busy.launchId, isNew: false }), { error: 'Axiboard could not set the model for this OpenCode session, so it was not started.' });
  assert.notEqual((await info(busy.launchId))?.id, 'fake2', 'its model is as it was');
  await app.tools.stop('busy', busy.session);
  endTui(world, app, busy);
});

// --- The code graph (design 5d) ---

test("the code graph: with the tools off, added for the session's folder before its first turn, started there, back after a restart, and taken away when it is turned off", { skip: skipTui, timeout: 300_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  const app = appSide(world, { agentSessions: false });
  t.after(() => app.tools.close());
  const graph = fakeGraphServer(world, 'app');
  const server = { name: 'codebase-memory-mcp', config: { type: 'local', command: graph.command } };
  const first = startTui(world, app, { key: 'graph-1', graph: server });
  assert.ok(first.decided.script, 'the graph alone starts through the script');
  model.plans.set(first.launchId, 'graph');
  await until(() => graph.calls().length, 'a call of the first turn to the graph', 120_000);
  // Its first request had the graph's tool: the script waited for it.
  const firstRequest = JSON.stringify(model.requests.find((request) => request.sessionId === first.launchId)?.body ?? {});
  assert.ok(firstRequest.includes('graph_ping'), 'the graph is in the first request');
  const [started] = graph.starts();
  assert.equal(started.started, world.at('repo'), "it starts in the session's folder");
  assert.deepEqual(started.cbm, [], 'no CBM_CACHE_DIR, nor any other CBM_ variable');
  const service = serviceOf(world);
  assert.equal((await listedIn(service, world.at('repo')))['codebase-memory-mcp'], 'connected');
  assert.equal((await listedIn(service, world.at('other')))['codebase-memory-mcp'], undefined, 'for that folder only');

  // A restart loses it; the app adds it again while the session is open, and a new session has it at once.
  assert.equal(world.opencode(['service', 'restart'], 30_000).status, 0);
  await until(async () => (await service.discover()).ok, 'the service after its restart', 30_000);
  await until(async () => (await listedIn(service, world.at('repo')))['codebase-memory-mcp'] === 'connected', 'the graph back after the restart', 30_000);
  const second = startTui(world, app, { key: 'graph-2', graph: server });
  model.plans.set(second.launchId, 'graph');
  const before = graph.calls().length;
  await until(() => graph.calls().length > before, 'a call after the restart', 120_000);

  // Turned off: what the app added goes.
  app.tools.graphOff([world.at('repo')]);
  await until(async () => (await listedIn(service, world.at('repo')))['codebase-memory-mcp'] === undefined, 'the graph taken away', 30_000);
  assert.deepEqual(
    app.log.lines.filter((line) => line.startsWith('error')),
    [],
  );
});

test("a user's codebase-memory-mcp, in their own configuration or the project's, stays theirs: nothing is added, and turning the graph off removes nothing", { skip: skipTui, timeout: 300_000 }, async (t) => {
  const model = await startFakeModel(t);
  const world = isolate(t, model.port);
  const app = appSide(world, { agentSessions: false });
  t.after(() => app.tools.close());
  const ours = fakeGraphServer(world, 'app');
  const theirs = fakeGraphServer(world, 'user');
  const server = { name: 'codebase-memory-mcp', config: { type: 'local', command: ours.command } };
  const globalFile = world.at('config', 'opencode', 'opencode.json');
  const userConfig = JSON.parse(fs.readFileSync(globalFile, 'utf8'));
  const service = serviceOf(world);
  for (const [where, file, config] of [
    ['their own configuration', globalFile, { ...userConfig, mcp: { servers: { 'codebase-memory-mcp': { type: 'local', command: theirs.command } } } }],
    ["the project's, in the old form", world.at('repo', 'opencode.json'), { mcp: { 'codebase-memory-mcp': { type: 'local', command: theirs.command } } }],
  ]) {
    fs.writeFileSync(file, JSON.stringify(config, null, 2));
    const before = theirs.calls().length;
    const launch = startTui(world, app, { key: `user-${before}`, graph: server });
    model.plans.set(launch.launchId, 'graph');
    await until(() => theirs.calls().length > before, `${where}: a call to their server`, 120_000);
    app.tools.graphOff([world.at('repo')]);
    await sleep(3000);
    assert.equal((await listedIn(service, world.at('repo')))['codebase-memory-mcp'], 'connected', `${where}: still there`);
    assert.equal(theirs.calls().length > before, true, where);
    endTui(world, app, launch);
    if (file === globalFile) fs.writeFileSync(globalFile, JSON.stringify(userConfig, null, 2));
    else fs.rmSync(file);
    assert.equal(world.opencode(['service', 'restart'], 30_000).status, 0);
    await until(async () => (await service.discover()).ok, 'the service after its restart', 30_000);
  }
  assert.deepEqual(ours.starts(), [], 'ours never started');
});
