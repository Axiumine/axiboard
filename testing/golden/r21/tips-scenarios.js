// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The tooltips of the sidebar's tab strip (legacy sidebar-tips.js; later its rewrite): shown after a
// delay, at once when moving along the strip, kept while the pointer is on them, with a button for
// the tabs that open a window of their own, and in the sidebar's window when the tab is there.
// Driven through mouse, focus and key events (window-page.js), with the tabs' boxes stubbed (tab i:
// left 40 + 60 i, top 8, 32 x 30), the tip as wide as its content (100, 150 with a button), the
// main window 1000 wide and the sidebar's window 300 (`childWidth`), so the same scenarios run before
// and after the conversion (test/sidebar-window-golden.test.js). Goldens: __goldens__/tips-<name>.json.
// A step is the page's snapshot (window-scenarios.js) with the tip (parts) and the tabs that point
// at it by aria-describedby (`described`).
const { runScenario } = require('./window-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/**
 * @param {string} name
 * @param {import('./window-page').WindowPageOptions} opts
 * @param {(page: import('./types').WindowPage, add: (label: string, more?: object) => void, tab: (name: string) => import('../r18a/types').PageElement) => Promise<void>} body
 */
const scenario = (name, opts, body) => {
  SCENARIOS[name] = (golden) =>
    runScenario(golden, { childWidth: 300, ...opts }, async (p, add) => {
      const flags = { focusVisible: false };
      p.state.flags = flags;
      [...p.el('#sidebar-tabs').querySelectorAll('.sidebar-tab[data-tip]')].forEach((tab, i) => {
        p.stubRect(tab, { left: 40 + 60 * i, top: 8, width: 32, height: 30 });
        p.stubFocusVisible(tab, () => flags.focusVisible);
      });
      /** A step with the tip and the tabs that point at it. */
      const step = (/** @type {string} */ label, /** @type {object} */ more = {}) => {
        // Not document.querySelectorAll: the page's own lookup already looks in both windows.
        const described = [...p.w.document.documentElement.querySelectorAll('[aria-describedby]'), ...(p.children.length ? p.child().document.documentElement.querySelectorAll('[aria-describedby]') : [])].map((n) => `${n.dataset.tip}: ${n.getAttribute('aria-describedby')}`);
        add(label, { html: 'none', parts: ['.sidebar-tip'], extra: { described, ...more } });
      };
      await body(p, step, (/** @type {string} */ name) => p.el(`.sidebar-tab[data-tip="${name}"]`));
    });
};

/**
 * @param {import('./types').WindowPage} p
 * @param {import('../r18a/types').PageElement} tab
 * @param {'main'|'child'} [where]
 */
const enter = (p, tab, where = 'main') => p.fire(where, tab, 'mouseenter', { bubbles: false, kind: 'MouseEvent' });
/**
 * @param {import('./types').WindowPage} p
 * @param {import('../r18a/types').PageElement} tab
 * @param {'main'|'child'} [where]
 */
const leave = (p, tab, where = 'main') => p.fire(where, tab, 'mouseleave', { bubbles: false, kind: 'MouseEvent' });

scenario('show-after-delay', {}, async (p, step, tab) => {
  step('hidden at the start');
  await enter(p, tab('Projects'));
  step('mouseenter: nothing yet');
  await p.tick(349);
  step('349 ms: nothing yet');
  await p.tick(1);
  step('350 ms: the tip shows under the tab, with its name only');
  await leave(p, tab('Projects'));
  await p.tick(200);
  await enter(p, tab('Stats'));
  await p.tick(350);
  step('a tab that opens a window: the tip has the button');
  await leave(p, tab('Stats'));
  await p.tick(200);
  await enter(p, tab('Plans'));
  await leave(p, tab('Plans'));
  await p.tick(1000);
  step('left before the delay: it never shows');
});

scenario('next-tab-immediate', {}, async (p, step, tab) => {
  await enter(p, tab('Projects'));
  await p.tick(350);
  step('the first tip');
  await leave(p, tab('Projects'));
  await enter(p, tab('Sessions'));
  step('moving to the next tab: at once, without the delay');
  await p.tick(1000);
  step('and it stays: the pending hide was cancelled');
  await enter(p, tab('Sessions'));
  step('the same tab again: nothing changes');
});

scenario('leave-hides', {}, async (p, step, tab) => {
  await enter(p, tab('Files'));
  await p.tick(350);
  step('shown');
  await leave(p, tab('Files'));
  await p.tick(199);
  step('199 ms after leaving: still there');
  await p.tick(1);
  step('200 ms: hidden, the tab no longer described');
});

scenario('enter-tip-keeps', {}, async (p, step, tab) => {
  await enter(p, tab('Stats'));
  await p.tick(350);
  await leave(p, tab('Stats'));
  await p.tick(100);
  await p.fire('main', p.el('.sidebar-tip'), 'mouseenter', { bubbles: false, kind: 'MouseEvent' });
  await p.tick(1000);
  step('the pointer reached the tip: it stays');
  await p.fire('main', p.el('.sidebar-tip'), 'mouseleave', { bubbles: false, kind: 'MouseEvent' });
  await p.tick(199);
  step('leaving the tip: 199 ms');
  await p.tick(1);
  step('200 ms: hidden');
});

scenario('window-button', {}, async (p, step, tab) => {
  await enter(p, tab('Stats'));
  await p.tick(350);
  step('the Stats tip with its button');
  await p.click(p.el('.sidebar-tip-window'));
  step('a click on the button: openToolWindow("stats"), the tip hidden, the tab not clicked');
  await leave(p, tab('Stats'));
  await p.tick(200);
  await enter(p, tab('Task Manager'));
  await p.tick(350);
  step('the Task Manager tip');
  await p.click(p.el('.sidebar-tip-window'));
  step('openToolWindow("task-manager")');
});

scenario('click-tab-hides', {}, async (p, step, tab) => {
  await enter(p, tab('Plans'));
  await p.tick(350);
  step('shown');
  await p.click(tab('Plans'));
  step('a click on the tab hides it');
  await enter(p, tab('Files'));
  await p.tick(100);
  await p.click(tab('Files'));
  await p.tick(1000);
  step('a click before the delay: it never shows');
});

scenario('focus-visible', {}, async (p, step, tab) => {
  await p.fire('main', tab('Projects'), 'focus', { bubbles: false, kind: 'FocusEvent' });
  step('focus that is not :focus-visible: nothing');
  p.state.flags.focusVisible = true;
  await p.fire('main', tab('Projects'), 'focus', { bubbles: false, kind: 'FocusEvent' });
  step('keyboard focus: shown at once');
  await p.fire('main', tab('Stats'), 'focus', { bubbles: false, kind: 'FocusEvent' });
  step('focus on the next tab: its tip');
});

scenario('blur-and-focusout', {}, async (p, step, tab) => {
  p.state.flags.focusVisible = true;
  await p.fire('main', tab('Stats'), 'focus', { bubbles: false, kind: 'FocusEvent' });
  step('shown by focus');
  await p.fire('main', tab('Stats'), 'blur', { bubbles: false, relatedTarget: p.el('.sidebar-tip-window'), kind: 'FocusEvent' });
  await p.tick(1000);
  step("blur onto the tip's button: it stays");
  await p.fire('main', p.el('.sidebar-tip'), 'focusout', { bubbles: true, relatedTarget: tab('Stats'), kind: 'FocusEvent' });
  await p.tick(1000);
  step('focusout of the tip back to its tab: it stays');
  await p.fire('main', p.el('.sidebar-tip'), 'focusout', { bubbles: true, relatedTarget: p.el('#elsewhere'), kind: 'FocusEvent' });
  step('focusout elsewhere: going');
  await p.tick(200);
  step('200 ms: hidden');
  await p.fire('main', tab('Plans'), 'focus', { bubbles: false, kind: 'FocusEvent' });
  await p.fire('main', tab('Plans'), 'blur', { bubbles: false, kind: 'FocusEvent' });
  await p.tick(200);
  step('blur to nothing: hidden after 200 ms');
});

scenario('escape', {}, async (p, step, tab) => {
  await p.fire('main', 'document', 'keydown', { key: 'Escape', kind: 'KeyboardEvent' });
  step('Escape with no tip: nothing');
  await enter(p, tab('Projects'));
  await p.tick(350);
  await p.fire('main', 'document', 'keydown', { key: 'a', kind: 'KeyboardEvent' });
  step('another key: it stays');
  await p.fire('main', 'document', 'keydown', { key: 'Escape', kind: 'KeyboardEvent' });
  step('Escape: hidden');
});

scenario('window-blur-resize', {}, async (p, step, tab) => {
  await enter(p, tab('Projects'));
  await p.tick(350);
  await p.fire('main', 'window', 'blur');
  step('the window loses focus: hidden');
  await enter(p, tab('Sessions'));
  await p.tick(350);
  await p.fire('main', 'window', 'resize');
  step('the window resizes: hidden');
});

scenario('detached', {}, async (p, step, tab) => {
  await p.detach();
  // The page fits the main area on the next frame (a resize hides a tip): let it pass.
  await p.tick(16);
  await enter(p, tab('Global settings'), 'child');
  await p.tick(350);
  step('detached: the tip moves to the sidebar window and is placed with its width (300)');
  await leave(p, tab('Global settings'), 'child');
  await p.tick(200);
  await enter(p, tab('Stats'), 'child');
  await p.tick(350);
  step('a tab with a button, in the sidebar window');
  await p.click(p.el('.sidebar-tip-window'));
  step('its button: openToolWindow, hidden');
  await p.fire('child', 'document', 'keydown', { key: 'Escape', kind: 'KeyboardEvent' });
  await enter(p, tab('Global settings'), 'child');
  await p.tick(350);
  await p.fire('child', 'document', 'keydown', { key: 'Escape', kind: 'KeyboardEvent' });
  step('Escape in the sidebar window hides it');
  await enter(p, tab('Global settings'), 'child');
  await p.tick(350);
  await p.fire('child', 'window', 'blur');
  step('blur of the sidebar window hides it');
  await enter(p, tab('Global settings'), 'child');
  await p.tick(350);
  await p.fire('child', 'window', 'resize');
  step('resize of the sidebar window hides it');
  await p.redock();
  await p.tick(16);
  await enter(p, tab('Global settings'));
  await p.tick(350);
  step('back in the main window: the tip comes back to it, placed with its width (1000)');
});

module.exports = { SCENARIOS };
