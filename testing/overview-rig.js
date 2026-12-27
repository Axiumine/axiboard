// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Overview's shared code start from: the sizes of the desktop's cards, a fixed time and the
// answers of the sources.
// @ts-check
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { CardFit } = require('../shared/src/overview/fit');
const { viewOf, WIDGETS } = require('../shared/src/overview/registry');
const { SOURCE_LABELS } = require('../shared/src/overview/sources');

/** @typedef {import('../shared/src/overview/catalog').WidgetId} WidgetId */
/** @typedef {import('../shared/src/overview/types').WidgetView} WidgetView */
/** @typedef {{ done: boolean }} Tickable what may be ticked: a phase or an item of a plan, with whatever else a test gives it */

/** Those of src/renderer/views/overview/fit.ts. */
const cardFit = new CardFit({
  pitch: 40,
  gap: 12,
  borders: 2,
  head: 40,
  foot: 10,
  lowHead: 30,
  lowFoot: 6,
  heights: { row: 28, tall: 48, under: 18, bar: 24, figures: 51, line: 24, more: 24, trouble: 24, why: 18, field: 36 },
  figuresGap: 8,
  narrow: 430,
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A Wednesday, 14:05. */
const NOW = Date.UTC(2026, 11, 23, 14, 5);

/** The time so many milliseconds ago, as the readers give it. */
const ago = (/** @type {number} */ ms) => new Date(NOW - ms).toISOString();

/** A source that was read, now unless `extra` says otherwise. */
const ready = (/** @type {unknown} */ value, extra = {}) => ({ state: 'ready', value, readAt: NOW, ...extra });

/** A source that could not be read; with `last`, what it gave an hour ago. */
const failed = (/** @type {string} */ message, /** @type {unknown} */ last = undefined) => ({ state: 'error', message, ...(last !== undefined && { last: { value: last, readAt: NOW - HOUR } }) });

/** What a widget is drawn from: each source with its answer. */
const inputOf = (/** @type {Record<string, unknown>} */ sources, now = NOW) => ({ sources, now });

/** The folder of the repository the data is of, unless it says another. */
const SHOP = '/work/shop';

/** What one repository gave now; `rest` may say that it failed, that there are more, or that it is another. */
const partOf = (/** @type {unknown[]} */ items, rest = {}) => ({ key: 'github.com/acme/shop', name: 'shop', service: 'github', repoPath: SHOP, items, total: items.length, readAt: NOW, ...rest });

/** A repository on GitLab. */
const LAB = { key: 'gitlab.com/acme/lab', name: 'lab', service: 'gitlab', repoPath: '/work/lab' };

/** An open pull request with nothing to say of its checks or its review. */
const pull = (/** @type {number} */ number, rest = {}) => ({
  service: 'github',
  repoPath: SHOP,
  number,
  title: `Change ${number}`,
  author: 'ada',
  draft: false,
  review: null,
  checks: null,
  additions: null,
  deletions: null,
  createdAt: null,
  updatedAt: null,
  ...rest,
});

/** A session with a terminal that does nothing. */
const openSession = (/** @type {string} */ sessionId, live = {}, rest = {}) => ({ session: { sessionId, type: 'claude' }, live: { busy: false, attention: false, exited: false, starting: false, ...live }, title: `Session ${sessionId}`, asks: false, ...rest });

/** A plan with the phases and todos given, kept by Axiboard. */
const planOf = (/** @type {Tickable[]} */ phases, /** @type {unknown[]} */ todos = [], rest = {}) => ({
  store: 'db',
  plan: { phases, done: phases.filter(({ done }) => done).length, total: phases.length },
  todos,
  closers: {},
  weeks: [],
  since: null,
  ...rest,
});
const phaseOf = (/** @type {string} */ id, /** @type {Tickable[]} */ items = [], rest = {}) => ({ id, line: 1, title: `Phase ${id}`, done: false, items, ticked: items.filter(({ done }) => done).length, ...rest });
const itemOf = (/** @type {string} */ id, rest = {}) => ({ id, line: 1, text: `Item ${id}`, done: false, ...rest });

/** A job of the factory that builds, and what the widgets read of the factory. */
const jobOf = (/** @type {string} */ id, rest = {}) => ({
  id,
  seq: 1,
  title: `Job ${id}`,
  source: 'plan',
  stage: 'build',
  level: 'pr',
  round: 1,
  roundLimit: 3,
  reviews: {},
  costUsd: 1.5,
  active: true,
  updatedAt: ago(HOUR),
  isRunning: false,
  since: NOW - HOUR,
  asks: '',
  hasUnmeasured: false,
  folder: SHOP,
  ...rest,
});
const factoryOf = (/** @type {unknown[]} */ jobs, rest = {}) => ({
  board: [],
  jobs,
  ended: [],
  report: null,
  autonomy: 'assisted',
  paused: false,
  quota: null,
  running: 0,
  concurrency: 3,
  today: { started: 2, most: 8, spending: null, until: NOW + 10 * HOUR },
  ...rest,
});

/** A commit of the merge queue, and the queue it is in. */
const queueItem = (/** @type {string} */ id, /** @type {string} */ state, rest = {}) => ({ id, title: `Commit ${id}`, state, sender: null, sessionId: null, since: NOW - HOUR, blockedBy: null, failure: null, ...rest });
const queueOf = (/** @type {unknown[]} */ items, rest = {}) => ({
  enabled: true,
  unsupported: null,
  repository: 'shop',
  landing: 'push',
  target: 'main',
  paused: false,
  drain: 'idle',
  problem: null,
  autoFixer: false,
  mainFolder: null,
  check: null,
  items,
  sharedWith: [],
  titles: {},
  ...rest,
});

/** The view of a widget whose sources were all read now, but those of `answers`, which are answers and not values. */
function viewIn(/** @type {WidgetId} */ id, /** @type {Record<string, unknown>} */ values, answers = {}, now = NOW) {
  const read = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, ready(value)]));
  return viewOf(id, /** @type {any} */ (inputOf({ ...read, ...answers }, now)));
}

/** The rows of a view, or a failure that shows it: one without rows is never told as one with none. */
function rowsOf(/** @type {WidgetView} */ view) {
  const body = view.state === 'ready' ? view.body : null;
  assert.ok(body?.kind === 'rows', JSON.stringify(view));
  return body.rows;
}

/** An object without some of its keys. */
const without = (/** @type {Record<string, unknown>} */ object, /** @type {string[]} */ ...keys) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/** The reason of the sources that fail in wrongStates. */
const WHY = 'The disk is full.';

/** What a widget has to say when all of `needs` failed; with `last`, over what it showed before. */
const failedView = (/** @type {string[]} */ needs, last = {}) => ({
  state: 'error',
  text: `Could not read ${SOURCE_LABELS[/** @type {keyof typeof SOURCE_LABELS} */ (needs[0])]}`,
  why: WHY,
  act: { label: 'Retry', action: { op: 'read-again', sources: needs } },
  ...last,
});

/**
 * What a widget says wrong while its sources are being read, off, and failed with and without what they gave before; and
 * whether it is drawn in its shape until then. None for a widget that does it all right. `values` have something to show;
 * `needs` are the sources it cannot do without.
 */
function wrongStates(/** @type {WidgetId} */ id, /** @type {Record<string, unknown>} */ values, needs = Object.keys(values)) {
  const full = viewIn(id, values);
  const { sources, shape } = WIDGETS[id];
  const failedWith = (/** @type {(name: string) => unknown} */ lastOf) => viewIn(id, values, Object.fromEntries(needs.map((name) => [name, failed(WHY, lastOf(name))])));
  const missing = { text: 'Not here' };
  /** @type {[what: string, says: unknown, expected: unknown][]} */
  const states = [
    ['not read yet', viewIn(id, {}), { state: 'loading' }],
    ...needs.map((name) => /** @type {[string, unknown, unknown]} */ ([`without ${name}`, viewIn(id, values, { [name]: undefined }), { state: 'loading' }])),
    ...needs.map((name) => /** @type {[string, unknown, unknown]} */ ([`${name} off`, viewIn(id, values, { [name]: { state: 'off', ...missing } }), { state: 'off', ...missing }])),
    ...needs.map((name) => /** @type {[string, unknown, unknown]} */ ([`${name} missing`, viewIn(id, values, { [name]: { state: 'missing', ...missing } }), { state: 'missing', ...missing }])),
    ['failed', failedWith(() => undefined), failedView(needs)],
    ['failed after it was read', failedWith((name) => values[name]), failedView(needs, { last: { ...full, asOf: NOW - HOUR } })],
    ['the shape it is drawn in until then', shape, full.state === 'ready' ? full.body.kind : undefined],
    ['the sources it reads', needs.filter((name) => !sources.some((one) => one === name)), []],
  ];
  return states.filter(([, says, expected]) => !isDeepStrictEqual(says, expected)).map(([what, says, expected]) => ({ id, what, says, expected }));
}

module.exports = { cardFit, MINUTE, HOUR, DAY, NOW, ago, ready, failed, inputOf, SHOP, partOf, LAB, pull, openSession, planOf, phaseOf, itemOf, jobOf, factoryOf, queueItem, queueOf, viewIn, rowsOf, without, wrongStates };
