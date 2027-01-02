// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions an app outside Axiboard starts, waits for and stops
// (external/client-sessions.ts), and what became of what it asked the user
// (external/client-requests.ts): nothing starts without a yes to what is shown.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession, createWorld } = require('../testing/manage-app');
const { createExternalApp } = require('../testing/external-app');

const { ClientRequests } = require(srcPaths.file('src/main/external/client-requests'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));
const { Refusal } = require(srcPaths.file('session-control-messages'));
const { MAX_RUNNING } = require(srcPaths.file('src/main/external/client-sessions'));

const WORK = { project: 'App', prompt: 'Fix the parser' };
const NOT_YOURS = /You can only wait for the sessions you started/;

/** An app whose launcher starts sessions in the world. `reply`: the user's answer, none when undefined. */
function make(spec = {}, { reply, given = {} } = {}) {
  const world = createWorld({ permissionMode: null });
  if (reply !== undefined) world.reply = () => reply;
  const launches = [];
  const launcher = {
    launch: async (what, { launch }) => {
      launches.push({ what, launch });
      const id = `new-${launches.length}`;
      addSession(world, id, { ...launch, live: { busy: true } });
      return { sessionId: id };
    },
  };
  const stops = [];
  const stopSession = async (id) => {
    stops.push(id);
    world.live.delete(id);
    return { ok: true };
  };
  return { ...createExternalApp(spec, { world, given: { launcher, stopSession, ...given } }), launches, stops };
}

/** Until the app's question is open. */
async function openQuestion({ world }) {
  while (!world.questions.length) await new Promise(setImmediate);
  return world.questions.at(-1);
}
const detailsOf = (question) => Object.fromEntries(question.details.map(({ label, value }) => [label, value]));

test('a yes starts the session in the project, as one of the app', async () => {
  const app = make({}, { reply: true });
  const answer = await app.use('start_session', { ...WORK, name: 'parser', model: 'opus', effort: 'high' });
  assert.deepEqual([answer.status, answer.result], ['done', { sessionId: 'new-1', name: 'parser', project: 'App', folder: '/Users/demo/app' }]);
  const [{ what, launch }] = app.launches;
  assert.deepEqual([what.mode, what.projectPath, what.projectId, what.trackId, what.runtime], ['new', '/Users/demo/app', 'app', null, 'claude']);
  assert.match(what.initialPrompt, /Fix the parser/);
  assert.deepEqual([what.options.model, what.options.effort], ['opus', 'high']);
  assert.deepEqual(launch, { launchedBy: `client:${app.client.id}`, squadId: app.client.id, squadName: 'parser' });
});

test('who does the work, in the settings, is not for the sessions an app outside starts', async () => {
  const [before, now] = [make({}, { reply: true }), make({}, { reply: true })];
  Object.assign(now.world.settings, { workSessionsProvider: 'codex', workSessionsModel: 'gpt-mine', workSessionsEffort: 'ultra' });
  for (const app of [before, now]) await app.use('start_session', WORK);
  assert.equal(now.launches[0].what.runtime, 'claude');
  assert.deepEqual(now.launches[0].what, before.launches[0].what);
});

test('the question has all of the session: where, with what, and the whole prompt', async () => {
  const app = make({}, { reply: false });
  Object.assign(app.world.settings, { permissionMode: 'acceptEdits', addDirs: '/Users/demo/docs', chrome: true });
  await app.use('start_session', { ...WORK, name: 'parser', model: 'opus', effort: 'high' });
  const [question] = app.world.questions;
  assert.deepEqual([question.sessionId, question.client, question.title], [`client:${app.client.id}`, 'Claude web', 'Start a Claude session']);
  const details = detailsOf(question);
  assert.match(details.Project, /App/);
  assert.deepEqual([details.Folder, details.Name, details.Model, details.Effort, details.Prompt], ['/Users/demo/app', 'parser', 'opus', 'high', 'Fix the parser']);
  assert.match(details.Permissions, /^Accept Edits/i);
  const said = JSON.stringify(question.details);
  assert.match(said, /\/Users\/demo\/docs/);
  assert.match(said, /"yes"/, 'a switch that is on');
});

test('permissions that ask nothing are said loud, the others as the settings word them', async () => {
  const permissions = async (settings) => {
    const app = make({}, { reply: false });
    Object.assign(app.world.settings, settings);
    await app.use('start_session', WORK);
    const details = detailsOf(app.world.questions[0]);
    assert.deepEqual([details.Name, details.Model, details.Effort], [undefined, "Claude's default", undefined]);
    return details.Permissions;
  };
  assert.match(await permissions({ dangerouslySkipPermissions: true }), /^ALL SKIPPED/);
  assert.match(await permissions({ permissionMode: 'bypassPermissions' }), /^ALL SKIPPED/);
  assert.equal(await permissions({ permissionMode: null }), "Claude Code's own setting: Axiboard adds nothing. Recent versions start in Auto");
  assert.equal(await permissions({ permissionMode: 'default' }), 'Manual: Asks before most edits, commands and network use');
});

test('a no starts nothing, and is told as a no', async () => {
  const app = make({}, { reply: false });
  assert.equal((await app.use('start_session', WORK)).status, 'refused');
  assert.equal(app.launches.length, 0);
});

test('an answer that comes later starts it all the same, and check_request tells', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = make();
  const call = app.use('start_session', WORK);
  const question = await openQuestion(app);
  t.mock.timers.tick(60_000);
  const waiting = await call;
  assert.equal(waiting.status, 'waiting');
  assert.ok((await app.refused('start_session', WORK)).includes(`already waits for the user ("requestId": "${waiting.requestId}")`));
  const checking = app.use('check_request', { requestId: waiting.requestId, waitSeconds: 5 });
  await new Promise(setImmediate);
  t.mock.timers.tick(5000);
  assert.equal((await checking).status, 'waiting');
  app.host.app.confirmations().answer(question.id, true);
  const done = await app.use('check_request', { requestId: waiting.requestId, waitSeconds: 30 });
  assert.deepEqual([done.status, done.result.sessionId], ['done', 'new-1']);
});

test('what cannot start is refused before the user is asked', async () => {
  const refusal = async (change, args = WORK, given = {}) => {
    const app = make({}, { given });
    change(app.world, app);
    const error = await app.refused('start_session', args);
    assert.equal(app.world.questions.length, 0);
    return error;
  };
  const nothing = () => {};
  assert.match(await refusal(nothing, { project: 'Shop', prompt: 'x' }), /No project named "Shop"/);
  assert.match(await refusal(nothing, { ...WORK, prompt: '   ' }), /"prompt" must not be blank/);
  assert.match(await refusal(nothing, { ...WORK, effort: 'huge' }), /effort/);
  assert.match(await refusal(nothing, { ...WORK, name: 'lead' }), /"lead" is already used/);
  assert.match(
    await refusal((world) => {
      world.projects[0].status = 'done';
    }),
    /only the user can open it again/,
  );
  assert.match(await refusal(nothing, WORK, { isCliEnabled: () => false }), /Claude is turned off/);
  assert.match(
    await refusal((world) => {
      world.settings.agentSessions = false;
    }),
    /turned off for this folder/,
  );
  assert.match(
    await refusal((world) => {
      world.settings.agentSessionsMaxRunning = 0;
    }),
    /^As many sessions as the user allows are already running/,
  );
  assert.match(
    await refusal(
      (world) => {
        world.settings.agentSessionsQuotaPercent = 80;
      },
      WORK,
      { usage: async () => ({ sessionPercent: 90, weekPercent: 10, resetsAt: null }) },
    ),
    /90% of the 5-hour limit/,
  );
  assert.match(
    await refusal((_world, app) => {
      const { projects } = app.host;
      projects.resolveScheduleContext = () => ({ error: 'The folder is gone.', target: { projectPath: '' } });
    }),
    /The folder is gone/,
  );
});

test('the limit of all sessions does not tell how many run in projects it does not see', async () => {
  const app = make();
  app.world.settings.agentSessionsMaxRunning = 1;
  for (const id of ['s1', 's2']) addSession(app.world, id, { project: 'shop', launchedBy: 'stranger' });
  assert.doesNotMatch(await app.refused('start_session', WORK), /\d/);
});

test('a project that is starred, or changes in what the question does not show, still starts', async () => {
  const app = make();
  const call = app.use('start_session', WORK);
  const question = await openQuestion(app);
  Object.assign(app.world.projects[0], { starred: 1, modified: 'later', icon: 'x' });
  app.host.app.confirmations().answer(question.id, true);
  assert.equal((await call).status, 'done');
  assert.equal(app.launches.length, 1);
});

test('an app has three running at most; those that ended do not count', async () => {
  const app = make({}, { reply: true });
  for (let i = 0; i < 3; i += 1) assert.equal((await app.use('start_session', WORK)).status, 'done');
  assert.deepEqual(
    app.launches.map(({ launch }) => launch.squadName),
    ['claude-1', 'claude-2', 'claude-3'],
  );
  assert.equal(MAX_RUNNING, 3);
  assert.match(await app.refused('start_session', WORK), /3 sessions you started are already running \(limit 3\)/);
  app.world.live.get('new-1').exited = true;
  assert.equal((await app.use('start_session', WORK)).status, 'done');
});

test('what changed while the user read is not started', async () => {
  const change = async (act) => {
    const app = make();
    app.world.reply = () => {
      act(app);
      return true;
    };
    const { status, message } = await app.use('start_session', WORK);
    assert.deepEqual([status, app.launches.length], ['failed', 0]);
    return message;
  };
  assert.match(
    await change((app) => {
      app.world.settings.permissionMode = 'bypassPermissions';
    }),
    /settings of the folder changed/,
  );
  assert.match(
    await change((app) => {
      app.change({ level: 'plan' });
    }),
    /may not use Axiboard any more/,
  );
  assert.match(
    await change((app) => {
      app.clients.remove(app.client.id);
    }),
    /may not use Axiboard any more/,
  );
  assert.match(
    await change((app) => {
      app.change({ projectIds: ['shop'] });
    }),
    /No project named "App"/,
  );
});

test('a launch that fails says why, and a fault is not told in the answer', async () => {
  const failing = make({}, { reply: true, given: { launcher: { launch: async () => ({ error: 'No such model.' }) } } });
  assert.deepEqual((({ status, message }) => [status, message])(await failing.use('start_session', WORK)), ['failed', 'No such model.']);
  const broken = make(
    {},
    {
      reply: true,
      given: {
        launcher: {
          launch: async () => {
            throw new Error('spawn');
          },
        },
      },
    },
  );
  const { status, message } = await broken.use('start_session', WORK);
  assert.equal(status, 'failed');
  assert.doesNotMatch(message, /spawn/);
  assert.match(String(broken.world.errors[0]), /start_session,Error: spawn/);
});

test('a call that is given up before the question asks nothing', async () => {
  const app = make();
  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(await app.call('start_session', WORK, { signal: controller.signal }), { ok: false, error: 'The call was cancelled.' });
  assert.equal(app.world.questions.length, 0);
});

test('it waits for the sessions it started, and stops them; no others', async () => {
  const app = make({}, { reply: true });
  await app.use('start_session', WORK);
  const pending = await app.call('wait_for_sessions', { sessionIds: ['new-1'], timeoutSeconds: 1 });
  assert.deepEqual([pending.value.timedOut, pending.value.pending.length], [true, 1]);
  app.world.live.get('new-1').exited = true;
  const done = await app.use('wait_for_sessions', { sessionIds: ['new-1'], until: 'exited', timeoutSeconds: 1 });
  assert.equal(done.done.length, 1);
  app.world.live.get('new-1').exited = false;
  const controller = new AbortController();
  const given = app.call('wait_for_sessions', { sessionIds: ['new-1'] }, { signal: controller.signal });
  controller.abort();
  assert.deepEqual(await given, { ok: false, error: 'The call was cancelled.' });
  assert.deepEqual(await app.use('stop_session', { sessionId: 'new-1' }), { stopped: true });
  assert.deepEqual(app.stops, ['new-1']);
  for (const sessionId of ['lead', 'stranger', 'nobody']) {
    assert.match(await app.refused('stop_session', { sessionId }), NOT_YOURS);
    assert.match(await app.refused('wait_for_sessions', { sessionIds: [sessionId] }), NOT_YOURS);
  }
  app.change({ projectIds: ['shop'] });
  assert.match(await app.refused('stop_session', { sessionId: 'new-1' }), NOT_YOURS, 'in a project it does not see any more');
});

/** The requests alone, over real questions, with a clock of their own. */
function requestsOnly() {
  const world = { now: 0, errors: [], open: [] };
  const confirmations = new Confirmations({
    changed: (open) => {
      world.open = open;
    },
  });
  world.confirmations = confirmations;
  world.requests = new ClientRequests({ confirmations: () => confirmations, log: { error: (...args) => world.errors.push(args) }, now: () => world.now });
  world.ask = (id, act = async () => 'result') => world.requests.ask({ id, name: 'Claude' }, { tool: 'start_session', title: 'Start', details: [] }, act);
  world.state = (id, requestId, seconds = 5, signal = undefined) => world.requests.stateOf(id, requestId, { seconds, signal });
  return world;
}

test("a request is its app's alone, and is forgotten an hour after it ended", async () => {
  const world = requestsOnly();
  const id = world.ask('a');
  await assert.rejects(world.state('b', id), Refusal);
  world.confirmations.answer(world.open[0].id, true);
  assert.deepEqual(await world.state('a', id), { requestId: id, status: 'done', result: 'result' });
  world.now = 60 * 60 * 1000;
  assert.equal((await world.state('a', id)).status, 'done');
  world.now += 1;
  await assert.rejects(world.state('a', id), /no request with this id/);
});

test('a question nobody answered, or that was closed, did nothing', async () => {
  const world = requestsOnly();
  const id = world.ask('a', assert.fail);
  world.confirmations.closeAll();
  assert.equal((await world.state('a', id)).status, 'expired');
});

test('a wait ends when its call is given up, before it or during it', async () => {
  const world = requestsOnly();
  const id = world.ask('a');
  const controller = new AbortController();
  const waiting = world.state('a', id, 60, controller.signal);
  controller.abort();
  assert.equal((await waiting).status, 'waiting');
  assert.equal((await world.state('a', id, 60, controller.signal)).status, 'waiting');
  world.confirmations.closeAll();
});

test("an app that is forgotten has its question closed and nothing kept; another one's stays", async () => {
  const world = requestsOnly();
  const [mine, other] = [world.ask('a', assert.fail), world.ask('b')];
  world.requests.forget('a');
  assert.deepEqual(
    world.open.map(({ sessionId }) => sessionId),
    ['client:b'],
  );
  await assert.rejects(world.state('a', mine), Refusal);
  assert.equal((await world.state('b', other, 0)).status, 'waiting');
  world.confirmations.closeAll();
});

test('a question of the app that is not of this list still holds back another', () => {
  const world = requestsOnly();
  world.confirmations.request({ sessionId: 'client:a', from: 'x', tool: 'x', title: 'x', details: [] });
  assert.throws(() => world.ask('a'), /already waits for the user\. Go on/);
  world.confirmations.closeAll();
});

test('with the clock of the computer', async () => {
  const confirmations = new Confirmations({ changed() {} });
  const requests = new ClientRequests({ confirmations: () => confirmations, log: { error() {} } });
  const id = requests.ask({ id: 'a', name: 'Claude' }, { tool: 't', title: 'T', details: [] }, async () => 1);
  confirmations.answer(confirmations.list()[0].id, false);
  assert.equal((await requests.stateOf('a', id, { seconds: 1, signal: undefined })).status, 'refused');
});
