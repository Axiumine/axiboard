// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schedule_task through the control core: the tool is there, its arguments are checked, it goes where start_session would
// go, and it starts nothing now. (The checks of the task itself are in schedule-task.test.js.)
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createSessionControl } = require(srcPaths.file('session-control'));
const { createSquadStore } = require(srcPaths.file('squad-store'));

const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
const TURNED_OFF = 'Starting sessions is turned off for this folder.';
const IN_A_WEEK = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

const PROJECTS = [
  { id: 'p1', name: 'App', root: '/work/app', status: 'active', defaultCwd: null, tracks: [{ id: 't1', name: 'Web', cwd: null }] },
  { id: 'p2', name: 'other', root: '/work/other', status: 'active', defaultCwd: '/work/other-code', tracks: [{ id: 't3', name: 'Web', cwd: '/work/other-wt' }] },
];
const SETTINGS = { agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10 };

/** A control core over a fake app: one running session, 'lead', in project p1 (track t1). */
function createApp({ folders = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-control-'));
  const app = { schedules: [], launches: [], clisOff: new Set(), fails: null, errors: [] };
  const live = new Map([['lead', { sessionId: 'lead', type: 'cli', runtime: 'claude', projectPath: '/work/app', projectId: 'p1', trackId: 't1', exited: false }]]);
  const tracksOf = (id) => (PROJECTS.find((p) => p.id === id)?.tracks || []).map((t) => ({ ...t, projectId: id }));
  app.control = createSessionControl({
    launcher: {
      launch: async (spec) => {
        app.launches.push(spec);
        return { sessionId: 'x' };
      },
    },
    db: {
      getMeta: (id) => (id === 'lead' ? { projectId: 'p1', trackId: 't1', launchedBy: null, squadId: null } : null),
      getCachedSessionInfo: () => null,
      setSessionLaunch: () => {},
      countLaunchedBy: () => 0,
      squadMembers: () => [],
    },
    projects: {
      listProjects: () => PROJECTS.map(({ id, name, root, status, defaultCwd }) => ({ id, name, root, status, defaultCwd })),
      listProjectFolders: () => [],
      listTracks: tracksOf,
      resolveScheduleContext: ({ projectId, trackId }) => {
        const project = PROJECTS.find((p) => p.id === projectId);
        const track = tracksOf(projectId).find((t) => t.id === trackId);
        return { target: { projectPath: track?.cwd || project.defaultCwd || project.root } };
      },
      isInside: (folder, parent) => folder === parent || folder.startsWith(`${parent}/`),
      listProjectSessions: () => [],
      hasSessions: () => false,
      listSchedules: () => app.schedules,
      createSchedule: (spec) => {
        if (app.fails) return { error: app.fails };
        app.schedules.push({ ...spec, enabled: true, lastRunAt: null });
        return { ok: true, schedule: { id: `task-${app.schedules.length}`, runAt: spec.runAt } };
      },
    },
    liveState: (id) => live.get(id) || null,
    liveStates: () => [...live.values()],
    readTail: async () => ({ messages: [] }),
    stopSession: async () => ({ ok: true }),
    settingsFor: (folder) => ({ ...SETTINGS, ...folders[folder] }),
    isCliEnabled: (cli) => !app.clisOff.has(cli),
    newId: () => 'squad-1',
    app: { unread: () => [], runningTasks: () => [], findText: () => [], markAgentPrompt: () => {}, holdAgentTask: () => {} },
    log: { error: (...args) => app.errors.push(args) },
    squads: createSquadStore({ dir, now: () => 0 }),
    wake: () => {},
    hasTools: () => true,
    notify: () => ({ id: 1 }),
    createWorktree: async () => ({ worktree: { path: '/x' } }),
  });
  app.open = (id, state) => live.set(id, { sessionId: id, type: 'cli', runtime: 'claude', exited: false, ...state });
  app.call = (caller, args) => app.control.call(caller, 'schedule_task', { name: 'Job', prompt: 'Do.', at: IN_A_WEEK(), ...args });
  app.cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  return app;
}

test("schedule_task makes a one-shot task in the caller's project and track, and starts nothing now", async (t) => {
  const app = createApp();
  t.after(app.cleanup);
  const at = IN_A_WEEK();
  const result = await app.call('lead', { name: 'Digest', prompt: 'Write the digest.', at });
  assert.deepEqual(result, { ok: true, value: { scheduleId: 'task-1', runsAt: at, project: 'App', folder: '/work/app', cli: 'claude' } });
  assert.deepEqual(app.schedules, [
    {
      name: 'Digest',
      prompt: 'Write the digest.',
      every: 'once',
      runAt: at,
      cli: 'claude',
      catchUp: true,
      projectId: 'p1',
      trackId: 't1',
      enabled: true,
      lastRunAt: null,
    },
  ]);
  assert.deepEqual(app.launches, [], 'nothing is started');
  assert.deepEqual(app.errors, []);
});

test('schedule_task goes where the agent says, like start_session, and to a folder when the caller has no project', async (t) => {
  const app = createApp();
  t.after(app.cleanup);
  assert.equal((await app.call('lead', { project: 'OTHER', track: 'web', cli: 'codex' })).ok, true);
  assert.deepEqual([app.schedules[0].projectId, app.schedules[0].trackId, app.schedules[0].cli], ['p2', 't3', 'codex']);
  assert.equal((await app.call('lead', { projectId: 'p2' })).ok, true);
  assert.deepEqual([app.schedules[1].projectId, app.schedules[1].trackId], ['p2', null]);
  assert.match((await app.call('lead', { project: 'Nowhere' })).error, /No project named "Nowhere"/);
  app.open('loose', { projectPath: '/work/elsewhere' });
  const loose = await app.call('loose', {});
  assert.deepEqual([loose.value.project, loose.value.folder, app.schedules[2].cwd, app.schedules[2].projectId], [null, '/work/elsewhere', '/work/elsewhere', undefined]);
  assert.deepEqual(app.launches, []);
});

test('schedule_task is refused when the tools are off, the CLI is off, or the call is not a running session', async (t) => {
  const app = createApp({ folders: { '/work/other-code': { agentSessions: false } } });
  t.after(app.cleanup);
  const refused = async (args, caller = 'lead') => {
    const result = await app.call(caller, args);
    assert.equal(result.ok, false);
    return result.error;
  };
  assert.equal(await refused({}, 'nobody'), NOT_OPEN);
  assert.equal(await refused({ project: 'other' }), TURNED_OFF, 'in the folder it would run in');
  app.clisOff.add('codex');
  assert.match(await refused({ cli: 'codex' }), /codex is turned off/);
  assert.equal(await refused({ prompt: ' ' }), '"prompt" must not be blank or contain NUL characters.');
  assert.deepEqual(app.schedules, []);
});

test('schedule_task checks the date and what the schedules say', async (t) => {
  const app = createApp();
  t.after(app.cleanup);
  const refused = async (at) => {
    const result = await app.call('lead', { at });
    assert.equal(result.ok, false);
    return result.error;
  };
  assert.match(await refused('2026-12-24'), /^"at" must be a date and time such as 2026-12-24T09:00/);
  assert.equal(await refused('2026-13-45T10:00'), '"at" is not a date that exists.');
  assert.equal(await refused('2999-01-01T00:00'), '"at" is more than a year away.');
  app.fails = 'Pick a time that is still to come';
  assert.equal(await refused('2020-01-01T00:00'), 'Pick a time that is still to come');
  assert.deepEqual(app.schedules, []);
  assert.deepEqual(app.errors, []);
});
