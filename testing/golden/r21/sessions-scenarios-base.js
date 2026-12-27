// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of sessions-scenarios.js share: the SCENARIOS they add to, how one runs, and the folders and sessions of the world.

const { loadSessionsPage, makeSession, makeFolder, iso, DAY } = require('./sessions-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * Loads the page, runs `body(page, add)` (add(label, more) takes a step) and closes it.
 * @param {typeof import('../index')} golden
 * @param {import('./sessions-page').SessionsPageOptions} opts
 * @param {(page: import('./types').SessionsPage, add: (label: string, more?: { extra?: Record<string, unknown> }) => void) => Promise<void>} body
 */
async function run(golden, opts, body) {
  const page = await loadSessionsPage(golden, opts);
  /** @type {object[]} */
  const steps = [];
  const add = (/** @type {string} */ label, /** @type {{ extra?: Record<string, unknown> }} */ more = {}) => { steps.push(page.snap(label, more)); };
  try {
    await body(page, add);
    return { steps, errors: page.env.errors.map(e => String(e && e.message || e)) };
  } finally {
    page.env.close();
  }
}

/** Runs a page function by its bare name. @param {import('./types').SessionsPage} page @param {string} code */
const call = (page, code) => page.run(code);

// ---- the world ----

const ALPHA = '/Users/demo/code/alpha';
const BETA = '/Users/demo/code/beta';
const GAMMA = '/Users/demo/work/gamma';

/** A session of a folder. @param {string} folder @param {string} id @param {Partial<import('./types').SidebarSession>} [more] */
const sess = (folder, id, more = {}) => makeSession(id, { projectPath: folder, ...more });

/** Two folders with a few sessions each. */
function twoFolders() {
  return [
    makeFolder(ALPHA, [
      sess(ALPHA, 'a1', { modified: iso(5), name: 'Fix the login bug' }),
      sess(ALPHA, 'a2', { modified: iso(60), name: '', aiTitle: 'Plan the release', messageCount: 12 }),
      sess(ALPHA, 'a3', { modified: iso(DAY), name: '', aiTitle: '', summary: 'Refactor the API', messageCount: 0 }),
    ]),
    makeFolder(BETA, [
      sess(BETA, 'b1', { modified: iso(30), runtime: 'codex', name: 'Codex run' }),
      sess(BETA, 'b2', { modified: iso(90), type: 'terminal', name: 'zsh' }),
    ]),
  ];
}

/** Six sessions, the oldest ones past the limit. */
function manySessions(count = 6) {
  return makeFolder(ALPHA, Array.from({ length: count }, (/** @type {unknown} */ _, i) => sess(ALPHA, `m${i + 1}`, { modified: iso(10 + i * 60), name: `Session m${i + 1}` })));
}

module.exports = { SCENARIOS, run, call, ALPHA, BETA, GAMMA, sess, twoFolders, manySessions };
