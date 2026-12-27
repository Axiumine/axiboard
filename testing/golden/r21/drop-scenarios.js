// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Files dragged from outside the app over the sidebar (legacy files-drop.js; later its rewrite): a
// drop zone of two halves over the sidebar's box, in the main window or in the sidebar's own.
// Driven through drag events on #sidebar and the windows (window-page.js `drag`), with the
// sidebar's box stubbed (left 10, top 20, 260 x 400: its middle is at y 220), so the same scenarios
// run before and after the conversion (test/sidebar-window-golden.test.js). Goldens:
// __goldens__/drop-<name>.json. A step is the page's snapshot (window-scenarios.js) with the drop
// zone (parts) and what the page did to the event (`event`).
const { runScenario } = require('./window-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

/** @typedef {(label: string, where: import('./types').Where, type: string, init?: import('./types').DragInit & { target?: Element }) => Promise<void>} Drag */

/**
 * @param {string} name
 * @param {import('./window-page').WindowPageOptions} opts
 * @param {(page: import('./types').WindowPage, add: import('./types').AddStep, drag: Drag) => Promise<void>} body
 */
const scenario = (name, opts, body) => {
  SCENARIOS[name] = (golden) =>
    runScenario(golden, opts, async (p, add) => {
      p.stubRect(p.el('#sidebar'), { left: 10, top: 20, width: 260, height: 400 });
      /**
       * Drags `type` over the sidebar (or `target`) in `where`, and takes the step.
       * @param {string} label
       * @param {'main'|'child'} where
       * @param {string} type
       * @param {import('./types').DragInit & { target?: Element }} [init]
       */
      const drag = async (label, where, type, init = {}) => {
        const event = await p.drag(where, init.target || p.el('#sidebar'), type, init);
        add(label, { html: 'none', parts: ['#sidebar-drop-overlay'], extra: { event } });
      };
      await body(p, add, drag);
    });
};

const UPPER = 100;
const LOWER = 300;

scenario('halves', {}, async (p, add, drag) => {
  await drag('dragenter over the upper half: the zone shows, "here" lit', 'main', 'dragenter', { clientY: UPPER });
  await drag('dragover in the lower half: "window" lit, dropEffect copy', 'main', 'dragover', { clientY: LOWER });
  await drag('dragover in the upper half again', 'main', 'dragover', { clientY: UPPER });
  await drag('exactly in the middle: the lower half', 'main', 'dragover', { clientY: 220 });
  await drag('just above the middle: the upper half', 'main', 'dragover', { clientY: 219 });
});

scenario('without-files', {}, async (p, add, drag) => {
  await drag('a text drag enters: ignored', 'main', 'dragenter', { clientY: UPPER, types: ['text/plain'] });
  await drag('and moves over: ignored', 'main', 'dragover', { clientY: UPPER, types: ['text/plain'] });
  await drag('a drag with no types at all', 'main', 'dragover', { clientY: UPPER, types: [] });
  await drag('leaves: ignored', 'main', 'dragleave', { types: ['text/plain'] });
  await drag('is dropped: not taken, nothing opens', 'main', 'drop', { clientY: UPPER, types: ['text/plain'], files: [{ path: '/demo/a.txt' }] });
});

scenario('nested-depth', {}, async (p, add, drag) => {
  await drag('enters the sidebar', 'main', 'dragenter', { clientY: UPPER });
  await drag('enters a child of it (depth 2)', 'main', 'dragenter', { clientY: UPPER, target: p.el('#sidebar-content') });
  await drag('leaves the child: still shown', 'main', 'dragleave', { target: p.el('#sidebar-content') });
  await drag('leaves the sidebar: hidden', 'main', 'dragleave');
  await drag('leaves once more at depth 0: stays hidden', 'main', 'dragleave');
  await drag('enters again after that: depth 1, shown', 'main', 'dragenter', { clientY: LOWER });
  await drag('one leave hides it', 'main', 'dragleave');
});

scenario('drop-here', {}, async (p, add, drag) => {
  await drag('over the upper half', 'main', 'dragenter', { clientY: UPPER });
  await drag('dropped there with three files, one of them without a path, one that throws', 'main', 'drop', {
    clientY: UPPER,
    files: [{ path: '/demo/a.txt' }, { boom: true }, { path: '' }, { path: '/demo/b.md' }],
  });
});

scenario('drop-window', {}, async (p, add, drag) => {
  await drag('over the lower half', 'main', 'dragenter', { clientY: LOWER });
  await drag('dropped there with one file', 'main', 'drop', { clientY: LOWER, files: [{ path: '/demo/c.txt' }] });
  await drag('enters again', 'main', 'dragenter', { clientY: LOWER });
  await drag('dropped in the upper half with no files in it: openDroppedFiles gets an empty list', 'main', 'drop', { clientY: UPPER, files: [] });
});

scenario('collapsed', {}, async (p, add, drag) => {
  await p.run((w) => w.document.getElementById('sidebar').classList.add('collapsed'));
  await drag('a file enters the collapsed sidebar: no zone', 'main', 'dragenter', { clientY: UPPER });
  await drag('moves over it: no zone', 'main', 'dragover', { clientY: UPPER });
  await drag('is dropped: taken, nothing opens', 'main', 'drop', { clientY: UPPER, files: [{ path: '/demo/a.txt' }] });
  await p.run((w) => w.document.getElementById('sidebar').classList.remove('collapsed'));
  await drag('expanded: enters, the zone shows', 'main', 'dragenter', { clientY: UPPER });
  await p.run((w) => w.document.getElementById('sidebar').classList.add('collapsed'));
  await drag('collapsed meanwhile and dropped: the zone goes, nothing opens', 'main', 'drop', { clientY: UPPER, files: [{ path: '/demo/a.txt' }] });
});

scenario('dismiss', {}, async (p, add, drag) => {
  const show = (/** @type {string} */ label) => drag(label, 'main', 'dragenter', { clientY: UPPER });
  await show('a file enters');
  await p.fire('main', 'window', 'dragend');
  add('window dragend: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await show('enters again');
  await p.fire('main', 'window', 'blur');
  add('window blur: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await show('enters again');
  await p.fire('main', 'body', 'drop');
  add('a drop elsewhere in the document: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await p.fire('main', 'window', 'blur');
  await p.fire('main', 'body', 'drop');
  add('blur and drop with no zone shown: nothing', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await show('enters once more, depth 1');
  await p.fire('main', 'window', 'dragend');
  await drag('after a dragend the depth starts again: one leave hides', 'main', 'dragenter', { clientY: UPPER });
  await drag('left once', 'main', 'dragleave');
});

scenario('detached', {}, async (p, add, drag) => {
  await p.detach();
  add('detached', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await drag('in the sidebar window: dragenter over the upper half', 'child', 'dragenter', { clientY: UPPER });
  await drag('dragover in the lower half', 'child', 'dragover', { clientY: LOWER });
  await p.fire('child', 'window', 'dragend');
  add('dragend in the sidebar window: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await drag('enters again', 'child', 'dragenter', { clientY: UPPER });
  await p.fire('child', 'window', 'blur');
  add('blur of the sidebar window: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await drag('enters again', 'child', 'dragenter', { clientY: LOWER });
  await p.fire('child', 'body', 'drop');
  add('a drop elsewhere in the sidebar window: the zone goes', { html: 'none', parts: ['#sidebar-drop-overlay'] });
  await drag('enters again', 'child', 'dragenter', { clientY: LOWER });
  await drag('dropped on the sidebar in its window', 'child', 'drop', { clientY: LOWER, files: [{ path: '/demo/d.txt' }] });
  await p.redock();
  await drag('after the redock the zone works in the main window', 'main', 'dragenter', { clientY: UPPER });
});

module.exports = { SCENARIOS };
