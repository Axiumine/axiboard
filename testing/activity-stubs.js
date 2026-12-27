// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the agents did, for the tests that give Axiboard's tools an app of their own
// (session-control.test.js) and for the one that runs main.ts's cut (session-control-main.test.js).
const paths = require('./paths');
const { memoryDatabase } = require('./memory-sqlite');
const { at, call, commit } = require('./activity-rig');

/** @type {typeof import('../src/main/activity/service')} */
const { ActivityService } = require(paths.file('src/main/activity/service'));

/**
 * The activity of an app, made when it is first asked for: an index of its own with one action, the first (id 1), of the session
 * `lead`, so that a test can call every tool of the activity. `db` is what the app knows of its projects and its sessions.
 * @param {import('../src/main/activity/service').ActivityServiceDeps['db']} db
 */
function lazyActivity(db) {
  /** @type {{ service: InstanceType<typeof ActivityService>, readText: () => Promise<{ input: null, output: null }> } | null} */
  let made = null;
  return () => {
    if (made) return made;
    const service = new ActivityService({ database: memoryDatabase(), db, todosOf: () => [], progress: () => null });
    commit(service.store, { sessionId: 'lead', projectPath: '/Users/demo/app' }, [call('a1', at(1), 'Bash', 'ls')]);
    made = { service, readText: async () => ({ input: null, output: null }) };
    return made;
  };
}

/**
 * What main.ts's cut needs to wire the activity over a real database, and the care of that database: the real wiring, with no
 * window, no dialog and no indexing worker.
 * @param {(name: string) => Record<string, unknown>} load
 * @param {() => void} quiet
 */
function activityContext(load, quiet) {
  return {
    createActivity: load('app/activity-wiring').createActivity,
    createMaintenance: load('app/maintenance-wiring').createMaintenance,
    ...require('./fake-ipc').wrappers,
    sessionIndexer: { activity: quiet, maintain: async () => ({ done: true }), close: async () => undefined },
    powerMonitor: { on: quiet },
    appUpdates: { state: { phase: 'idle' } },
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
    windowOfPage: () => null,
  };
}

module.exports = { activityContext, lazyActivity };
