// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session: the limits, squads and names, ids that change during a launch, and worktrees.
const srcPaths = require('../testing/paths');
const { SETTINGS, createApp, soon, TURNED_OFF, NOT_IN_SQUAD, NOT_YOURS, FAILED } = require('./helpers/session-control-app');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sessionConfig = require(srcPaths.file('public/session-config'));

// --- start_session: on or off, and the limits ---

test("it must be on for the caller's folder and for the new session's", async () => {
  const offHere = { folders: { '/Users/demo/app': { agentSessions: false } } };
  assert.equal(await createApp(offHere).refused({}), TURNED_OFF);
  assert.equal(await createApp(offHere).refused({ project: 'other' }), TURNED_OFF);
  const offThere = { folders: { '/Users/demo/other-code': { agentSessions: false } } };
  assert.equal(await createApp(offThere).refused({ project: 'other' }), TURNED_OFF);
  assert.equal((await createApp(offThere).start({})).projectId, 'p1');
});

test('limit: the sessions one session has started, ended ones included', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  for (let n = 1; n <= 5; n += 1) app.member(`c${n}`, `claude-${n}`, 'lead', null);
  app.member('g1', 'claude-9', 'c1', null); // its grandchild is not its own
  assert.equal((await app.start()).name, 'claude-6');
  assert.equal(await app.refused({}), 'This session has already started 6 sessions (limit 6).');
  assert.equal(
    await (async () => {
      const lower = createApp({ settings: { agentSessionsMaxChildren: 1 } });
      for (const id of ['a', 'b']) lower.member(id, id, 'lead', null);
      return lower.refused({});
    })(),
    'This session has already started 2 sessions (limit 1).',
  );
});

test('limit: how deep sessions may start others', async () => {
  const deep = (max) => {
    const app = createApp({ settings: { agentSessionsMaxDepth: max } });
    app.member('child', 'claude-1', 'lead');
    app.member('grandchild', 'claude-2', 'child');
    return app;
  };
  assert.equal((await deep(2).start({}, 'child')).name, 'claude-3');
  assert.equal(await deep(2).refused({}, 'grandchild'), 'Sessions started this deep cannot start more (limit 2).');
  assert.equal((await deep(1).start({})).name, 'claude-1');
  assert.equal(await deep(1).refused({}, 'child'), 'Sessions started this deep cannot start more (limit 1).');
  assert.equal((await deep(3).start({}, 'grandchild')).name, 'claude-3');
});

test('limit: sessions started by sessions that are running, in every project', async () => {
  const crowd = (count) => {
    const app = createApp();
    for (let n = 0; n < count; n += 1) app.outsider(`r${n}`, `r-${n}`, 'someone', { projectId: n % 2 ? 'p2' : null });
    // None of these counts.
    app.outsider('ended', 'ended', 'someone', null);
    app.outsider('leaving', 'leaving', 'someone', { exited: true });
    app.outsider('someone', 'lead', null);
    app.open('mine');
    return app;
  };
  assert.equal((await crowd(9).start()).name, 'claude-1');
  assert.equal(await crowd(10).refused({}), '10 sessions started by sessions are already running (limit 10).');
  assert.equal(await crowd(11).refused({}), '11 sessions started by sessions are already running (limit 10).');
});

test('links that go round in a circle do not hang anything', async () => {
  const app = createApp({ settings: { agentSessionsMaxDepth: 1 } });
  app.member('a', 'a', 'b');
  app.member('b', 'b', 'a');
  app.member('self', 'self', 'self');
  assert.equal(await app.refused({}, 'a'), 'Sessions started this deep cannot start more (limit 1).');
  assert.equal((await app.call('lead', 'stop_session', { sessionId: 'a' })).error, NOT_IN_SQUAD);
  app.member('c', 'c');
  for (const caller of ['a', 'c']) assert.equal((await app.call(caller, 'stop_session', { sessionId: 'a' })).error, NOT_YOURS);
  assert.equal((await app.call('c', 'stop_session', { sessionId: 'self' })).error, NOT_YOURS);
});

// --- start_session: names and squads ---

test('names follow the rule, and are not used twice in a squad, even by a session that has ended', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('c1', 'x', 'lead', null);
  app.outsider('far', 'y', 'someone');
  assert.equal(await app.refused({ name: 'Bad Name' }), 'Names are lowercase letters, digits and dashes, up to 24 characters.');
  assert.equal(await app.refused({ name: 'x' }), 'The name "x" is already used in this squad.');
  assert.equal(await app.refused({ name: 'lead' }), 'The name "lead" is already used in this squad.');
  assert.equal((await app.start({ name: 'y' })).name, 'y', 'another squad has its own names');
});

test('"lead" is taken before there is a squad', async () => {
  assert.equal(await createApp().refused({ name: 'lead' }), 'The name "lead" is already used in this squad.');
});

test('a name left out is the first free number of the CLI', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('c1', 'claude-1', 'lead', null);
  app.member('c3', 'claude-3', 'lead');
  const names = [];
  for (const cli of [undefined, undefined, 'codex']) names.push((await app.start({ cli })).name);
  assert.deepEqual(names, ['claude-2', 'claude-4', 'codex-1']);
});

test('a session that was started keeps its squad, name and launcher when it starts others', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('child', 'reviewer', 'lead');
  const { sessionId } = await app.start({}, 'child');
  assert.deepEqual(app.link(sessionId), { launchedBy: 'child', squadId: 'squad', squadName: 'claude-1' });
  assert.deepEqual(app.saved, [], "the caller's row is not written");
});

test('a caller without a squad keeps who launched it, as it is when the launch ends', async () => {
  const app = createApp();
  app.open('top');
  app.open('mid');
  app.row('mid', { launchedBy: 'top' });
  app.afterOpen = async () => {
    app.move('top', 'top-2');
  };
  await app.start({}, 'mid');
  assert.deepEqual(app.link('mid'), { launchedBy: 'top-2', squadId: 'squad-1', squadName: 'lead' });
});

test('a launch that fails leaves nothing behind, and its error is returned', async () => {
  const app = createApp();
  app.launchFails = () => 'project directory no longer exists: /Users/demo/app';
  assert.deepEqual(await app.call('lead', 'start_session', { prompt: 'Go now' }), { ok: false, error: 'project directory no longer exists: /Users/demo/app' });
  app.launchFails = () => {
    throw new Error('spawn failed');
  };
  assert.deepEqual(await app.call('lead', 'start_session', { prompt: 'Go now' }), { ok: false, error: FAILED });
  assert.equal(app.errors.length, 1);
  assert.deepEqual(app.saved, []);
  assert.deepEqual(app.link('lead'), { launchedBy: null, squadId: null, squadName: null });
  app.launchFails = () => null;
  assert.equal((await app.start()).name, 'claude-1', 'the name is still free');
});

// --- start_session: one at a time ---

/** Calls made together, while each launch takes a while. */
function together(app, calls, caller = 'lead') {
  app.beforeOpen = soon;
  app.afterOpen = soon;
  return Promise.all(calls.map(({ signal, ...args }) => app.call(caller, 'start_session', { prompt: 'Do the work', ...args }, { signal })));
}

test('calls made together do not go over a limit', async () => {
  const children = createApp();
  children.row('lead', { squadId: 'squad', squadName: 'lead' });
  for (let n = 1; n <= 5; n += 1) children.member(`c${n}`, `x-${n}`, 'lead', null);
  const results = await together(children, [{}, {}]);
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, false],
  );
  assert.equal(results[1].error, 'This session has already started 6 sessions (limit 6).');
  assert.equal(children.launches.length, 1);

  const running = createApp({ settings: { agentSessionsMaxRunning: 1 } });
  running.open('someone-else');
  running.beforeOpen = soon;
  const both = await Promise.all(['lead', 'someone-else'].map((id) => running.call(id, 'start_session', { prompt: 'Do the work' })));
  assert.deepEqual(
    both.map((r) => r.ok),
    [true, false],
    'sessions of any caller count',
  );
});

test('calls made together do not share a name', async () => {
  const app = createApp();
  const results = await together(app, [{ name: 'dev' }, { name: 'dev' }, {}, {}]);
  assert.deepEqual(
    results.map((r) => r.value?.name || r.error),
    ['dev', 'The name "dev" is already used in this squad.', 'claude-1', 'claude-2'],
  );
});

test('two first calls made together make one squad and one lead', async () => {
  const app = createApp();
  const results = await together(app, [{}, {}]);
  assert.ok(results.every((r) => r.ok));
  const squads = new Set([...app.rows.values()].map((row) => row.squadId).filter(Boolean));
  assert.equal(squads.size, 1);
  assert.deepEqual(
    [...app.rows.values()].filter((row) => row.squadName === 'lead').map((row) => row.sessionId),
    ['lead'],
  );
});

test('a launch that fails or throws lets the next call go on', async () => {
  const app = createApp();
  const outcomes = [
    () => 'No more memory',
    () => {
      throw new Error('spawn failed');
    },
    () => null,
  ];
  app.launchFails = () => outcomes.shift()();
  const results = await together(app, [{}, {}, {}]);
  assert.deepEqual(
    results.map((r) => r.value?.name || r.error),
    ['No more memory', FAILED, 'claude-1'],
  );
  assert.equal(app.saved.length, 1);
});

test('a call aborted before its turn starts nothing, and the next one goes on', async () => {
  const app = createApp();
  const controller = new AbortController();
  const calls = together(app, [{ name: 'first' }, { name: 'second', signal: controller.signal }, { name: 'third' }]);
  controller.abort();
  const results = await calls;
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, false, true],
  );
  assert.equal(results[1].error, 'The call was cancelled.');
  assert.deepEqual(
    app.launches.map((l) => l.trusted.launch.squadName),
    ['first', 'third'],
  );
  assert.equal((await app.call('lead', 'start_session', { prompt: 'Go now' }, { signal: AbortSignal.abort() })).ok, false);
  assert.equal(app.launches.length, 2);
});

// --- Ids that change during a launch ---

test('the caller changes id before the new session exists: the link is corrected', async () => {
  const app = createApp();
  app.beforeOpen = async () => {
    app.move('lead', 'lead-2');
    app.move('lead-2', 'lead-3');
  };
  const { sessionId } = await app.start();
  assert.equal(app.launches[0].trusted.launch.launchedBy, 'lead');
  assert.deepEqual(app.link(sessionId), { launchedBy: 'lead-3', squadId: 'squad-1', squadName: 'claude-1' });
  assert.deepEqual(app.link('lead-3'), { launchedBy: null, squadId: 'squad-1', squadName: 'lead' });
  assert.deepEqual(app.link('lead'), { launchedBy: null, squadId: null, squadName: null });
  // The same session, by any of its ids: its squad, its limits and its names.
  assert.equal((await app.start({}, 'lead')).name, 'claude-2');
  assert.deepEqual(app.launches[1].trusted.launch, { launchedBy: 'lead-3', squadId: 'squad-1', squadName: 'claude-2' });
});

test('the caller changes id after the new session exists: the link stays right', async () => {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.afterOpen = async () => {
    app.move('lead', 'lead-2');
  };
  const { sessionId } = await app.start();
  assert.deepEqual(app.link(sessionId), { launchedBy: 'lead-2', squadId: 'squad', squadName: 'claude-1' });
  assert.deepEqual(app.link('lead-2'), { launchedBy: null, squadId: 'squad', squadName: 'lead' });
});

test("the caller's old id is reopened during the launch: the link is still the caller's", async () => {
  const app = createApp();
  app.beforeOpen = async () => {
    app.move('lead', 'lead-2');
    app.open('lead');
  };
  const { sessionId } = await app.start();
  assert.equal(app.link(sessionId).launchedBy, 'lead-2');
  assert.equal(app.link('lead-2').squadName, 'lead');
  assert.equal(app.link('lead').squadId, null);
});

test("a call that waits its turn is still its caller's when the old id is reopened", async () => {
  const app = createApp();
  app.open('second', { runtime: 'codex' });
  let release;
  app.beforeOpen = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = app.call('lead', 'start_session', { prompt: 'Do the work' });
  const next = app.call('second', 'start_session', { prompt: 'Do the work' });
  await soon();
  app.move('second', 'second-2');
  app.open('second', { runtime: 'claude' });
  app.beforeOpen = async () => {};
  release();
  await first;
  assert.equal((await next).value.cli, 'codex');
  assert.equal(app.launches[1].trusted.launch.launchedBy, 'second-2');
});

test('the new session gets its real id during the launch', async () => {
  const app = createApp();
  app.afterOpen = async (id) => {
    app.move(id, 'real', 'session-detected');
    app.move('real', 'branch');
  };
  const { sessionId } = await app.start({ cli: 'codex' });
  assert.equal(sessionId, 'branch');
  assert.deepEqual(app.link('branch'), { launchedBy: 'lead', squadId: 'squad-1', squadName: 'codex-1' });
  const listed = (await app.call('lead', 'list_sessions')).value.find((s) => s.name === 'codex-1');
  assert.deepEqual([listed.sessionId, listed.state], ['branch', 'starting']);
});

test('both ids change during the launch', async () => {
  const app = createApp();
  app.beforeOpen = async () => {
    app.move('lead', 'lead-2');
  };
  app.afterOpen = async (id) => {
    app.move(id, 'real', 'session-detected');
    app.move('lead-2', 'lead-3');
  };
  const { sessionId } = await app.start({ cli: 'codex' });
  assert.equal(sessionId, 'real');
  assert.deepEqual(app.link('real'), { launchedBy: 'lead-3', squadId: 'squad-1', squadName: 'codex-1' });
  assert.equal(app.link('lead-3').squadName, 'lead');
});

test('work that began before the launch ended counts', async () => {
  const app = createApp();
  app.afterOpen = async (id) => {
    app.busy(id, true);
    app.move(id, 'real', 'session-detected');
    app.busy('real', false);
  };
  const { sessionId } = await app.start({ cli: 'codex' });
  const { value } = await app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId] });
  assert.deepEqual(value, { done: [{ sessionId: 'real', state: 'idle' }], pending: [], timedOut: false });
});

test('a session that ended during its launch is closed', async () => {
  const app = createApp();
  app.afterOpen = async (id) => {
    app.busy(id, true);
    app.exit(id);
  };
  const { sessionId } = await app.start();
  const { value } = await app.call('lead', 'wait_for_sessions', { sessionIds: [sessionId] });
  assert.deepEqual(value.done, [{ sessionId, state: 'closed' }]);
});

// --- start_session: in a new worktree (design 11) ---

const PARSER_WORKTREE = '/Users/demo/app.worktrees/feat-parser';
const NO_REPOSITORY = 'A worktree needs a project folder that is a git repository.';

test('with "worktree", the session starts in a new worktree of its folder, on that branch, attached to the project', async () => {
  const app = createApp();
  const value = await app.start({ worktree: 'feat/parser' });
  assert.deepEqual(app.worktrees, [['p1', { repoPath: '/Users/demo/app', mode: 'new', branch: 'feat/parser', attach: true }]]);
  assert.deepEqual(app.launches, [
    {
      spec: {
        mode: 'new',
        projectPath: PARSER_WORKTREE,
        projectId: 'p1',
        trackId: 't1',
        runtime: 'claude',
        // Its options are those of the folder it starts from, as for a session the user starts there,
        // except that Claude's own "worktree" option is off: the agent's worktree is the one made here.
        initialPrompt: 'Task:\nDo the work',
        options: { ...sessionConfig.resolveOptions('claude', SETTINGS, {}), worktree: false },
      },
      trusted: { launch: { launchedBy: 'lead', squadId: 'squad-1', squadName: 'claude-1' }, renewTrust: true },
    },
  ]);
  assert.deepEqual(value, {
    sessionId: 'new-2',
    name: 'claude-1',
    projectId: 'p1',
    projectName: 'App',
    folder: PARSER_WORKTREE,
    cli: 'claude',
    worktreePath: PARSER_WORKTREE,
  });
});

test('a worktree does not change which settings apply: a stricter folder keeps its options', async () => {
  const plan = createApp({ folders: { '/Users/demo/app': { permissionMode: 'plan', worktree: true } } });
  await plan.start({ worktree: 'feat/plan' });
  assert.equal(plan.launches[0].spec.projectPath, '/Users/demo/app.worktrees/feat-plan');
  assert.equal(plan.launches[0].spec.options.permissionMode, 'plan');
  assert.equal(plan.launches[0].spec.options.worktree, false, 'not a second worktree inside this one');

  const codex = createApp({ folders: { '/Users/demo/app': { codexSandbox: 'read-only', codexApproval: 'never' } } });
  await codex.start({ worktree: 'feat/ro', cli: 'codex' });
  assert.equal(codex.launches[0].spec.projectPath, '/Users/demo/app.worktrees/feat-ro');
  assert.equal(codex.launches[0].spec.options.codexSandbox, 'read-only');
  assert.equal(codex.launches[0].spec.options.codexApproval, 'never');
});

test('the worktree is made from the folder the session would start in, wherever that is', async () => {
  const app = createApp();
  await app.start({ project: 'other', worktree: 'fix' });
  await app.start({ folder: '/Users/demo/app-api', worktree: 'api/fix', cli: 'codex', model: 'm' });
  assert.deepEqual(
    app.worktrees.map(([projectId, { repoPath }]) => [projectId, repoPath]),
    [
      ['p2', '/Users/demo/other-code'],
      ['p1', '/Users/demo/app-api'],
    ],
  );
  assert.deepEqual(
    app.launches.map(({ spec }) => [spec.projectId, spec.projectPath]),
    [
      ['p2', '/Users/demo/other-code.worktrees/fix'],
      ['p1', '/Users/demo/app-api.worktrees/api-fix'],
    ],
  );
  assert.equal(app.launches[1].spec.options.codexModel, 'm', 'the model and the effort still go to the new session');
});

test('a worktree needs a project, and a folder that is one of its repositories', async () => {
  const loose = createApp();
  loose.open('loose', { projectPath: '/Users/demo/loose' });
  assert.equal(await loose.refused({ worktree: 'feat/parser' }, 'loose'), NO_REPOSITORY);
  assert.deepEqual(loose.worktrees, [], 'without a project nothing is asked');

  // worktrees.js throws for a folder that is not a repository of the project.
  const plain = createApp();
  plain.makeWorktree = async () => {
    throw new Error("That folder is not a worktree of this project's repositories");
  };
  assert.equal(await plain.refused({ worktree: 'feat/parser' }), NO_REPOSITORY);
  assert.equal(plain.worktrees.length, 1);
  assert.deepEqual(plain.errors, []);
});

test('what worktrees.js refuses is said in its words, and nothing starts', async () => {
  const app = createApp();
  app.makeWorktree = async () => ({ error: 'A branch named feat/parser already exists: pick it under Existing branch' });
  assert.equal(await app.refused({ worktree: 'feat/parser' }), 'A branch named feat/parser already exists: pick it under Existing branch');
  assert.deepEqual(app.link('lead'), { launchedBy: null, squadId: null, squadName: null });
  app.makeWorktree = async (_projectId, { branch }) => ({ ok: true, worktree: { path: `/Users/demo/app.worktrees/${branch}` } });
  assert.equal((await app.start({ worktree: 'other' })).name, 'claude-1', 'the next call works, and the name is still free');
});

test('a branch name that is not letters, digits and . _ / - is refused before anything is made', async () => {
  for (const worktree of ['a b', '', 'x'.repeat(101), 'feat\nx', '$(id)', 7]) {
    const app = createApp();
    assert.equal(await app.refused({ worktree }), '"worktree" must be a branch name of 1 to 100 characters: letters, digits and . _ / -.', JSON.stringify(worktree));
    assert.deepEqual(app.worktrees, []);
  }
  assert.equal((await createApp().start({ worktree: 'x'.repeat(100) })).worktreePath, `/Users/demo/app.worktrees/${'x'.repeat(100)}`);
});

test('every other check comes before the worktree is made', async () => {
  const cases = [
    [createApp({ settings: { agentSessionsMaxChildren: 1 } }), (app) => app.member('old', 'claude-1', 'lead', null)],
    [createApp({ folders: { '/Users/demo/app': { agentSessions: false } } }), () => {}],
    [createApp(), (app) => app.clisOff.add('claude')],
  ];
  for (const [app, prepare] of cases) {
    prepare(app);
    await app.call('lead', 'start_session', { prompt: 'Do the work', worktree: 'feat/parser' });
    assert.deepEqual([app.worktrees, app.launches], [[], []]);
  }
  for (const args of [{ model: '$(id)' }, { effort: 'huge' }, { name: 'lead' }, { project: 'nowhere' }, { prompt: ' ' }]) {
    const app = createApp();
    const result = await app.call('lead', 'start_session', { prompt: 'Do the work', worktree: 'feat/parser', ...args });
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.deepEqual(app.worktrees, [], JSON.stringify(args));
  }
});

// --- start_session: what Claude Code keeps for a folder ---

test("a new Claude session gets the answers Claude Code keeps for its caller's folder, before it starts", async () => {
  const app = createApp();
  await app.start({ worktree: 'feat/parser' });
  await app.start({ folder: '/Users/demo/app-api' });
  await app.start({ cli: 'codex' });
  assert.deepEqual(
    app.carried,
    [
      ['/Users/demo/app', PARSER_WORKTREE, 0],
      ['/Users/demo/app', '/Users/demo/app-api', 1],
    ],
    'none for Codex, which does not read them',
  );
});

test('an answer that cannot be carried never stops the start', async () => {
  const app = createApp();
  app.carry = async () => {
    throw new Error("Claude Code's config is locked");
  };
  assert.equal((await app.start({})).name, 'claude-1');
  assert.equal(app.launches.length, 1);
  assert.equal(app.errors.length, 1);
});
