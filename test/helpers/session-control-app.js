// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app around the core of the tools, faked, that test/session-control*.test.js runs it against.
const srcPaths = require('../../testing/paths');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const realProjects = require(srcPaths.file('projects'));
const { createSessionControl } = require(srcPaths.file('session-control'));
const { createSquadStore } = require(srcPaths.file('squad-store'));
const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));
const { makeMemoryPlanDb } = require('../../testing/memory-plan-db');

// The squads' files, a folder for each app, all removed at the end.
const SQUADS = fs.mkdtempSync(path.join(os.tmpdir(), 'squad-control-'));
after(() => fs.rmSync(SQUADS, { recursive: true, force: true }));
let apps = 0;
const MESSAGE_AT = Date.UTC(2026, 11, 2, 10, 0, 0);

// A folder's settings: what the tools read, and every kind of option a CLI takes.
const SETTINGS = {
  agentSessions: true,
  agentSessionsMaxChildren: 6,
  agentSessionsMaxDepth: 2,
  agentSessionsMaxRunning: 10,
  permissionMode: 'acceptEdits',
  dangerouslySkipPermissions: false,
  allowedTools: 'Read',
  customArgs: '--verbose',
  preLaunchCmd: 'nice',
  addDirs: '/Users/demo/docs',
  model: 'opus',
  effort: 'high',
  worktree: true,
  worktreeName: '',
  codexSandbox: 'workspace-write',
  codexApproval: 'on-request',
  codexModel: 'gpt-demo',
  codexEffort: 'low',
};

const PROJECTS = [
  {
    id: 'p1',
    name: 'App',
    root: '/Users/demo/app',
    status: 'active',
    defaultCwd: null,
    folders: [
      { path: '/Users/demo/app-api', mode: 'in-place' },
      { path: '/Users/demo/shared', mode: 'in-place' },
    ],
    tracks: [
      { id: 't1', name: 'Web', cwd: null },
      { id: 't2', name: 'Api', cwd: '/Users/demo/app-api' },
    ],
  },
  {
    id: 'p2',
    name: 'other',
    root: '/Users/demo/other',
    status: 'active',
    defaultCwd: '/Users/demo/other-code',
    folders: [
      { path: '/Users/demo/other-code', mode: 'in-place' },
      { path: '/Users/demo/other-wt', mode: 'worktree' },
      { path: '/Users/demo/shared', mode: 'in-place' },
      { path: '/Users/demo/common', mode: 'in-place' },
    ],
    tracks: [{ id: 't3', name: 'Web', cwd: '/Users/demo/other-wt' }],
  },
  { id: 'p3', name: 'third', root: '/Users/demo/third', status: 'active', defaultCwd: null, folders: [{ path: '/Users/demo/common', mode: 'in-place' }], tracks: [] },
  { id: 'p4', name: 'Finished', root: '/Users/demo/finished', status: 'done', defaultCwd: null, folders: [{ path: '/Users/demo/third', mode: 'in-place' }], tracks: [] },
];

const emptyRow = (sessionId) => ({
  sessionId,
  name: null,
  archived: 0,
  projectId: null,
  trackId: null,
  launchedBy: null,
  squadId: null,
  squadName: null,
});

/**
 * `folders`: settings of a folder that differ. Hooks: `beforeOpen(spec)` and
 * `afterOpen(id)` run inside a launch, before and after the session exists;
 * `launchFails(spec)` may return the launcher's error or throw.
 */
function createApp({ settings = {}, folders = {}, projectRows = PROJECTS, genUi } = {}) {
  const rows = new Map();
  const cached = new Map();
  const live = new Map();
  const timers = new Map();
  let ids = 0;

  const projectDb = {
    listProjects: () =>
      projectRows.map((project) => {
        const row = { ...project };
        delete row.folders;
        delete row.tracks;
        return row;
      }),
    getProject: (id) => projectRows.find((p) => p.id === id) || null,
    listProjectFolders: (id) => projectRows.find((p) => p.id === id)?.folders || [],
    listTracks: (id) => (projectRows.find((p) => p.id === id)?.tracks || []).map((t) => ({ ...t, projectId: id })),
    getTrack: (id) => projectRows.flatMap((p) => p.tracks.map((t) => ({ ...t, projectId: p.id }))).find((t) => t.id === id) || null,
  };

  const setRow = (id, values) => {
    rows.set(id, { ...emptyRow(id), ...rows.get(id), ...values });
  };
  // The projects' plans, in memory (read_plan, edit_plan, update_plan).
  const planDb = makeMemoryPlanDb();
  let planIds = 0;
  const planStore = createPlanStore({ db: planDb, newId: () => `entry-${++planIds}` });

  const app = {
    rows,
    cached,
    live,
    timers,
    launches: [],
    saved: [],
    stops: [],
    errors: [],
    sessionFolders: new Set(),
    projectSessions: {},
    clisOff: new Set(),
    planDb,
    planStore,
    beforeOpen: async () => {},
    afterOpen: async () => {},
    launchFails: () => null,
    tail: async () => ({ messages: [] }),
    stop: async (id) => {
      app.exit(id);
      return { ok: true };
    },
    agentState: () => null, // what OpenCode's service says (opencode-tools.js state); none here
    stopEnded: () => null, // the stop of an ended session in OpenCode's service (opencode-tools.js stopEnded); none here
    endedStops: [],
    squadsDir: path.join(SQUADS, String(++apps)),
    shown: [], // what show_ui asked to keep
    woken: [], // the wake lines given to squad-delivery.js
    notified: [], // what the user was told (notification-center.ts)
    noTools: new Set(), // running sessions that do not have Axiboard's tools
    worktrees: [], // what worktrees.js's createWorktree was asked to make
    carried: [], // [from, to, launches made before] of each answer of Claude Code carried to a new session's folder
    carry: async () => ({ ok: true, keys: [] }),
    /** As createWorktree: a new branch's worktree next to its repository, attached to the project. */
    makeWorktree: async (_projectId, { repoPath, branch }) => ({
      ok: true,
      worktree: { path: `${repoPath}.worktrees/${branch.replace(/\//g, '-')}`, branch, mainPath: repoPath },
      attached: true,
    }),

    open(id, state = {}) {
      live.set(id, {
        sessionId: id,
        type: 'cli',
        runtime: 'claude',
        projectPath: '/Users/demo/app',
        projectId: null,
        trackId: null,
        busy: false,
        subagents: false,
        attention: false,
        exited: false,
        starting: false,
        startedAt: 1,
        ...state,
      });
    },
    /** A session of a squad, running unless `state` is null. */
    member(id, squadName, launchedBy = null, state = {}) {
      setRow(id, { squadId: 'squad', squadName, launchedBy });
      if (state) app.open(id, state);
    },
    /** The same, of another squad. */
    outsider(id, squadName, launchedBy = null, state = {}) {
      setRow(id, { squadId: 'another-squad', squadName, launchedBy });
      if (state) app.open(id, state);
    },
    row: setRow,
    busy(id, busy) {
      live.get(id).busy = busy;
      app.control.onLiveEvent('cli-busy-state', [id, busy]);
    },
    /** A running session gets another id: live state and rows first, then the event. */
    move(from, to, channel = 'session-forked') {
      const state = live.get(from);
      live.delete(from);
      live.set(to, { ...state, sessionId: to, starting: false });
      const row = rows.get(from);
      if (row) {
        const { projectId, trackId, launchedBy, squadId, squadName } = row;
        setRow(to, { projectId, trackId, launchedBy, squadId, squadName });
        setRow(from, { launchedBy: null, squadId: null, squadName: null });
      }
      for (const other of rows.values()) if (other.launchedBy === from) other.launchedBy = to;
      app.control.onLiveEvent(channel, [from, to]);
    },
    exit(id) {
      live.get(id).exited = true;
      app.control.onLiveEvent('process-exited', [id, 0, null, true]);
      live.delete(id);
    },
    fireTimers() {
      for (const [timer, fn] of [...timers]) {
        timers.delete(timer);
        fn();
      }
    },
    link(id) {
      const { launchedBy, squadId, squadName } = rows.get(id) || emptyRow(id);
      return { launchedBy, squadId, squadName };
    },
    call: (caller, tool, args, context) => app.control.call(caller, tool, args, context),
    /** Start a session that must start; its result. */
    async start(args, caller = 'lead') {
      const result = await app.call(caller, 'start_session', { prompt: 'Do the work', ...args });
      assert.equal(result.ok, true, result.error);
      return result.value;
    },
    /** A start that must be refused; its error. */
    async refused(args, caller = 'lead') {
      const before = app.launches.length;
      const result = await app.call(caller, 'start_session', { prompt: 'Do the work', ...args });
      assert.equal(result.ok, false);
      assert.equal(app.launches.length, before, 'nothing is started');
      assert.deepEqual(app.saved, [], 'nothing is saved');
      return result.error;
    },
  };

  /** A function of the real projects.js, over this app's projects. */
  const realProject =
    (name) =>
    (...args) => {
      realProjects.init({ db: projectDb });
      return realProjects[name](...args);
    };
  app.launchContext = realProject('launchContext');

  app.launch = async (spec, trusted) => {
    app.launches.push({ spec, trusted });
    await app.beforeOpen(spec);
    const error = app.launchFails(spec);
    if (error) return { error };
    ids += 1;
    const id = `new-${ids}`;
    // open-terminal, in one step: the live session, its filing and its link.
    app.open(id, {
      runtime: spec.runtime,
      projectPath: spec.projectPath,
      projectId: spec.projectId || null,
      trackId: spec.trackId || null,
      starting: spec.runtime !== 'claude',
    });
    setRow(id, { projectId: spec.projectId || null, trackId: spec.trackId || null, ...trusted.launch });
    await app.afterOpen(id);
    return { sessionId: id };
  };

  app.control = createSessionControl({
    launcher: { launch: (...args) => app.launch(...args) },
    db: {
      getMeta: (id) => (rows.has(id) ? { ...rows.get(id) } : null),
      getCachedSessionInfo: (id) => cached.get(id) || null,
      setSessionLaunch(id, { launchedBy, squadId, squadName } = {}) {
        const link = { launchedBy: launchedBy || null, squadId: squadId || null, squadName: squadName || null };
        app.saved.push([id, link]);
        setRow(id, link);
      },
      countLaunchedBy: (id) => [...rows.values()].filter((row) => row.launchedBy === id).length,
      squadMembers: (squadId) => [...rows.values()].filter((row) => row.squadId === squadId).map(({ sessionId, squadName, launchedBy }) => ({ sessionId, squadName, launchedBy })),
    },
    projects: {
      listProjects: projectDb.listProjects,
      listProjectFolders: projectDb.listProjectFolders,
      listTracks: projectDb.listTracks,
      resolveScheduleContext: realProject('resolveScheduleContext'),
      isInside: realProjects.isInside,
      listSchedules: () => [],
      createSchedule: (spec) => ({ ok: true, schedule: { id: 'task', runAt: spec.runAt } }),
      listProjectSessions: (id) => app.projectSessions[id] || [],
      hasSessions: (folder) => app.sessionFolders.has(folder),
    },
    liveState: (id) => live.get(id) || null,
    liveStates: () => [...live.values()],
    readTail: (id, n) => app.tail(id, n),
    stopSession: (id) => {
      app.stops.push(id);
      return app.stop(id);
    },
    agentState: (id) => app.agentState(id),
    stopEnded: (id, folder) => {
      app.endedStops.push([id, folder]);
      return app.stopEnded(id, folder);
    },
    settingsFor: (folder) => ({ ...SETTINGS, ...settings, ...folders[folder] }),
    isCliEnabled: (cli) => !app.clisOff.has(cli),
    newId: () => `squad-${++ids}`,
    app: {
      unread: () => [],
      runningTasks: () => [],
      findText: () => [],
      markAgentPrompt: () => {},
      holdAgentTask: () => {},
      ask: () => ({}),
      screen: { isLooking: () => false },
      devices: { targets: () => [{ id: 'p1', name: 'Phone', online: true, ready: true }], send: async () => ({ sent: 1 }) },
      schedules: () => [],
      changes: require('../../testing/manage-app').lazyChanges(),
      activity: require('../../testing/activity-stubs').lazyActivity({ listProjects: projectDb.listProjects, getAllMeta: () => rows, getMeta: (id) => rows.get(id) ?? null, getCachedSessionInfo: (id) => cached.get(id) ?? null }),
    },
    log: { error: (...args) => app.errors.push(args) },
    setTimer: (fn) => {
      const timer = {};
      timers.set(timer, fn);
      return timer;
    },
    clearTimer: (timer) => {
      timers.delete(timer);
    },
    squads: createSquadStore({ dir: app.squadsDir, now: () => MESSAGE_AT }),
    wake: (id, line) => {
      app.woken.push([id, line]);
    },
    hasTools: (id) => !!live.get(id) && !live.get(id).exited && !app.noTools.has(id),
    notify: (id, sent) => {
      app.notified.push([id, sent]);
      return { id: 1 };
    },
    createWorktree: (projectId, spec) => {
      app.worktrees.push([projectId, spec]);
      return app.makeWorktree(projectId, spec);
    },
    carryClaudeAnswers: (from, to) => {
      app.carried.push([from, to, app.launches.length]);
      return app.carry(from, to);
    },
    // show_ui keeps nothing on the disk unless a test brings the real store (genUiFolder).
    genUi: genUi || {
      save: (input) => {
        app.shown.push(input);
        return { ...input, id: 'AAAAAAAAAA', createdAt: 1 };
      },
    },
    plans: {
      read: (id) => {
        const shot = planStore.snapshot(id);
        return { ok: true, text: shot.body, revision: shot.revision, phases: shot.plan.phases, todos: shot.todos };
      },
      editText: (id, edit, sessionId) => planStore.editText(id, edit, sessionId),
      applyOps: (id, ops, sessionId) => planStore.applyOps(id, ops, sessionId),
    },
  });

  // The caller of most tests: a Claude session in p1.
  app.open('lead', { projectId: 'p1', trackId: 't1' });
  setRow('lead', { projectId: 'p1', trackId: 't1' });
  return app;
}

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
const TURNED_OFF = 'Starting sessions is turned off for this folder.';
const NOT_IN_SQUAD = 'That session is not in your squad.';
const NOT_YOURS = 'You can only stop sessions you started, or that they started.';
const FAILED = 'Axiboard could not complete this call.';

// --- Whom a session may reach ---

/** lead → child → grandchild, lead → sibling, and a session of another squad. */
function createSquad() {
  const app = createApp();
  app.row('lead', { squadId: 'squad', squadName: 'lead' });
  app.member('child', 'child', 'lead');
  app.member('grandchild', 'grandchild', 'child');
  app.member('sibling', 'sibling', 'lead');
  app.outsider('stranger', 'stranger', null);
  return app;
}

module.exports = { MESSAGE_AT, SETTINGS, PROJECTS, createApp, soon, NOT_OPEN, TURNED_OFF, NOT_IN_SQUAD, NOT_YOURS, FAILED, createSquad };
