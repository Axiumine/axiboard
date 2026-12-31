// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The core of Axiboard's tools (session-control.ts) over two projects and a few
// sessions, for the tests of the tools that look at Axiboard itself: what the
// app would give (its handlers, its marks, its windows) is what a test puts in
// `world`. The core, the squads and the modules under it are the real ones.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/session-control')} */
const { createSessionControl } = require(srcPaths.file('session-control'));
/** @type {typeof import('../src/main/squad-store')} */
const { createSquadStore } = require(srcPaths.file('squad-store'));
/** @type {typeof import('../src/main/activity/service')} */
const { ActivityService } = require(srcPaths.file('src/main/activity/service'));
/** @type {typeof import('../src/main/manage/change-log')} */
const { ChangeLog } = require(srcPaths.file('src/main/manage/change-log'));
/** @type {typeof import('../src/main/manage/confirmations')} */
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));
const { memoryDatabase } = require('./memory-sqlite');

const APP = '/Users/demo/app';
const SHOP = '/Users/demo/shop';
const SETTINGS = { agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10, agentSessionsRead: 'squad' };
/** @type {string[]} */
const dirs = [];
/** @typedef {import('./manage-world').World} World */
/** @typedef {import('./manage-world').Deps} Deps */
/** A part the world has, that a test may have taken away. @template T @param {T | undefined} value */
function present(value) {
  if (value === undefined) throw new TypeError('the world has no such part');
  return value;
}
/** The world keeps no schedules: a test of them brings its own app. */
const noSchedules = () => {
  throw new TypeError('this app keeps no schedules');
};
process.on('exit', () => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** A session of the app: its row, what is known of its conversation, and, unless `live` is null, its live state. */
function addSession(/** @type {World} */ world, /** @type {string} */ id, /** @type {import('./manage-world').SessionSpec} */ { project = 'app', title = `Title of ${id}`, live = {}, folder, ...meta } = {}) {
  const projectPath = folder ?? (project === 'shop' ? SHOP : APP);
  world.rows.set(id, { sessionId: id, projectId: project, ...meta });
  world.cached.set(id, { sessionId: id, aiTitle: title, runtime: 'claude', projectPath, modified: '2026-01-02T03:04:05.000Z' });
  if (live) world.live.set(id, { sessionId: id, type: 'cli', runtime: 'claude', projectPath, busy: false, subagents: false, attention: false, exited: false, starting: false, ...live });
}

/** What the app has, to begin with: a lead with a child, another session of its project, and one of another project. */
function createWorld(/** @type {Partial<World['settings']>} */ settings = {}) {
  /** @type {World} */
  const world = {
    settings: { ...SETTINGS, ...settings },
    rows: new Map(),
    cached: new Map(),
    live: new Map(),
    projects: [
      { id: 'app', name: 'App', root: APP, status: 'active' },
      { id: 'shop', name: 'Shop', root: SHOP, status: 'active' },
      { id: 'old', name: 'Old', root: '/Users/demo/old', status: 'done' },
    ],
    folders: { app: [{ path: '/Users/demo/app-api', mode: 'in-place' }] },
    tracks: { app: [{ id: 't1', name: 'Parser' }] },
    plans: {},
    messages: {},
    asked: [],
    errors: [],
    /** The answers of the app's own handlers, by channel. */
    handlers: {},
    unread: [],
    alerts: [],
    place: null,
    tasks: [],
    schedules: [],
    notifications: [],
    found: () => [],
    looking: null,
    ownWindows: [],
    pendingDiffs: [],
    shown: [],
    questions: [],
    taskFiles: {},
    marked: [],
    devices: [{ id: 'p1', name: 'Phone', online: true, ready: true }],
    sends: [],
  };
  addSession(world, 'lead', { squadId: 'squad', squadName: 'lead', trackId: 't1' });
  addSession(world, 'child', { squadId: 'squad', squadName: 'dev', launchedBy: 'lead' });
  addSession(world, 'neighbour');
  addSession(world, 'stranger', { project: 'shop' });
  return world;
}

/** @returns {Deps['db']} */
function dbOf(/** @type {World} */ world) {
  return {
    getMeta: (id) => world.rows.get(id) ?? null,
    getCachedSessionInfo: (id) => world.cached.get(id) ?? null,
    setSessionLaunch: (id, link) => {
      world.rows.set(id, { sessionId: id, ...world.rows.get(id), ...link });
    },
    countLaunchedBy: (id) => [...world.rows.values()].filter((row) => row.launchedBy === id).length,
    squadMembers: (squadId) => [...world.rows.values()].filter((row) => row.squadId === squadId).map(({ sessionId, squadName }) => ({ sessionId, squadName: squadName ?? '' })),
  };
}

/** @returns {Deps['projects']} */
function projectsOf(/** @type {World} */ world) {
  const inside = (/** @type {string} */ folder, /** @type {string} */ parent) => folder === parent || folder.startsWith(`${parent}/`);
  return {
    listSchedules: noSchedules,
    createSchedule: noSchedules,
    listProjects: () => world.projects,
    listProjectFolders: (id) => world.folders[id] ?? [],
    listTracks: (id) => world.tracks[id] ?? [],
    resolveScheduleContext: ({ projectId, cwd }) => ({ target: { projectPath: projectId ? present(world.projects.find((row) => row.id === projectId)).root : String(cwd) } }),
    isInside: inside,
    listProjectSessions: (id, archived) => [...world.rows.values()].filter((row) => row.projectId === id && (archived || !row.archived)).map((row) => ({ ...world.cached.get(row.sessionId), ...row })),
    hasSessions: () => false,
  };
}

/** What the agents of the world did: nothing, until a test writes something in its store. */
/** @returns {import('./manage-world').ActivitySource} */
function activityOf(/** @type {World} */ world) {
  /** @type {ConstructorParameters<typeof ActivityService>[0]['db']} */
  const db = {
    listProjects: () => world.projects,
    getAllMeta: () => world.rows,
    getMeta: (id) => world.rows.get(id) ?? null,
    getCachedSessionInfo: (id) => world.cached.get(id) ?? null,
  };
  const service = new ActivityService({ database: memoryDatabase(), db, todosOf: (id) => present(world.plans)[id]?.todos ?? [], progress: () => null });
  return { service, readText: async (action) => world.actionTexts?.[action.callId] ?? { input: null, output: null } };
}

/** A log of changes of its own, made when it is first asked for. */
function lazyChanges() {
  /** @type {import('../src/main/manage/change-log').ChangeLog | undefined} */
  let log;
  return () => (log ??= new ChangeLog(memoryDatabase()));
}

/** The questions to the user. A test reads them in `questions` and answers with `reply`: none is an answer until it does. */
function confirmationsOf(/** @type {World} */ world) {
  const seen = /** @type {Set<string>} */ (new Set());
  const confirmations = new Confirmations({
    changed: (open) => {
      for (const question of open.filter((one) => !seen.has(one.id))) {
        seen.add(question.id);
        world.questions.push(question);
        queueMicrotask(() => {
          const yes = world.reply?.(question);
          if (yes !== undefined) confirmations.answer(question.id, yes);
        });
      }
    },
  });
  return confirmations;
}

/** What the wiring gives the core of the app (app/session-control-wiring.ts). */
/** @returns {import('./manage-world').ManageSources} */
function sourcesOf(/** @type {World} */ world) {
  /** @returns {value is (...args: unknown[]) => unknown} */
  const isFn = (/** @type {unknown} */ value) => typeof value === 'function';
  return {
    ask: (channel, ...args) => {
      world.asked.push([channel, ...args]);
      const answer = world.handlers[channel];
      return isFn(answer) ? answer(...args) : answer;
    },
    unread: () => world.unread,
    alerts: () => world.alerts,
    place: async () => world.place,
    runningTasks: () => world.tasks,
    activity: () => (world.activity ??= activityOf(world)),
    schedules: () => world.schedules,
    notifications: () => world.notifications,
    findText: (query) => world.found(query),
    now: () => Date.UTC(2026, 0, 5, 10, 0), // a Monday
    changes: () => (world.changes ??= lazyChanges()()),
    offerUndo: (undo) => {
      world.userUndo = undo;
    },
    tasksIn: (folder) => world.taskFiles[folder] ?? [],
    killTask: (pid) => {
      world.asked.push(['kill', pid]);
    },
    confirmations: () => (world.confirmations ??= confirmationsOf(world)),
    // Only a task of a session with a limit is held (test/agent-schedule-tools.test.js).
    holdAgentTask: () => {},
    markAgentPrompt: (id, prompt) => {
      world.marked.push([id, prompt]);
    },
    restoreStar: (id, place) => {
      world.rows.set(id, { sessionId: id, ...world.rows.get(id), ...place });
    },
    screen: {
      isLooking: (id) => world.looking === id,
      inOwnWindow: (id) => world.ownWindows.includes(id),
      hasPendingDiff: (id) => world.pendingDiffs.includes(id),
      send: (channel, ...args) => {
        world.shown.push([channel, ...args]);
      },
    },
    devices: {
      targets: () => world.devices,
      send: async (callerId, outgoing) => {
        if (world.sendAnswer) return world.sendAnswer;
        world.sends.push([callerId, outgoing]);
        return { sent: outgoing.to.length };
      },
    },
  };
}

/** A project or a track of the world by its id. */
const byId = (/** @type {{ id: string }[]} */ rows, /** @type {unknown} */ id) => present(rows.find((row) => row.id === id));

/** The handlers that change sessions, as the app's own do, over the world's rows. */
function sessionChannels(/** @type {World} */ world) {
  const set = (/** @type {unknown} */ id, /** @type {object} */ patch) => {
    const sessionId = String(id);
    world.rows.set(sessionId, { sessionId, ...world.rows.get(sessionId), ...patch });
    return { ok: true };
  };
  return {
    'rename-session': (/** @type {unknown} */ id, /** @type {string | null} */ name) => set(id, { name }),
    'archive-session': (/** @type {unknown} */ id, /** @type {boolean} */ archived) => set(id, { archived: archived ? 1 : 0 }),
    // As db.ts does it: a star gets a tint, and no star has no tint and no place among the pinned.
    'toggle-star': (/** @type {unknown} */ id) => {
      const starred = world.rows.get(String(id))?.starred ? 0 : 1;
      return set(id, { starred, starTint: starred ? 1 : null, pinRank: null });
    },
    'set-session-assignment': (/** @type {unknown} */ id, /** @type {string | null} */ projectId, /** @type {string | null} */ trackId) => set(id, { projectId, trackId }),
  };
}

/** The handlers that change projects and tracks. */
function projectChannels(/** @type {World} */ world) {
  const tracksOf = (/** @type {unknown} */ projectId) => (world.tracks[String(projectId)] ??= []);
  const allTracks = () => Object.values(world.tracks).flat();
  return {
    'update-project': (/** @type {unknown} */ id, /** @type {object} */ patch) => {
      Object.assign(byId(world.projects, id), patch);
      return { ok: true };
    },
    'create-track': (/** @type {unknown} */ projectId, /** @type {{ name: string }} */ { name }) => {
      const track = { id: `track-${allTracks().length + 1}`, name, status: 'active' };
      tracksOf(projectId).push(track);
      return { ok: true, track };
    },
    'update-track': (/** @type {unknown} */ id, /** @type {object} */ patch) => {
      Object.assign(byId(allTracks(), id), patch);
      return { ok: true };
    },
    'delete-track': (/** @type {unknown} */ id) => {
      for (const [projectId, tracks] of Object.entries(world.tracks)) world.tracks[projectId] = tracks.filter((track) => track.id !== id);
      return { ok: true };
    },
  };
}

/** Gives the world the handlers that change it, and returns it. */
function withChannels(/** @type {World} */ world = createWorld()) {
  Object.assign(world.handlers, sessionChannels(world), projectChannels(world));
  return world;
}

/** The core over `world`. `use` answers a call's value, and `refused` its error. `given` replaces parts of what the core is given. */
function createManageApp(/** @type {World} */ world = createWorld(), /** @type {Partial<Deps>} */ given = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-manage-'));
  dirs.push(dir);
  /** @type {Deps & { app: import('./manage-world').ManageSources }} */
  const host = {
    launcher: { launch: async () => ({ error: 'This app starts no sessions.', sessionId: '' }) },
    db: dbOf(world),
    projects: projectsOf(world),
    app: sourcesOf(world),
    liveState: (id) => world.live.get(id) ?? null,
    liveStates: () => [...world.live.values()],
    readTail: async (id, count) => ({ messages: (world.messages[id] ?? []).slice(-count) }),
    stopSession: async () => ({ ok: true }),
    settingsFor: () => world.settings,
    isCliEnabled: () => true,
    newId: () => 'new-squad',
    log: {
      error: (...args) => {
        world.errors.push(args);
      },
    },
    squads: createSquadStore({ dir }),
    wake() {},
    hasTools: () => true,
    notify: () => ({ id: 1 }),
    createWorktree: async () => ({ error: 'none', worktree: { path: '' } }),
    plans: world.plans && { read: (id) => ({ ok: true, phases: [], todos: [], ...present(world.plans)[id] }), applyOps: () => ({ ok: true, changed: false, ids: {}, created: [], previous: {} }) },
    ...given,
  };
  const control = createSessionControl(host);
  const call = (/** @type {string} */ name, args = {}, caller = 'lead') => control.call(caller, name, args);
  /** A tool's answer as the agent gets it: what went out as JSON. */
  async function use(/** @type {string} */ name, /** @type {object | undefined} */ args, /** @type {string | undefined} */ caller) {
    const result = await call(name, args, caller);
    if (!result.ok) throw new Error(`${name}: ${result.error}`);
    return /** @type {Record<string, unknown>} */ (JSON.parse(JSON.stringify('value' in result ? result.value : undefined)));
  }
  return {
    world,
    control,
    host,
    use,
    async refused(/** @type {string} */ name, /** @type {object | undefined} */ args, /** @type {string | undefined} */ caller) {
      const result = await call(name, args, caller);
      if (result.ok) throw new Error(`${name} was not refused: ${JSON.stringify('value' in result ? result.value : undefined)}`);
      return result.error;
    },
    /** One part of read_axiboard. */
    async part(/** @type {string} */ name, /** @type {string | undefined} */ caller) {
      return (await use('read_axiboard', { parts: [name] }, caller))[name];
    },
  };
}

module.exports = { APP, SHOP, addSession, createManageApp, createWorld, lazyChanges, withChannels };
