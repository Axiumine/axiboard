// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of session-window-host-scenarios.js share: the SCENARIOS they add to, how one runs, and its helpers.

const { loadSessionWindowPage } = require('./session-window-page');
const { runPage, legacyExists } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionWindowHost = () => legacyExists('session-window-host.js');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/** The main window with both scripts. @param {typeof import('../index')} golden @param {import('./types').SessionWindowPageOptions} opts @param {import('./types').Body} body */
const run = (golden, opts, body) => runPage(golden, loadSessionWindowPage(golden, { host: true, ...opts }), body, '#terminals');

/** Several pages in one scenario: each `[label, opts, body]` runs on a page of its own; the steps carry the label. */
async function runEach(/** @type {typeof import('../index')} */ golden, /** @type {Array<[string, import('./types').SessionWindowPageOptions & { late?: import('./types').TileLayout[] }, import('./types').Body]>} */ list) {
  /** @type {import('./types').Step[]} */
  const steps = [];
  for (const [label, { late, ...opts }, body] of list) {
    // `late`: layouts the tile store gets once the page has loaded (the main window drops the window ones at load).
    const out = await run(
      golden,
      opts,
      late
        ? async (p, add) => {
            p.config.layouts = JSON.parse(JSON.stringify(late));
            await body(p, add);
          }
        : body,
    );
    for (const step of out.steps) steps.push({ ...step, step: `${label}: ${step.step}` });
  }
  return { steps };
}

const FUNCTIONS = [
  'sessionWindowsHere',
  'runSessionWindowAction',
  'popOutSession',
  'showSessionWindow',
  'bringBackSession',
  'sessionWindowMenuItems',
  'popOutButton',
  'buildPopOutPlaceholder',
  'markPoppedOut',
  'clearPoppedOut',
  'terminalHere',
  'markUnfitted',
  'reattachHere',
  'graftSessionWindowLayout',
  'showReturnedPanes',
  'onSessionReturning',
  'onSessionOwnerChangedHere',
  'runForSessionWindow',
];
const typesOf = (/** @type {import('./types').SessionWindow} */ w) => FUNCTIONS.map((name) => `${name}: ${w.eval('typeof ' + name)}`);

const leaf = (/** @type {string} */ id) => ({ session: id });
const split = (/** @type {import('./types').TileTree} */ a, /** @type {import('./types').TileTree} */ b) => ({ split: 'row', ratio: 0.5, a, b });
const PROJECT = { projectPath: '/demo/app', name: 'App' };

/** The items of a menu as data: label, icon and whether it has a click. @param {import('./types').MenuEntry[]} items */
const describe = (items) => items.map((i) => ({ keys: Object.keys(i), label: i.label, icon: i.icon ?? null }));

/** A session of the main window that stands on another window: its entry is a shadow under its placeholder. @param {import('./types').SessionWindowPage} p @param {string} id @param {Partial<import('./types').WindowSession>} [extra] */
async function popOut(p, id, extra) {
  const entry = p.makeEntry(id, extra);
  p.w.activePtyIds.add(id);
  await p.env.emit('onSessionOwnerChanged', id, 'window', false);
  return entry;
}

module.exports = { SCENARIOS, run, runEach, typesOf, leaf, split, PROJECT, describe, popOut, legacySessionWindowHost };
