// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-tools.ts: the code graph, with or without the tools, and a session another one started.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { APP, STATE_HOME, settle, liveSession, makeTools, launch, opencodeAnswers, openCodeWorld, meanwhile } = require('./helpers/opencode-tools-app');

// --- The code graph (design 5d; opencode-graph.js) ---

const GRAPH = { name: 'codebase-memory-mcp', config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp'] } };

test('the code graph alone, with the tools off, starts through the script, and the preparation adds it for the folder of the service the script names', async (t) => {
  const made = makeTools(t, { settings: { [APP]: false } });
  const { plan, session } = launch(made, { graph: GRAPH });
  assert.deepEqual([plan.mode, plan.tools, plan.graph], ['optional', false, GRAPH]);
  assert.ok(plan.script, 'through the script');
  assert.equal(made.prepared[0].input.graph, true);
  assert.equal(made.prepared[0].input.tools, false);
  const link = made.prepared[0].deps.connect('/Users/demo/state');
  assert.equal(await link.graph(APP), 'added');
  assert.deepEqual(
    made.graphs.map((graph) => [graph.service.stateHome, graph.calls]),
    [['/Users/demo/state', [['ensure', APP, GRAPH]]]],
  );
  assert.equal(made.hosts[0].held.size, 0, "the tools' connection is not made");
  // Its end lets the folder go; nothing is taken away.
  made.tools.exited(session);
  assert.deepEqual(made.graphs[0].calls, [
    ['ensure', APP, GRAPH],
    ['release', APP],
  ]);
  // Without the graph and the tools: as before, no script.
  const none = launch(makeTools(t, { settings: { [APP]: false } }), { graph: null });
  assert.deepEqual([none.plan.script, none.plan.graph], [null, null]);
});

test('the code graph never goes to a service of its own: not with --server or --standalone, nor on Windows', (t) => {
  const made = makeTools(t, { settings: { [APP]: false } });
  for (const customArgs of ['--standalone', '--server http://127.0.0.1:1']) {
    const plan = made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew: true, options: { customArgs }, shell: '/bin/zsh', graph: GRAPH });
    assert.deepEqual([plan.graph, plan.script], [null, null], customArgs);
  }
  const windows = makeTools(t, { platform: 'win32' });
  const plan = windows.tools.plan({ launchId: 'ses_a', projectPath: 'C:\\app', isNew: true, options: {}, shell: 'C:\\x\\powershell.exe', graph: GRAPH });
  assert.deepEqual([plan.graph, plan.script], [null, null]);
});

test('without the script the graph comes after the start; a session herdr-core kept gets it back; the quit closes it and takes nothing away', async (t) => {
  const made = makeTools(t, { settings: { [APP]: false } });
  const plan = made.tools.plan({ launchId: 'ses_f', projectPath: APP, isNew: true, options: {}, shell: '/opt/none/fish', graph: GRAPH });
  assert.deepEqual([plan.script, plan.graph], [null, GRAPH]);
  const session = liveSession(APP, { pendingLaunch: { tag: 'ses_f' } });
  made.sessions.set('f', session);
  assert.equal(made.tools.started('f', session, plan), null, 'nothing to wait for');
  await settle();
  assert.deepEqual(
    made.graphs.map((graph) => [graph.service.stateHome, graph.calls]),
    [[STATE_HOME, [['ensure', APP, GRAPH]]]],
  );

  const kept = liveSession(APP);
  made.sessions.set('ses_kept', kept);
  made.tools.adopted('ses_kept', kept, { opencodeState: '/Users/demo/state' }, { graph: GRAPH });
  await settle();
  assert.deepEqual(made.graphs[1].calls, [['ensure', APP, GRAPH]]);
  assert.equal(made.graphs[1].service.stateHome, '/Users/demo/state');
  // One without the graph is not touched.
  const plain = liveSession(APP);
  made.sessions.set('ses_plain', plain);
  made.tools.adopted('ses_plain', plain, { opencodeState: '/Users/demo/other' }, { graph: null });
  assert.equal(made.graphs.length, 2);

  made.tools.close();
  for (const graph of made.graphs) assert.deepEqual(graph.calls.at(-1), ['close']);
  assert.equal(
    made.graphs.some((graph) => graph.calls.some(([call]) => call === 'remove')),
    false,
  );
});

test('a preparation that never got to the graph (no service in time) still adds it at a later step; a required start that fails does not', async (t) => {
  const made = makeTools(t, { settings: { [APP]: false } });
  launch(made, { graph: GRAPH });
  made.prepared[0].deps.connect(STATE_HOME);
  made.prepared[0].finish({ ok: false, error: 'the service was not found in time' });
  await settle();
  assert.deepEqual(made.graphs[0].calls, [['ensure', APP, GRAPH]]);
  // Once only, also when the preparation did get to it.
  const once = makeTools(t, { settings: { [APP]: false } });
  launch(once, { graph: GRAPH });
  await once.prepared[0].deps.connect(STATE_HOME).graph(APP);
  once.prepared[0].finish({ ok: false, error: 'it was too late to start OpenCode' });
  await settle();
  assert.deepEqual(once.graphs[0].calls, [['ensure', APP, GRAPH]]);
  // A required start that fails is ended by open-terminal: nothing more for it.
  const required = makeTools(t, { settings: { [APP]: false } });
  const { waited } = launch(required, { graph: GRAPH, options: { opencodeModel: 'p/m' } });
  required.prepared[0].deps.connect(STATE_HOME);
  required.prepared[0].finish({ ok: false, error: 'the model' });
  await waited;
  await settle();
  assert.deepEqual(required.graphs[0]?.calls ?? [], []);
});

test("the graph turned off: it is taken away from those folders and from the sessions in them, where it is certainly the app's; the sessions run on", async (t) => {
  const made = makeTools(t, { settings: { [APP]: false, '/Users/demo/web': false } });
  const first = launch(made, { graph: GRAPH });
  await made.prepared[0].deps.connect(STATE_HOME).graph(APP);
  const second = launch(made, { key: 'temp-2', launchId: 'ses_two', projectPath: '/Users/demo/web/sub', graph: GRAPH });
  await made.prepared[1].deps.connect(STATE_HOME).graph('/Users/demo/web/sub');
  const kept = liveSession('/Users/demo/other');
  made.sessions.set('ses_kept', kept);
  made.tools.adopted('ses_kept', kept, {}, { graph: GRAPH });
  await settle();
  made.tools.graphOff(['/Users/demo/app-link', '/Users/demo/web']);
  await settle();
  const removed = made.graphs[0].calls
    .filter(([call]) => call === 'remove')
    .map(([, folder]) => folder)
    .sort();
  assert.deepEqual(removed, [APP, '/Users/demo/web', '/Users/demo/web/sub']);
  assert.deepEqual([first.session.exited, second.session.exited, first.session.opencode.graph, second.session.opencode.graph], [false, false, null, null]);
  // Their ends let nothing more go; the session in another folder keeps it.
  made.tools.exited(first.session);
  made.tools.exited(second.session);
  assert.equal(
    made.graphs[0].calls.some(([call]) => call === 'release'),
    false,
  );
  assert.ok(kept.opencode.graph);
});

test('a session that ends while its preparation runs: the graph and the tools give nothing, and nothing is held for it', async (t) => {
  for (const how of ['ended', 'replaced']) {
    const made = makeTools(t);
    const { session } = launch(made, { graph: GRAPH });
    const link = made.prepared[0].deps.connect(STATE_HOME);
    if (how === 'ended') made.tools.exited(session);
    else session.opencode = { ...session.opencode }; // another start of it holds its own now
    assert.equal(await link.graph(APP), 'unavailable', how);
    assert.equal(link.attach(APP), null, how);
    assert.deepEqual(
      made.graphs.flatMap((graph) => graph.calls),
      [],
      `${how}: no hold in the graph`,
    );
    assert.deepEqual([made.record, made.hosts.flatMap((host) => [...host.held.keys()])], [[], []], `${how}: no folder connected`);
    made.prepared[0].finish({ ok: false, error: 'the session ended' });
    await settle();
    assert.deepEqual(
      made.graphs.flatMap((graph) => graph.calls),
      [],
      `${how}: nor at a later step`,
    );
  }
});

test('the graph turned off reaches sessions still in their preparation, and those whose real folder is inside, also by a link', async (t) => {
  const made = makeTools(t, { settings: { [APP]: false } });
  const preparing = launch(made, { graph: GRAPH });
  const linked = launch(made, { key: 'temp-2', launchId: 'ses_two', projectPath: '/Users/demo/app/sub-link', graph: GRAPH });
  const elsewhere = launch(made, { key: 'temp-3', launchId: 'ses_three', projectPath: '/Users/demo/web', graph: GRAPH });
  made.tools.graphOff([APP]);
  await settle();
  assert.deepEqual([preparing.session.opencode.graph, linked.session.opencode.graph, elsewhere.session.opencode.graph], [null, null, GRAPH]);
  assert.equal(await made.prepared[0].deps.connect(STATE_HOME).graph(APP), 'unavailable');
  assert.equal(await made.prepared[1].deps.connect(STATE_HOME).graph('/Users/demo/app/sub'), 'unavailable');
  assert.equal(await made.prepared[2].deps.connect(STATE_HOME).graph('/Users/demo/web'), 'added');
  assert.deepEqual(
    made.graphs.flatMap((graph) => graph.calls.filter(([call]) => call === 'ensure')),
    [['ensure', '/Users/demo/web', GRAPH]],
  );
});

test('a folder that another project with the graph on still uses keeps the graph, and so do its sessions', async (t) => {
  const made = makeTools(t, { settings: { [APP]: false, '/Users/demo/shared': false } });
  const inShared = launch(made, { graph: GRAPH, projectPath: '/Users/demo/shared/sub' });
  await made.prepared[0].deps.connect(STATE_HOME).graph('/Users/demo/shared/sub');
  const inApp = launch(made, { key: 'temp-2', launchId: 'ses_two', graph: GRAPH });
  await made.prepared[1].deps.connect(STATE_HOME).graph(APP);
  // The project turned off has both folders; another one with the graph on has the shared one.
  made.tools.graphOff([APP, '/Users/demo/shared'], ['/Users/demo/shared']);
  await settle();
  const removed = made.graphs.flatMap((graph) => graph.calls.filter(([call]) => call === 'remove').map(([, folder]) => folder));
  assert.deepEqual(removed, [APP]);
  assert.deepEqual([inShared.session.opencode.graph, inApp.session.opencode.graph], [GRAPH, null]);
});

// --- What a Stop knows of a session that ended before its re-key ---

test('stop_session on a new session whose terminal closed before its re-key: stopped by the id OpenCode has for it', async (t) => {
  const world = openCodeWorld({ active: new Set(['ses_new']) });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  const { session } = launch(made, { key: 'temp-1', launchId: 'ses_new' });
  made.tools.exited(session);
  assert.deepEqual(await meanwhile(made, made.tools.stopEnded('temp-1', APP)), { stopped: true, automations: 0 });
  assert.deepEqual(
    made.record.filter(([method]) => method === 'POST').map(([, apiPath]) => apiPath),
    ['/api/session/ses_new/interrupt'],
  );
  assert.deepEqual([...world.active], []);
  // An id the app never had for an OpenCode session: nothing to ask.
  assert.equal(made.tools.stopEnded('temp-2', APP), null);
});

// --- A session that another one started ---

/** A real project folder, with OpenCode settings of its own. */
function projectFolder(t) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-project-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.writeFileSync(path.join(folder, 'opencode.json'), '{}');
  fs.mkdirSync(path.join(folder, '.opencode', 'plugin'), { recursive: true });
  return folder;
}

test('a session that another one started is connected, checked and moved as any other, also where its folder has OpenCode settings', async (t) => {
  const folder = projectFolder(t);
  const elsewhere = projectFolder(t);
  const folders = {};
  const made = makeTools(t, { folders, answer: opencodeAnswers(openCodeWorld()) });
  const choice = await meanwhile(
    made,
    made.tools.checkChoice({
      launchId: 'ses_new',
      projectPath: folder,
      isNew: true,
      options: { launch: { launchedBy: 'lead' }, opencodeModel: 'fake/fake' },
      shell: '/bin/zsh',
    }),
  );
  assert.equal(choice.isChecked, true, 'its model is checked with the service');
  const { session, plan } = launch(made, { projectPath: folder, options: { launch: { launchedBy: 'lead' } }, graph: GRAPH });
  assert.deepEqual([plan.tools, plan.graph], [true, GRAPH]);
  const link = made.prepared[0].deps.connect(STATE_HOME);
  assert.equal(link.attach(folder), folder);
  assert.equal(await link.graph(folder), 'added');
  made.prepared[0].finish({ ok: true });
  await settle();
  folders.ses_new = elsewhere;
  made.tools.checkMoves();
  await settle();
  assert.deepEqual(session.opencode.folders, [elsewhere]);
  assert.deepEqual(made.events, [], 'nobody is told anything');
  assert.equal(session._needsAttention, undefined);
});
