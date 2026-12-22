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
const noSchedules = () => { throw new TypeError('this app keeps no schedules'); };
process.on('exit', () => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }); });

/** A session of the app: its row, what is known of its conversation, and, unless `live` is null, its live state. */
function addSession(
  /** @type {World} */ world,
  /** @type {string} */ id,
  /** @type {import('./manage-world').SessionSpec} */ { project = 'app', title = `Title of ${id}`, live = {}, folder, ...meta } = {},
) {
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
    rows: new Map(), cached: new Map(), live: new Map(),
    projects: [{ id: 'app', name: 'App', root: APP, status: 'active' }, { id: 'shop', name: 'Shop', root: SHOP, status: 'active' }, { id: 'old', name: 'Old', root: '/Users/demo/old', status: 'done' }],
    folders: { app: [{ path: '/Users/demo/app-api', mode: 'in-place' }] },
    tracks: { app: [{ id: 't1', name: 'Parser' }] },
    plans: {}, messages: {}, asked: [], errors: [],
    /** The answers of the app's own handlers, by channel. */
    handlers: {}, unread: [], alerts: [], place: null, tasks: [], schedules: [], notifications: [], found: () => [],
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
    getMeta: id => world.rows.get(id) ?? null,
    getCachedSessionInfo: id => world.cached.get(id) ?? null,
    setSessionLaunch: (id, link) => { world.rows.set(id, { sessionId: id, ...world.rows.get(id), ...link }); },
    countLaunchedBy: id => [...world.rows.values()].filter(row => row.launchedBy === id).length,
    squadMembers: squadId => [...world.rows.values()].filter(row => row.squadId === squadId).map(({ sessionId, squadName }) => ({ sessionId, squadName: squadName ?? '' })),
  };
}

/** @returns {Deps['projects']} */
function projectsOf(/** @type {World} */ world) {
  const inside = (/** @type {string} */ folder, /** @type {string} */ parent) => folder === parent || folder.startsWith(`${parent}/`);
  return {
    listSchedules: noSchedules,
    createSchedule: noSchedules,
    listProjects: () => world.projects,
    listProjectFolders: id => world.folders[id] ?? [],
    listTracks: id => world.tracks[id] ?? [],
    resolveScheduleContext: ({ projectId }) => ({ target: { projectPath: present(world.projects.find(row => row.id === projectId)).root } }),
    isInside: inside,
    listProjectSessions: (id, archived) => [...world.rows.values()]
      .filter(row => row.projectId === id && (archived || !row.archived)).map(row => ({ ...world.cached.get(row.sessionId), ...row })),
    hasSessions: () => false,
  };
}

/** What the agents of the world did: nothing, until a test writes something in its store. */
/** @returns {import('./manage-world').ActivitySource} */
function activityOf(/** @type {World} */ world) {
  /** @type {ConstructorParameters<typeof ActivityService>[0]['db']} */
  const db = {
    listProjects: () => world.projects, getAllMeta: () => world.rows, getMeta: id => world.rows.get(id) ?? null, getCachedSessionInfo: id => world.cached.get(id) ?? null,
  };
  const service = new ActivityService({ database: memoryDatabase(), db, todosOf: id => present(world.plans)[id]?.todos ?? [], progress: () => null });
  return { service, readText: async action => world.actionTexts?.[action.callId] ?? { input: null, output: null } };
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
    unread: () => world.unread, alerts: () => world.alerts, place: async () => world.place, runningTasks: () => world.tasks,
    activity: () => (world.activity ??= activityOf(world)),
    schedules: () => world.schedules, notifications: () => world.notifications, findText: query => world.found(query),
    now: () => Date.UTC(2026, 0, 5, 10, 0), // a Monday
  };
}

/** The core over `world`. `use` answers a call's value, and `refused` its error. */
function createManageApp(/** @type {World} */ world = createWorld()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-manage-'));
  dirs.push(dir);
  const control = createSessionControl({
    launcher: { launch: async () => ({ error: 'This app starts no sessions.', sessionId: '' }) },
    db: dbOf(world), projects: projectsOf(world), app: sourcesOf(world),
    liveState: id => world.live.get(id) ?? null, liveStates: () => [...world.live.values()],
    readTail: async (id, count) => ({ messages: (world.messages[id] ?? []).slice(-count) }),
    stopSession: async () => ({ ok: true }), settingsFor: () => world.settings, isCliEnabled: () => true, newId: () => 'new-squad',
    log: { error: (...args) => { world.errors.push(args); } },
    squads: createSquadStore({ dir }), wake() {}, hasTools: () => true, notify: () => ({ id: 1 }), createWorktree: async () => ({ error: 'none', worktree: { path: '' } }),
    plans: world.plans && { read: id => ({ ok: true, phases: [], todos: [], ...present(world.plans)[id] }), applyOps: () => ({ ok: true, changed: false, ids: {}, created: [], previous: {} }) },
  });
  const call = (/** @type {string} */ name, args = {}, caller = 'lead') => control.call(caller, name, args);
  /** A tool's answer as the agent gets it: what went out as JSON. */
  async function use(/** @type {string} */ name, /** @type {object | undefined} */ args, /** @type {string | undefined} */ caller) {
    const result = await call(name, args, caller);
    if (!result.ok) throw new Error(`${name}: ${result.error}`);
    /** @type {Record<string, unknown>} */
    const value = JSON.parse(JSON.stringify('value' in result ? result.value : undefined));
    return value;
  }
  return {
    world, control,
    use,
    async refused(/** @type {string} */ name, /** @type {object | undefined} */ args, /** @type {string | undefined} */ caller) {
      const result = await call(name, args, caller);
      if (result.ok) throw new Error(`${name} was not refused: ${JSON.stringify('value' in result ? result.value : undefined)}`);
      return result.error;
    },
    /** One part of read_axiboard. */
    async part(/** @type {string} */ name, /** @type {string | undefined} */ caller) { return (await use('read_axiboard', { parts: [name] }, caller))[name]; },
  };
}

module.exports = { APP, SHOP, addSession, createManageApp, createWorld };
