// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A store of the activity on the in-memory database, and the events to fill it
// with, for the tests of src/main/activity/.
const paths = require('./paths');
const { memoryDatabase } = require('./memory-sqlite');

/** @type {typeof import('../src/main/activity/store')} */
const { ActivityStore } = require(paths.file('src/main/activity/store'));
/** @type {typeof import('../src/main/activity/queries')} */
const { ActivityQueries } = require(paths.file('src/main/activity/queries'));

/** @typedef {import('../src/main/activity/events').CallEvent} CallEvent */
/** @typedef {import('../src/main/activity/events').ResultEvent} ResultEvent */
/** @typedef {import('../src/main/activity/events').UsageEvent} UsageEvent */

/** Rows come out of node:sqlite with no prototype: this is what a test compares with. */
const plain = (/** @type {unknown} */ value) => {
  /** @type {unknown} */
  const copy = JSON.parse(JSON.stringify(value));
  return copy;
};

/** An ISO time on a day of December 2026. */
const at = (/** @type {number} */ day, hour = 10, minute = 0, second = 0) => new Date(Date.UTC(2026, 11, day, hour, minute, second)).toISOString();

function activityDb() {
  const database = memoryDatabase();
  const store = new ActivityStore(database);
  const queries = new ActivityQueries(database);
  return { database, store, queries };
}

/** @returns {CallEvent} */
const call = (/** @type {string} */ id, /** @type {string} */ time, /** @type {string} */ tool, /** @type {string | string[]} */ target = '') => (
  { kind: 'call', id, at: time, tool, targets: Array.isArray(target) ? target : [target], agent: null });
/** A call made by a subagent: `by('ag1', call(...))`. */
const by = (/** @type {string | null} */ agent, /** @type {CallEvent} */ event) => ({ ...event, agent });
/** @returns {ResultEvent} */
const result = (/** @type {string} */ id, /** @type {string} */ time, /** @type {ResultEvent['state']} */ state = 'ok', /** @type {number | undefined} */ durationMs = undefined) => (
  { kind: 'result', id, at: time, state, ...(durationMs !== undefined && { durationMs }) });
/** @returns {UsageEvent} */
const usage = (/** @type {string} */ time, /** @type {string} */ model, /** @type {Partial<UsageEvent['tokens']>} */ tokens = {}, /** @type {Partial<UsageEvent>} */ extra = {}) => ({
  kind: 'usage', at: time, model, responses: 1, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0, ...tokens }, ...extra,
});

/**
 * Reads some events into a transcript's cursor, as the scan does.
 * @param {InstanceType<typeof ActivityStore>} store
 * @param {{ sessionId?: string, path?: string, agent?: string | null, cli?: string, projectPath?: string | null, title?: string | null, head?: string }} whose
 * @param {import('../src/main/activity/events').ActivityEvent[]} events
 */
function commit(store, whose, events) {
  const { sessionId = 's1', path = `/Users/demo/.claude/${sessionId}.jsonl`, agent = null, cli = 'claude', projectPath = '/Users/demo/app', title = 'A session', head = 'h' } = whose;
  const cursor = store.open(path, { sessionId, agent, head, size: 1_000_000 });
  store.commit({ ...cursor, offset: cursor.offset + 10, stamp: 's', state: 'null' }, { sessionId, cli, projectPath, title }, events);
  return cursor;
}

module.exports = { activityDb, at, by, call, commit, plain, result, usage };
