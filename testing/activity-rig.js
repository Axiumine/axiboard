// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A store of the activity on the in-memory database, and the events to fill it
// with, for the tests of src/main/activity/.
const paths = require('./paths');
const { memoryDatabase } = require('./memory-sqlite');

const { ActivityStore } = require(paths.file('src/main/activity/store'));
const { ActivityQueries } = require(paths.file('src/main/activity/queries'));

/** Rows come out of node:sqlite with no prototype: this is what a test compares with. */
const plain = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));

/** An ISO time on a day of December 2026. */
const at = (/** @type {number} */ day, hour = 10, minute = 0, second = 0) => new Date(Date.UTC(2026, 11, day, hour, minute, second)).toISOString();

function activityDb() {
  const database = memoryDatabase();
  const store = new ActivityStore(database);
  const queries = new ActivityQueries(database);
  return { database, store, queries };
}

const call = (/** @type {string} */ id, /** @type {string} */ time, /** @type {string} */ tool, /** @type {string | string[]} */ target = '') => (
  { kind: /** @type {const} */ ('call'), id, at: time, tool, targets: Array.isArray(target) ? target : [target], agent: /** @type {string | null} */ (null) });
/** A call made by a subagent: `by('ag1', call(...))`. */
const by = (/** @type {string | null} */ agent, /** @type {ReturnType<typeof call>} */ event) => ({ ...event, agent });
const result = (/** @type {string} */ id, /** @type {string} */ time, state = /** @type {'ok' | 'error' | 'stopped'} */ ('ok'), durationMs = undefined) => (
  { kind: /** @type {const} */ ('result'), id, at: time, state, ...(durationMs !== undefined && { durationMs }) });
const usage = (/** @type {string} */ time, /** @type {string} */ model, tokens = {}, extra = {}) => ({
  kind: /** @type {const} */ ('usage'), at: time, model, responses: /** @type {1} */ (1), tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0, ...tokens }, ...extra,
});

/**
 * Reads some events into a transcript's cursor, as the scan does.
 * @param {InstanceType<typeof ActivityStore>} store
 * @param {{ sessionId?: string, path?: string, agent?: string | null, cli?: string, projectPath?: string | null, title?: string | null, head?: string }} whose
 * @param {unknown[]} events
 */
function commit(store, whose, events) {
  const { sessionId = 's1', path = `/Users/demo/.claude/${sessionId}.jsonl`, agent = null, cli = 'claude', projectPath = '/Users/demo/app', title = 'A session', head = 'h' } = whose;
  const cursor = store.open(path, { sessionId, agent, head, size: 1_000_000 });
  store.commit({ ...cursor, offset: cursor.offset + 10, stamp: 's', state: 'null' }, { sessionId, cli, projectPath, title }, /** @type {any} */ (events));
  return cursor;
}

module.exports = { activityDb, at, by, call, commit, plain, result, usage };
