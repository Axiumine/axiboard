// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session with resume or forkFrom (manage/resume-session.ts): what is
// launched, who it is then filed under, what counts against the limits and
// what is refused. The core and the modules under it are the real ones; the
// launcher records what it is asked and files the link, as open-terminal does.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { APP, SHOP, addSession, createManageApp, createWorld } = require('../testing/manage-app');

const OTHER = '/Users/demo/loose';

/** A world with a closed child of the lead, and the launches made. `answer` replaces what the launcher says. */
function setUp({ settings = {}, answer, ...given } = {}) {
  const world = createWorld({ agentSessionsRead: 'all', ...settings });
  addSession(world, 'done', { squadId: 'squad', squadName: 'tester', launchedBy: 'lead', live: null });
  addSession(world, 'mine', { live: null });
  const launches = [];
  const carried = [];
  const launcher = {
    async launch(spec, trusted) {
      assert.equal(trusted.renewTrust, true, 'a session asks: the trust of the attached folders is renewed');
      launches.push({ ...spec, launch: trusted.launch });
      const sessionId = spec.mode === 'resume' ? spec.sessionId : `fork-${launches.length}`;
      if (answer) return answer(sessionId);
      world.rows.set(sessionId, { sessionId, ...world.rows.get(sessionId), ...trusted.launch });
      return { sessionId };
    },
  };
  const app = createManageApp(world, {
    launcher,
    carryClaudeAnswers: async (from, to) => {
      carried.push([from, to]);
    },
    ...given,
  });
  const resume = (sessionId, args) => app.use('start_session', { prompt: 'Go on', resume: sessionId, ...args });
  const fork = (sessionId, args) => app.use('start_session', { prompt: 'Try it', forkFrom: sessionId, ...args });
  const refused = (args, caller) => app.refused('start_session', { prompt: 'Go on', ...args }, caller);
  return { ...app, launches, carried, resume, fork, refused };
}

test('resume: a closed session of the squad goes on with the prompt, under the link it had', async () => {
  const app = setUp();
  const result = await app.resume('done');
  assert.deepEqual(result, { sessionId: 'done', name: 'tester', projectId: 'app', projectName: 'App', folder: APP, cli: 'claude' });
  const [{ mode, sessionId, initialPrompt, launch, options }] = app.launches;
  assert.deepEqual(
    { mode, sessionId, initialPrompt, launch },
    {
      mode: 'resume',
      sessionId: 'done',
      initialPrompt: 'Task:\nGo on',
      launch: { launchedBy: 'lead', squadId: 'squad', squadName: 'tester' },
    },
  );
  assert.equal(options.worktree, false);
  assert.deepEqual(app.carried, [[APP, APP]]);
});

test('resume: a session of the squad is not one more child, but the other limits hold', async () => {
  const app = setUp({ settings: { agentSessionsMaxChildren: 2 } });
  assert.equal((await app.resume('done')).name, 'tester');
  assert.equal(await app.refused({ resume: 'mine' }), 'This session has already started 2 sessions (limit 2).');
  app.world.settings.agentSessionsMaxRunning = 1;
  assert.equal(await app.refused({ resume: 'done' }), '1 sessions started by sessions are already running (limit 1).');
  app.world.settings.agentSessionsMaxRunning = 10;
  app.world.settings.agentSessionsMaxDepth = 1;
  assert.equal(await app.refused({ resume: 'done' }, 'child'), 'Sessions started this deep cannot start more (limit 1).');
});

test('resume and fork: the usage limit of the account the session runs on holds too', async () => {
  const asked = [];
  const usage = async (cli, projectId) => {
    asked.push([cli, projectId]);
    return { sessionPercent: 91, weekPercent: 10, resetsAt: null };
  };
  const app = setUp({ settings: { agentSessionsQuotaPercent: 90 }, usage });
  assert.match(await app.refused({ resume: 'done' }), /at 91% of the 5-hour limit/);
  assert.match(await app.refused({ forkFrom: 'mine' }), /from 90%/);
  assert.deepEqual(asked, [
    ['claude', 'app'],
    ['claude', 'app'],
  ]);
  assert.deepEqual(app.launches, []);
});

test('resume: nothing goes on when the call is cancelled while the usage is read', async () => {
  const cancelled = new AbortController();
  const usage = async () => {
    cancelled.abort();
    return { sessionPercent: 1, weekPercent: 1, resetsAt: null };
  };
  const app = setUp({ settings: { agentSessionsQuotaPercent: 90 }, usage });
  const result = await app.control.call('lead', 'start_session', { prompt: 'Go on', resume: 'done' }, { signal: cancelled.signal });
  assert.deepEqual(result, { ok: false, error: 'The call was cancelled.' });
  assert.deepEqual(app.launches, []);
});

test('resume: a session with no squad becomes one more child, filed under the caller', async () => {
  const app = setUp();
  const { name } = await app.resume('mine', { name: 'helper' });
  assert.equal(name, 'helper');
  assert.deepEqual(app.launches[0].launch, { launchedBy: 'lead', squadId: 'squad', squadName: 'helper' });
});

test('a caller that had no squad gets one, as its lead', async () => {
  for (const args of [{ resume: 'mine' }, { forkFrom: 'mine' }]) {
    const app = setUp();
    const made = await app.use('start_session', { prompt: 'Go on', ...args }, 'neighbour');
    assert.equal(made.name, 'claude-1');
    assert.deepEqual(app.launches[0].launch, { launchedBy: 'neighbour', squadId: 'new-squad', squadName: 'claude-1' });
    const { squadId, squadName, launchedBy } = app.world.rows.get('neighbour');
    assert.deepEqual({ squadId, squadName, launchedBy }, { squadId: 'new-squad', squadName: 'lead', launchedBy: null });
  }
});

test('forkFrom: a new child with the source conversation, in its folder, with the options of that folder', async () => {
  const app = setUp();
  app.world.rows.set('stranger', { sessionId: 'stranger', projectId: 'shop', squadId: 'other', squadName: 'lead' });
  const result = await app.fork('stranger');
  assert.deepEqual(result, { sessionId: 'fork-1', name: 'claude-1', projectId: 'shop', projectName: 'Shop', folder: SHOP, cli: 'claude' });
  const [{ mode, sessionId, initialPrompt, launch, options }] = app.launches;
  assert.deepEqual(
    { mode, sessionId, initialPrompt, launch },
    {
      mode: 'fork',
      sessionId: 'stranger',
      initialPrompt: 'Task:\nTry it',
      launch: { launchedBy: 'lead', squadId: 'squad', squadName: 'claude-1' },
    },
  );
  assert.equal(options.worktree, false, 'Claude would make a worktree it cannot resume from');
  assert.deepEqual(app.carried, [[APP, SHOP]]);
});

test('forkFrom: Codex forks too, an open session as well, and each fork is one more child', async () => {
  const app = setUp({ settings: { agentSessionsMaxChildren: 3 } });
  app.world.cached.get('neighbour').runtime = 'codex';
  assert.equal((await app.fork('neighbour', { name: 'second', model: 'gpt-5' })).cli, 'codex');
  assert.equal(app.launches[0].options.codexModel, 'gpt-5');
  assert.deepEqual(app.carried, [], 'only Claude keeps answers for a folder');
  assert.equal(await app.refused({ forkFrom: 'neighbour' }), 'This session has already started 3 sessions (limit 3).');
});

test('a session in a folder of no project can be gone on with only from that folder', async () => {
  const app = setUp();
  app.world.cached.get('mine').projectPath = OTHER;
  assert.equal(await app.refused({ resume: 'mine' }), `The folder of that session, ${OTHER}, is not in a project any more.`);
  addSession(app.world, 'loose', { project: null, folder: OTHER });
  assert.equal((await app.use('start_session', { prompt: 'Go on', resume: 'mine' }, 'loose')).folder, OTHER);
});

test('what cannot be resumed or forked is refused in words, and nothing is launched', async () => {
  const app = setUp();
  const { world } = app;
  addSession(world, 'starting', { live: { starting: true } });
  addSession(world, 'archived', { live: null, archived: 1 });
  addSession(world, 'open-code', { live: null });
  world.cached.get('open-code').runtime = 'opencode';
  addSession(world, 'elsewhere', { live: null, squadId: 'other', squadName: 'dev' });
  addSession(world, 'blank');
  world.cached.delete('blank');
  for (const [args, error] of [
    [{ resume: 'done', forkFrom: 'done' }, 'Give "resume" or "forkFrom", not both.'],
    [{ resume: 'done', folder: APP }, '"folder" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ forkFrom: 'done', cli: 'codex' }, '"cli" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ resume: 'done', project: 'Shop' }, '"project" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ forkFrom: 'done', projectId: 'shop' }, '"projectId" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ resume: 'done', track: 'Parser' }, '"track" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ resume: 'done', trackId: 't1' }, '"trackId" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ forkFrom: 'done', worktree: 'feat/x' }, '"worktree" does not go with "resume" or "forkFrom": the session keeps its own folder and CLI.'],
    [{ resume: 'done', name: 'again' }, 'That session is already in your squad and keeps its name: leave "name" out.'],
    [{ resume: 'nobody' }, 'There is no session with this id.'],
    [{ resume: 'starting' }, 'That session is still starting.'],
    [{ forkFrom: 'starting' }, 'That session is still starting.'],
    [{ resume: 'neighbour' }, 'That session is already open, so the prompt would be lost. Send it a message if it is in your squad, or use "forkFrom".'],
    [{ resume: 'lead' }, 'That session is already open, so the prompt would be lost. Send it a message if it is in your squad, or use "forkFrom".'],
    [{ resume: 'archived' }, 'That session is archived. The user can unarchive it.'],
    [{ forkFrom: 'archived' }, 'That session is archived. The user can unarchive it.'],
    [{ forkFrom: 'blank' }, 'That session has no conversation to go on with yet.'],
    [{ forkFrom: 'open-code' }, 'OpenCode sessions cannot be forked.'],
    [{ resume: 'elsewhere' }, 'That session is in another squad, and resume would move it to yours. Use "forkFrom".'],
  ])
    assert.equal(await app.refused(args), error, JSON.stringify(args));
  assert.deepEqual(app.launches, []);
});

test('a session does not resume the one that started it', async () => {
  const app = setUp();
  app.world.live.delete('lead');
  assert.equal(await app.refused({ resume: 'lead' }, 'child'), 'That session started you: it cannot become a session you started. Use "forkFrom".');
});

test('the reading level, the CLIs that are on and the switch of the source folder hold', async () => {
  const app = setUp({ settings: { agentSessionsRead: 'squad' } });
  assert.equal(await app.refused({ forkFrom: 'stranger' }), 'That session is not in your squad. The user decides what sessions can read in Settings › CLIs & sessions.');
  const off = setUp({ isCliEnabled: (cli) => cli !== 'claude' });
  assert.equal(await off.refused({ resume: 'done' }), "Claude is turned off in Axiboard's settings.");
  const perFolder = setUp({ settingsFor: (folder) => ({ ...perFolder.world.settings, agentSessions: folder !== SHOP }) });
  assert.equal(await perFolder.refused({ forkFrom: 'stranger' }), 'Starting sessions is turned off for this folder.');
  assert.deepEqual([app.launches, off.launches, perFolder.launches], [[], [], []]);
});

test('a launch that fails, or finds the session open meanwhile, is said', async () => {
  const failed = setUp({ answer: () => ({ error: 'no window' }) });
  assert.equal(await failed.refused({ resume: 'done' }), 'no window');
  const late = setUp({ answer: (sessionId) => ({ sessionId, alreadyRunning: true }) });
  assert.equal(await late.refused({ resume: 'mine' }), 'That session was opened meanwhile, and the prompt was not sent. Send it a message if it is in your squad.');
});

test('the caller may get its real id while the session starts', async () => {
  for (const args of [{ forkFrom: 'done' }, { resume: 'done' }]) {
    const app = setUp({
      answer: (sessionId) => {
        app.world.rows.set('lead-real', { ...app.world.rows.get('lead'), sessionId: 'lead-real' });
        app.world.live.set('lead-real', { ...app.world.live.get('lead'), sessionId: 'lead-real' });
        app.world.live.delete('lead');
        app.control.onLiveEvent('session-detected', ['lead', 'lead-real']);
        return { sessionId };
      },
    });
    app.world.rows.get('done').launchedBy = 'child';
    const { sessionId } = await app.use('start_session', { prompt: 'Go on', ...args });
    // A fork is the caller's own child; a resumed member keeps who started it.
    assert.equal(app.world.rows.get(sessionId).launchedBy, args.resume ? 'child' : 'lead-real');
  }
});

test('a member that no session started is filed under the one that resumes it', async () => {
  const app = setUp();
  addSession(app.world, 'joined', { squadId: 'squad', squadName: 'joined', live: null });
  assert.equal((await app.resume('joined')).name, 'joined');
  assert.deepEqual(app.launches[0].launch, { launchedBy: 'lead', squadId: 'squad', squadName: 'joined' });
});

test("a member the user started, from the phone or by voice, is a session's own once one goes on with it", async () => {
  for (const origin of ['user:phone', 'user:voice']) {
    const app = setUp();
    addSession(app.world, 'phoned', { squadId: 'squad', squadName: 'head', launchedBy: origin, live: null });
    await app.resume('phoned');
    assert.deepEqual(app.launches[0].launch, { launchedBy: 'lead', squadId: 'squad', squadName: 'head' }, `${origin}: the limits count it, and it is not the user's any more`);
  }
});

test("a row from before the CLI was recorded is Claude's, and a session in no project says so", async () => {
  const app = setUp();
  addSession(app.world, 'loose', { project: null, folder: OTHER, live: null });
  delete app.world.cached.get('loose').runtime;
  addSession(app.world, 'there', { project: null, folder: OTHER });
  const made = await app.use('start_session', { prompt: 'Go on', resume: 'loose' }, 'there');
  assert.deepEqual([made.cli, made.projectId, made.projectName], ['claude', null, null]);
});
