// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What survives a redraw of the project page (R20b's renderOverview, renderSettings, renderPlanTab,
// renderSideCards, the track cards): which elements are the same nodes after the page, a tab or a
// card is drawn again, and whether the focus and an open inline edit are still there. The goldens
// (project-page-golden.test.js) say the HTML is the same; this says what React kept of it.
// EXPECTED was first written from the code that drew a new tree on each draw (every node new, all
// false); D4 draws the trees again in place.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');
const { loadProjectPage } = require('../testing/golden/r20b/project-page');
const { many } = require('../testing/golden/r20b/scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

/** What a redraw kept, per check: true when the node after it is the node before it. */
const EXPECTED = {
  'overview: the tab bar': true,
  'overview: the body': true,
  'overview: the General card': true,
  'overview: a session row of a card': true,
  'overview: the side column\'s Todos card': true,
  'overview: the focused New track button keeps the focus': true,
  'track card: a card whose sessions changed state': true,
  'settings: the name field': true,
  'settings: the focused name field keeps the focus by itself': true,
  'settings: a track row': true,
  'plan: a phase row': true,
  'todos: a todo row': true,
  'todos: an open inline edit stays open, the same field': true,
  'side cards: the Todos card': true,
};

/**
 * @param {any} page the loaded project page
 * @param {string} selector the CSS selector to look up in its document
 */
const q = (page, selector) => page.doc.querySelector(selector);

test('project page: what a redraw keeps', { skip }, async () => {
  const page = await loadProjectPage(golden, many());
  /** @type {Record<string, boolean>} */
  const kept = {};
  const redraw = () => page.env.run((/** @type {any} */ w) => w.renderOverview());
  try {
    // ---- the Overview ----
    await page.open('p1');
    const before = {
      tabs: q(page, '.ws-tabs'), body: q(page, '#ws-body'), general: q(page, '.tcard[data-track-key="general"]'),
      row: q(page, '.tcard [data-session-id="s1"]'), todos: q(page, '#ws-side #ws-todos'), newTrack: q(page, '#ws-new-track'),
    };
    before.newTrack.focus();
    await redraw();
    kept['overview: the tab bar'] = before.tabs === q(page, '.ws-tabs');
    kept['overview: the body'] = before.body === q(page, '#ws-body');
    kept['overview: the General card'] = before.general === q(page, '.tcard[data-track-key="general"]');
    kept['overview: a session row of a card'] = before.row === q(page, '.tcard [data-session-id="s1"]');
    kept['overview: the side column\'s Todos card'] = before.todos === q(page, '#ws-side #ws-todos');
    kept['overview: the focused New track button keeps the focus'] = page.doc.activeElement === before.newTrack;

    // ---- a track card whose sessions changed (applySessionStatus) ----
    const card = q(page, '.tcard[data-track-key="general"]');
    page.w.__setState('s1', 'attention');
    await page.env.run((/** @type {any} */ w) => w.refreshProjectViews({ reason: 'sessions' }));
    kept['track card: a card whose sessions changed state'] = card === q(page, '.tcard[data-track-key="general"]');

    // ---- Settings ----
    await page.open('p1', 'settings');
    const name = q(page, '#ws-set-name');
    const track = q(page, '.ws-trow');
    name.focus();
    await redraw();
    kept['settings: the name field'] = name === q(page, '#ws-set-name');
    kept['settings: the focused name field keeps the focus by itself'] = page.doc.activeElement === name;
    kept['settings: a track row'] = !!track && track === q(page, '.ws-trow');

    // ---- Plan ----
    await page.open('p1', 'plan');
    await page.env.settle();
    const phase = q(page, '.ws-phase');
    await redraw();
    await page.env.settle();
    kept['plan: a phase row'] = !!phase && phase === q(page, '.ws-phase');

    // ---- Todos ----
    await page.open('p1', 'todos');
    await page.env.settle();
    const todo = q(page, '#ws-plan-todos .ws-todo');
    await redraw();
    await page.env.settle();
    kept['todos: a todo row'] = !!todo && todo === q(page, '#ws-plan-todos .ws-todo');
    await page.env.dispatch('#ws-plan-todos .ws-todo .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    const edit = q(page, '.ws-todo-edit');
    await redraw();
    await page.env.settle();
    kept['todos: an open inline edit stays open, the same field'] = !!edit && edit === q(page, '.ws-todo-edit');

    // ---- the side cards alone ----
    await page.open('p1', 'overview');
    await page.env.settle();
    const sideTodos = q(page, '#ws-todos');
    await page.env.run((/** @type {any} */ w) => w.renderSideCards(page.project('p1'), w.document.querySelector('#ws-side')));
    kept['side cards: the Todos card'] = !!sideTodos && sideTodos === q(page, '#ws-todos');

    assert.deepEqual(page.env.errors.map((/** @type {any} */ e) => String(e && e.message || e)), []);
  } finally {
    page.env.close();
  }
  assert.deepEqual(kept, EXPECTED);
});
