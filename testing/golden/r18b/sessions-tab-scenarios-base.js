// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of sessions-tab-scenarios.js share: the SCENARIOS they add to, how one runs, and what a step reads of the bar.

const { loadSessionsTabPage } = require('./sessions-tab-page');
const { runPage, legacyExists, must } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionsTab = () => legacyExists('sessions-tab.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const BAR = '#sessions-bar';
const ROWS = '#sidebar-content';

const run = (/** @type {import('./types').Golden} */ golden, /** @type {import('./types').SessionsTabPageOptions} */ opts, /** @type {import('./types').Body<import('./types').SessionsTabPage>} */ body) => runPage(golden, loadSessionsTabPage(golden, opts), body, BAR);

/** The same, with the drawer's rows (their `draggable`) as the HTML of each step. @param {import('./types').Golden} golden @param {import('./types').SessionsTabPageOptions} opts @param {import('./types').Body<import('./types').SessionsTabPage>} body */
const runRows = (golden, opts, body) => runPage(golden, loadSessionsTabPage(golden, opts), body, ROWS);

/** The bar's page-side state: the tab's mode, the page that is open, what the sidebar says. @param {import('./types').SessionsTabPage} p */
const tab = (p) => ({
  mode: p.w.sessionsTabMode('p1'),
  working: p.w.projectsUi.working,
  cardsOpen: p.w.isSessionOverviewOpen(),
  scope: p.w.overviewProjectScope(),
  popover: !!p.doc.querySelector('.ax-view-popover'),
});

/** The header's buttons and where they are. @param {import('./types').SessionsTabPage} p */
const buttons = (/** @type {import('./types').SessionsTabPage} */ p) =>
  Object.fromEntries(
    ['command-catalog-btn', 'prompt-improver-btn', 'project-files-btn', 'terminal-stop-btn'].map((id) => {
      const el = p.doc.getElementById(id);
      return [id, el ? must(el.parentNode).id || must(el.parentNode).className : null];
    }),
  );
const headerOrder = (/** @type {import('./types').SessionsTabPage} */ p) => [...p.doc.querySelectorAll('#terminal-header-controls > *')].map((el) => el.id || el.className);

const SEG = (/** @type {string} */ mode) => `#sessions-bar .ax-seg button[data-mode="${mode}"]`;

/** Project p1 in focus on a session of its own. @param {import('./types').SessionsTabPage} p @param {number} [i] */
function focusSession(p, i = 0) {
  p.w.activeSessionId = must(p.ids[i]);
}

module.exports = { SCENARIOS, BAR, run, runRows, tab, buttons, headerOrder, SEG, focusSession, legacySessionsTab };
