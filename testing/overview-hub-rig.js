// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The hub of the Overview's sources (src/main/overview/hub.ts) with readers a test ends by hand and a clock a test moves:
// setTimeout and Date are node:test's own mocks, so no test of it waits.
const { mock } = require('node:test');
const paths = require('./paths');

/** @type {typeof import('../src/main/overview/hub')} */
const { createSourceHub } = require(paths.file('src/main/overview/hub'));

/** @typedef {import('../src/main/overview/hub').SourceHubDeps} HubDeps */
/** @typedef {import('../src/main/overview/reading').OverviewProject} OverviewProject */
/** @typedef {import('../src/main/overview/reading').ReadTools<unknown>} ReadTools */

/** A moment in the middle of a day. */
const START = Date.UTC(2026, 11, 24, 12);

/** What is under way goes on to where it waits: the mocks leave setImmediate alone. */
async function settle() {
  for (let i = 0; i < 4; i += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
}

/** Moves the clock, a second at a time so that what one timer starts has its own timers in time. @param {number} ms */
async function pass(ms) {
  await settle();
  for (let left = ms; left > 0; left -= 1000) {
    mock.timers.tick(Math.min(left, 1000));
    await settle();
  }
}

/**
 * A reader whose reads wait: `reads` are those that began, each with `end`, `fail` and the tools it was given.
 * @param {{ kind?: string } & Record<string, unknown>} [about]
 */
function heldReader(about = {}) {
  /** @type {{ project: OverviewProject, tools: ReadTools, end: (found: unknown) => void, fail: (error: unknown) => void }[]} */
  const reads = [];
  const read = (/** @type {OverviewProject} */ project, /** @type {ReadTools} */ tools) =>
    new Promise((resolve, reject) => {
      reads.push({ project, tools, end: resolve, fail: reject });
    });
  return { kind: 'heavy', events: [], ...about, reads, read };
}

/**
 * @param {Record<string, unknown>} readers
 * @param {Record<string, unknown>} [deps]
 */
function startHub(readers, deps = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: START });
  const world = {
    /** @type {Map<string, OverviewProject>} */
    projects: new Map([
      ['p1', { id: 'p1', name: 'One', root: '/work/one', folders: ['/work/one-api'] }],
      ['p2', { id: 'p2', name: 'Two', root: '/work/two', folders: [] }],
    ]),
    /** @type {unknown[][]} */
    told: [],
    /** @type {string[]} */
    warned: [],
    /** @type {unknown[][]} */
    watched: [],
  };
  const all = {
    readers,
    projectOf: (/** @type {string} */ id) => world.projects.get(id) ?? null,
    ask: () => {
      throw new Error('nothing is asked here');
    },
    emit: (/** @type {string} */ channel, /** @type {unknown[]} */ ...args) => {
      world.told.push([channel, ...args]);
    },
    now: () => Date.now(),
    sessions: { idsOf: () => new Set(['s1']), ownerOf: (/** @type {string} */ id) => ({ s1: 'p1', s2: 'p2', alone: null })[id] },
    chosenRemotes: () => [],
    watch: async (/** @type {unknown[]} */ ...args) => {
      world.watched.push(args);
    },
    limit: { guard: (/** @type {unknown} */ _channel, /** @type {unknown} */ _args, /** @type {() => unknown} */ call) => call() },
    warn: (/** @type {string} */ line) => {
      world.warned.push(line);
    },
    ...deps,
  };
  // The readers here are of sources the app does not have.
  const hub = createSourceHub(/** @type {HubDeps} */ (/** @type {unknown} */ (all)));
  /** The events since the last time, once the 300 ms they are gathered in are over. */
  const heard = async () => {
    await pass(300);
    return world.told.splice(0);
  };
  return { hub, heard, ...world };
}

module.exports = { heldReader, pass, settle, START, startHub };
