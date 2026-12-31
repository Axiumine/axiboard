// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session may reach: read_session, stop_session, wait_for_sessions, the lists and who may call.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { createApp, soon, NOT_OPEN, NOT_IN_SQUAD, NOT_YOURS, createSquad } = require('./helpers/session-control-app');

async function settled(promise) {
  const pending = Symbol('pending');
  return (await Promise.race([promise, soon().then(() => pending)])) !== pending;
}
const NOT_READABLE = `${NOT_IN_SQUAD} The user decides what sessions can read in Settings › CLIs & sessions.`;

test('scope: read_session and wait_for_sessions need a session of the squad, or the caller itself', async () => {
  const app = createSquad();
  app.open('loose');
  app.open('loose-2');
  const read = (caller, sessionId) => app.call(caller, 'read_session', { sessionId });
  for (const id of ['lead', 'child', 'grandchild', 'sibling']) assert.deepEqual(await read('child', id), { ok: true, value: [] });
  assert.deepEqual(await read('loose', 'loose'), { ok: true, value: [] });
  for (const [caller, id] of [
    ['lead', 'stranger'],
    ['lead', 'loose'],
    ['lead', 'nothing'],
    ['loose', 'loose-2'],
    ['loose', 'lead'],
  ]) {
    assert.deepEqual(await read(caller, id), { ok: false, error: NOT_READABLE }, `${caller} ${id}`);
    assert.deepEqual(await app.call(caller, 'wait_for_sessions', { sessionIds: [caller, id] }), { ok: false, error: NOT_IN_SQUAD });
  }
  assert.equal(app.timers.size, 0, 'every session is checked before any wait');
});

test('read_session passes on the last messages, or why they cannot be read', async () => {
  const app = createSquad();
  const asked = [];
  app.tail = async (id, n) => {
    asked.push([id, n]);
    return { messages: [{ role: 'assistant', text: 'Done.' }] };
  };
  assert.deepEqual(await app.call('lead', 'read_session', { sessionId: 'child' }), { ok: true, value: [{ role: 'assistant', text: 'Done.' }] });
  app.move('child', 'child-2');
  await app.call('lead', 'read_session', { sessionId: 'child', last: 50 });
  assert.deepEqual(asked, [
    ['child', 5],
    ['child-2', 50],
  ]);
  app.tail = async () => ({ error: 'The transcript cannot be read' });
  assert.deepEqual(await app.call('lead', 'read_session', { sessionId: 'sibling' }), { ok: false, error: 'The transcript cannot be read' });
});

test('scope: stop_session reaches only what descends from the caller', async () => {
  const stop = async (caller, sessionId, app = createSquad()) => [await app.call(caller, 'stop_session', { sessionId }), app.stops];
  for (const [caller, id] of [
    ['lead', 'child'],
    ['lead', 'grandchild'],
    ['child', 'grandchild'],
  ]) {
    assert.deepEqual(await stop(caller, id), [{ ok: true, value: { stopped: true } }, [id]], `${caller} ${id}`);
  }
  for (const [caller, id] of [
    ['child', 'sibling'],
    ['child', 'lead'],
    ['grandchild', 'child'],
    ['sibling', 'grandchild'],
    ['lead', 'lead'],
  ]) {
    assert.deepEqual(await stop(caller, id), [{ ok: false, error: NOT_YOURS }, []], `${caller} ${id}`);
  }
  for (const id of ['stranger', 'nothing']) assert.deepEqual(await stop('lead', id), [{ ok: false, error: NOT_IN_SQUAD }, []]);
});

test('stop_session finds a session by its old id, and only that one is stopped', async () => {
  const app = createSquad();
  app.move('child', 'child-2');
  assert.deepEqual(await app.call('lead', 'stop_session', { sessionId: 'child' }), { ok: true, value: { stopped: true } });
  assert.deepEqual(app.stops, ['child-2']);
  assert.ok(app.live.has('grandchild'));
  assert.deepEqual((await app.call('lead', 'stop_session', { sessionId: 'grandchild' })).value, { stopped: true }, "one of a session that is closed is still the caller's");
});

test('stop_session on a session that has ended stops nothing, but only for one the caller may stop', async () => {
  const app = createSquad();
  app.exit('grandchild');
  app.live.get('child').exited = true;
  for (const id of ['grandchild', 'child']) {
    assert.deepEqual(await app.call('lead', 'stop_session', { sessionId: id }), { ok: true, value: { stopped: true } });
  }
  assert.equal((await app.call('sibling', 'stop_session', { sessionId: 'grandchild' })).error, NOT_YOURS);
  assert.deepEqual(app.stops, []);
});

test('stop_session says when it cannot be sure', async () => {
  const unsure = { ok: false, error: 'Axiboard could not confirm that this session stopped.' };
  const stopWith = async (stop) => {
    const app = createSquad();
    app.stop = () => stop(app);
    const result = await app.call('lead', 'stop_session', { sessionId: 'child' });
    return [result, app.errors.length];
  };
  assert.deepEqual(await stopWith(async () => ({ ok: false, error: 'not running' })), [unsure, 0]);
  assert.deepEqual(
    await stopWith(async () => {
      throw new Error('no answer');
    }),
    [unsure, 1],
  );
  assert.deepEqual(
    await stopWith(() => {
      throw new Error('not even a promise');
    }),
    [unsure, 1],
  );
  assert.deepEqual(
    await stopWith(async (app) => {
      app.move('child', 'child-2');
      return { ok: false };
    }),
    [unsure, 0],
    'it runs on under its new id',
  );
  assert.deepEqual(
    await stopWith(async (app) => {
      app.move('child', 'child-2');
      app.open('child');
      app.exit('child-2');
      return { ok: false };
    }),
    [{ ok: true, value: { stopped: true } }, 0],
    "it is over, and its old id is another session's",
  );
  assert.deepEqual(
    await stopWith(async (app) => {
      app.exit('child');
      return { ok: false };
    }),
    [{ ok: true, value: { stopped: true } }, 0],
  );
  // OpenCode's agent runs in its service: its terminal closes anyway, and that says nothing about the agent.
  assert.deepEqual(
    await stopWith(async (app) => {
      app.exit('child');
      return { ok: false, unconfirmed: true, automations: 1 };
    }),
    [unsure, 0],
  );
});

test('stop_session on an OpenCode session whose terminal has closed asks its service, and says stopped only when it confirms', async () => {
  const unsure = { ok: false, error: 'Axiboard could not confirm that this session stopped.' };
  const closedOpencode = () => {
    const app = createSquad();
    app.exit('child');
    app.cached.set('child', { sessionId: 'child', runtime: 'opencode', projectPath: '/Users/demo/app' });
    return app;
  };
  const cases = [
    [() => Promise.resolve({ stopped: true, automations: 1 }), { ok: true, value: { stopped: true, automations: 1 } }],
    [() => Promise.resolve({ stopped: false, automations: 'not checked' }), unsure],
    [() => Promise.reject(new Error('no answer')), unsure],
    [
      () => {
        throw new Error('not even a promise');
      },
      unsure,
    ],
    [() => null, { ok: true, value: { stopped: true } }], // no service of 2.4.1 or newer: as before
    [() => Promise.resolve(null), { ok: true, value: { stopped: true } }],
  ];
  for (const [stopEnded, expected] of cases) {
    const app = closedOpencode();
    app.stopEnded = stopEnded;
    assert.deepEqual(await app.call('lead', 'stop_session', { sessionId: 'child' }), expected, String(stopEnded));
    assert.deepEqual([app.endedStops, app.stops], [[['child', '/Users/demo/app']], []]);
  }
  // Its terminal ends while it is being stopped: the handler says 'not running', and the service is asked.
  const app = createSquad();
  app.live.get('child').runtime = 'opencode';
  app.cached.set('child', { sessionId: 'child', runtime: 'opencode', projectPath: '/Users/demo/app' });
  app.stop = async () => {
    app.exit('child');
    return { ok: false, error: 'not running' };
  };
  app.stopEnded = () => Promise.resolve({ stopped: false, automations: 'not checked' });
  assert.deepEqual(await app.call('lead', 'stop_session', { sessionId: 'child' }), unsure);
  assert.deepEqual(app.endedStops, [['child', '/Users/demo/app']]);
  // Claude's and Codex's: nothing to ask, as before.
  for (const runtime of ['claude', 'codex']) {
    const other = createSquad();
    other.exit('child');
    other.cached.set('child', { sessionId: 'child', runtime, projectPath: '/Users/demo/app' });
    other.stopEnded = () => Promise.resolve({ stopped: false });
    assert.deepEqual(await other.call('lead', 'stop_session', { sessionId: 'child' }), { ok: true, value: { stopped: true } }, runtime);
    assert.deepEqual(other.endedStops, []);
  }
});

test('stop_session passes on the automations it is told about', async () => {
  for (const automations of [0, 2, 'not checked']) {
    const app = createSquad();
    app.stop = async () => ({ ok: true, automations });
    assert.deepEqual((await app.call('lead', 'stop_session', { sessionId: 'child' })).value, { stopped: true, automations });
  }
});

// --- wait_for_sessions ---

test('wait_for_sessions: an OpenCode session is done once its service agrees too; an error of the service is never idle', async () => {
  const app = createSquad();
  app.live.get('child').runtime = 'opencode';
  const answers = [];
  app.agentState = (id) => (id === 'child' ? (answers.shift() ?? Promise.resolve('unknown')) : null);
  answers.push(Promise.resolve('working'));
  const wait = app.call('lead', 'wait_for_sessions', { sessionIds: ['child'] });
  assert.equal(await settled(wait), false, 'its subagent works');
  app.fireTimers();
  assert.deepEqual(await wait, { ok: true, value: { done: [], pending: ['child'], timedOut: true } });
  answers.push(Promise.resolve('waiting')); // a question of its subagent
  assert.deepEqual((await app.call('lead', 'wait_for_sessions', { sessionIds: ['child'] })).value, { done: [{ sessionId: 'child', state: 'waiting' }], pending: [], timedOut: false });
  // Other CLIs are done as before, at once.
  assert.deepEqual((await app.call('lead', 'wait_for_sessions', { sessionIds: ['child', 'sibling'] })).value, { done: [{ sessionId: 'sibling', state: 'idle' }], pending: ['child'], timedOut: false });
  assert.equal(app.timers.size, 0);
});

test('wait_for_sessions: a new session that works and stops is done', async () => {
  const app = createApp();
  const { sessionId } = await app.start();
  const wait = app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId] });
  assert.equal(await settled(wait), false, 'it is still starting');
  app.busy(sessionId, true);
  app.busy(sessionId, false);
  assert.deepEqual(await wait, { ok: true, value: { done: [{ sessionId, state: 'idle' }], pending: [], timedOut: false } });
  assert.equal(app.timers.size, 0);
});

test('wait_for_sessions: the first one done ends the wait, and the call can be made again with the others', async () => {
  const app = createSquad();
  for (const id of ['child', 'grandchild', 'sibling']) app.live.get(id).busy = true;
  const wait = app.call('lead', 'wait_for_sessions', { sessionIds: ['child', 'grandchild', 'sibling'] });
  app.busy('grandchild', false);
  const first = (await wait).value;
  assert.deepEqual(first, { done: [{ sessionId: 'grandchild', state: 'idle' }], pending: ['child', 'sibling'], timedOut: false });
  const next = app.call('lead', 'wait_for_sessions', { sessionIds: first.pending, until: 'exited' });
  app.busy('child', false);
  app.exit('sibling');
  assert.deepEqual((await next).value, { done: [{ sessionId: 'sibling', state: 'exited' }], pending: ['child'], timedOut: false });
});

test('wait_for_sessions: a session that was open before this run, and one that asks the user', async () => {
  const app = createSquad(); // none of these was started through the tools in this run
  assert.deepEqual((await app.call('lead', 'wait_for_sessions', { sessionIds: ['child'] })).value.done, [{ sessionId: 'child', state: 'idle' }]);
  app.live.get('sibling').attention = true;
  assert.deepEqual((await app.call('lead', 'wait_for_sessions', { sessionIds: ['sibling'] })).value.done, [{ sessionId: 'sibling', state: 'waiting' }]);
});

test('wait_for_sessions: without an event, the time runs out', async () => {
  const app = createApp();
  const { sessionId } = await app.start();
  const wait = app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId], timeoutSeconds: 1 });
  await soon();
  app.fireTimers();
  assert.deepEqual(await wait, { ok: true, value: { done: [], pending: [sessionId], timedOut: true } });
});

test('wait_for_sessions: ids that change before and during the wait', async () => {
  const app = createApp();
  const { sessionId } = await app.start({ cli: 'codex' });
  app.move(sessionId, 'real', 'session-detected');
  const wait = app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId, 'real'] });
  app.move('real', 'branch');
  app.move('lead', 'lead-2');
  app.busy('branch', true);
  app.busy('branch', false);
  assert.deepEqual((await wait).value, { done: [{ sessionId: 'branch', state: 'idle' }], pending: [], timedOut: false });
  assert.deepEqual((await app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId] })).value.done, [{ sessionId: 'branch', state: 'idle' }], 'caller and session by their first ids');
});

test('wait_for_sessions: an old id that is live again is the session that has it now', async () => {
  const app = createSquad();
  app.live.get('child').busy = true;
  app.move('child', 'child-2');
  app.open('child');
  assert.equal((await app.call('lead', 'wait_for_sessions', { sessionIds: ['child'] })).error, NOT_IN_SQUAD);
  assert.equal((await app.call('lead', 'read_session', { sessionId: 'child' })).error, NOT_READABLE);
  assert.equal((await app.call('lead', 'stop_session', { sessionId: 'child' })).error, NOT_IN_SQUAD);
  app.exit('child');
  assert.equal((await app.call('lead', 'read_session', { sessionId: 'child' })).error, NOT_READABLE, 'also once it is closed');
});

test('a wait stops when its signal is aborted', async () => {
  const app = createSquad();
  app.live.get('child').busy = true;
  const controller = new AbortController();
  const args = { sessionIds: ['child'] };
  const wait = app.call('lead', 'wait_for_sessions', args, { signal: controller.signal });
  assert.equal(await settled(wait), false);
  assert.equal(app.timers.size, 1);
  controller.abort();
  assert.deepEqual(await wait, { ok: false, error: 'The call was cancelled.' });
  assert.deepEqual(await app.call('lead', 'wait_for_sessions', args, { signal: AbortSignal.abort() }), { ok: false, error: 'The call was cancelled.' });
  assert.equal(app.timers.size, 0);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
});

// --- Lists ---

test('list_projects shows what is not archived, and where sessions start', async () => {
  const { value } = await createApp().call('lead', 'list_projects', {});
  assert.deepEqual(
    value.map((p) => p.id),
    ['p1', 'p2', 'p3'],
  );
  assert.deepEqual(value[1], {
    id: 'p2',
    name: 'other',
    root: '/Users/demo/other',
    defaultFolder: '/Users/demo/other-code',
    folders: [
      { path: '/Users/demo/other-code', mode: 'in-place' },
      { path: '/Users/demo/other-wt', mode: 'worktree' },
      { path: '/Users/demo/shared', mode: 'in-place' },
      { path: '/Users/demo/common', mode: 'in-place' },
    ],
    tracks: [{ id: 't3', name: 'Web', folder: '/Users/demo/other-wt' }],
  });
  assert.deepEqual(value[0].tracks, [
    { id: 't1', name: 'Web', folder: '/Users/demo/app' },
    { id: 't2', name: 'Api', folder: '/Users/demo/app-api' },
  ]);
});

test('list_sessions: the squad, with its ended sessions', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead', name: 'My work' });
  app.live.get('lead').busy = true;
  app.member('child', 'dev', 'lead', { runtime: 'codex', starting: true, projectPath: '/Users/demo/other' });
  app.row('child', { projectId: 'p2' });
  app.member('ended', 'reviewer', 'child', null);
  app.cached.set('ended', { sessionId: 'ended', runtime: 'opencode', projectPath: '/Users/demo/third', aiTitle: null, summary: 'Review it', firstPrompt: 'Review it all' });
  app.member('blank', 'blank', 'lead', null);
  app.member('early', 'early', 'lead', null);
  app.cached.set('early', { sessionId: 'early', runtime: null, projectPath: '/Users/demo/app', aiTitle: 'Early', summary: 'x', firstPrompt: 'x' });
  app.outsider('stranger', 'stranger', 'lead-9');
  const none = { status: null, claims: [] };
  const expected = [
    { sessionId: 'lead', name: 'lead', title: 'My work', cli: 'claude', projectId: 'p1', projectName: 'App', folder: '/Users/demo/app', launchedBy: null, state: 'working', track: 'Web', ...none },
    { sessionId: 'child', name: 'dev', title: null, cli: 'codex', projectId: 'p2', projectName: 'other', folder: '/Users/demo/other', launchedBy: 'lead', state: 'starting', ...none },
    { sessionId: 'ended', name: 'reviewer', title: 'Review it', cli: 'opencode', projectId: 'p3', projectName: 'third', folder: '/Users/demo/third', launchedBy: 'child', state: 'closed', ...none },
    { sessionId: 'blank', name: 'blank', title: null, cli: null, projectId: null, projectName: null, folder: null, launchedBy: 'lead', state: 'closed', ...none },
    { sessionId: 'early', name: 'early', title: 'Early', cli: 'claude', projectId: 'p1', projectName: 'App', folder: '/Users/demo/app', launchedBy: 'lead', state: 'closed', ...none },
  ];
  const seenBy = (id) => expected.map((row) => (row.sessionId === id ? { ...row, you: true } : row));
  for (const id of ['lead', 'child']) assert.deepEqual(await app.call(id, 'list_sessions', { scope: 'squad' }), { ok: true, value: seenBy(id) }, 'the same for every member, each marked');
});

test('list_sessions: a session without a squad sees only itself', async () => {
  const app = createApp();
  app.open('other');
  const { value } = await app.call('lead', 'list_sessions');
  assert.deepEqual(
    value.map((s) => [s.sessionId, s.name, s.state]),
    [['lead', null, 'idle']],
  );
});

test("list_sessions: the project's rows, the running ones first and then the most recent", async () => {
  const app = createApp();
  const row = (sessionId, modified, extra = {}) => ({
    sessionId,
    modified,
    runtime: 'claude',
    projectPath: '/Users/demo/app',
    projectId: null,
    trackId: null,
    archived: 0,
    name: null,
    aiTitle: null,
    summary: 'From the summary',
    firstPrompt: 'From the prompt',
    launchedBy: null,
    squadName: null,
    ...extra,
  });
  app.open('runs', { attention: true });
  app.open('leaving', { exited: true });
  app.projectSessions.p1 = [
    row('old', '2026-01-01T00:00:00.000Z'),
    row('runs', '2026-01-02T00:00:00.000Z', { name: 'Named', aiTitle: 'Not this', launchedBy: 'lead', squadName: 'dev', runtime: 'codex' }),
    row('lead', '2026-01-03T00:00:00.000Z', { aiTitle: 'Title' }),
    row('leaving', '2026-01-05T00:00:00.000Z'),
    row('new', '2026-01-04T00:00:00.000Z', { summary: null }),
    row('archived', '2026-01-06T00:00:00.000Z', { archived: 1 }),
    row('shell', '2026-01-07T00:00:00.000Z', { type: 'terminal' }),
  ];
  app.projectSessions.p2 = [row('elsewhere', '2026-01-08T00:00:00.000Z')];
  const before = app.projectSessions.p1.map((r) => r.sessionId);
  const { value } = await app.call('lead', 'list_sessions', { scope: 'project' });
  assert.deepEqual(
    value.map((s) => [s.sessionId, s.title, s.state]),
    [
      ['lead', 'Title', 'idle'],
      ['runs', 'Named', 'waiting'],
      ['leaving', 'From the summary', 'exited'],
      ['new', 'From the prompt', 'closed'],
      ['old', 'From the summary', 'closed'],
    ],
  );
  assert.deepEqual(value[1], {
    sessionId: 'runs',
    name: 'dev',
    title: 'Named',
    cli: 'codex',
    projectId: 'p1',
    projectName: 'App',
    folder: '/Users/demo/app',
    launchedBy: 'lead',
    state: 'waiting',
    modified: '2026-01-02T00:00:00.000Z',
  });
  assert.deepEqual(
    app.projectSessions.p1.map((r) => r.sessionId),
    before,
    'the rows given are not reordered',
  );
});

test('list_sessions: at most 50 of the project, and none without a project', async () => {
  const app = createApp();
  app.projectSessions.p1 = Array.from({ length: 60 }, (_, n) => ({
    sessionId: `s${n}`,
    modified: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
    runtime: 'claude',
    projectPath: '/Users/demo/app',
  }));
  app.open('s0');
  const { value } = await app.call('lead', 'list_sessions', { scope: 'project' });
  assert.equal(value.length, 50);
  assert.deepEqual([value[0].sessionId, value[1].sessionId, value[49].sessionId], ['s0', 's59', 's11']);
  app.open('loose', { projectPath: '/Users/demo/loose' });
  assert.deepEqual(await app.call('loose', 'list_sessions', { scope: 'project' }), { ok: true, value: [] });
});

// --- Who may call, as the transports ask ---

const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";

test('checkCaller: only a CLI session that is running in this app may use the tools', () => {
  const app = createApp();
  for (const runtime of ['claude', 'codex', 'opencode', null]) {
    app.open('caller', { runtime });
    assert.deepEqual(app.control.checkCaller('caller'), { ok: true, callerId: 'caller' }, String(runtime));
  }
  app.open('gone', { exited: true });
  app.open('terminal', { type: 'terminal', runtime: null });
  app.row('closed', { squadId: 'squad', squadName: 'lead' });
  for (const id of ['gone', 'terminal', 'closed', 'never seen', '', null, undefined]) {
    assert.deepEqual(app.control.checkCaller(id), { ok: false, error: NOT_OPEN }, String(id));
  }
  app.exit('lead');
  assert.deepEqual(app.control.checkCaller('lead'), { ok: false, error: NOT_OPEN });
});

test('checkCaller: the tools must be on in the folder the session runs in, each time', () => {
  const settings = {};
  const folders = { '/Users/demo/app-api': { agentSessions: false }, '/Users/demo/app': settings };
  const app = createApp({ folders });
  // Its row is in a project whose root is on: only the folder of its live state counts.
  app.open('api', { projectPath: '/Users/demo/app-api', projectId: 'p1' });
  app.row('api', { projectId: 'p1' });
  app.cached.set('api', { sessionId: 'api', projectPath: '/Users/demo/app' });
  assert.deepEqual(app.control.checkCaller('api'), { ok: false, error: TOOLS_OFF });
  for (const agentSessions of [true, false, true]) {
    settings.agentSessions = agentSessions;
    const expected = agentSessions ? { ok: true, callerId: 'lead' } : { ok: false, error: TOOLS_OFF };
    assert.deepEqual(app.control.checkCaller('lead'), expected);
  }
  // A session that is not open says so, wherever it was.
  app.exit('api');
  assert.deepEqual(app.control.checkCaller('api'), { ok: false, error: NOT_OPEN });
});

test('checkCaller: an old id leads to the session that has changed it, unless another one has it now', () => {
  const app = createApp();
  app.move('lead', 'second');
  app.move('second', 'third', 'session-detected');
  for (const id of ['lead', 'second', 'third']) {
    assert.deepEqual(app.control.checkCaller(id), { ok: true, callerId: 'third' }, id);
  }
  app.open('lead', { projectPath: '/Users/demo/other' });
  assert.deepEqual(app.control.checkCaller('lead'), { ok: true, callerId: 'lead' });
  assert.deepEqual(app.control.checkCaller('second'), { ok: true, callerId: 'third' });
  app.exit('lead');
  assert.deepEqual(app.control.checkCaller('lead'), { ok: false, error: NOT_OPEN }, 'not the one that had the id before');
  app.exit('third');
  assert.deepEqual(app.control.checkCaller('second'), { ok: false, error: NOT_OPEN });
});
