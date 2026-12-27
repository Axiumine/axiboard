// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Order by dragging (legacy/projects-view.js, "Order by dragging: the Starred section, and each
// drawer's Pinned group"): which rows can be dragged, the marks while a row is over another, the
// dropped order handed to main (setStarredOrder, setPinnedOrder) and shown at once, the error path,
// rows that are not of the group. The legacy capture (order.capture.test.ts) writes the goldens;
// the TypeScript twin (src/renderer/views/projects/order.golden.test.tsx) must match them.
// Made-up demo data only.
import type { Driver, Scenario } from './list-world';
import { dataOf, element, jsonList } from '../read';

type Json = Record<string, unknown>;
const ui = (d: Driver): Json => d.world.projectsUi;
const order = (d: Driver): Array<string | undefined> => Array.from(d.world.projectsContent.querySelectorAll('.proj-row[data-order-group]')).map((el) => dataOf(el).projectId);
const pinned = (d: Driver): Array<string | undefined> => Array.from(d.world.projectsContent.querySelectorAll('.pane-session[data-order-group]')).map((el) => dataOf(el).sessionId);
const ranks = (d: Driver): unknown => d.world.cachedProjectTreeAll.projects.map((p) => [p.id, p.starRank]);
const p2 = '#proj-p2';
const p1 = '#proj-p1';

export const SCENARIOS: Record<string, Scenario> = {
  'starred-drop-after': {
    results: { setStarredOrder: {} },
    async run(d) {
      await d.call('renderProjectList');
      d.snap('the Starred section, draggable rows', { order: order(d) });
      const start = await d.drag(p2, 'dragstart');
      d.snap('dragging the first row', start);
      const over = await d.drag(p1, 'dragover', { clientY: 5 });
      d.snap('over the lower half of the second', over);
      const overBefore = await d.drag(p1, 'dragover', { clientY: 0 });
      d.snap('over its upper half', overBefore);
      const own = await d.drag(p2, 'dragover', { clientY: 5 });
      d.snap('over itself', own);
      await d.drag(p1, 'dragleave', { related: '#proj-p3' });
      d.snap('left towards another row');
      await d.drag(p1, 'dragover', { clientY: 5 });
      await d.drag(p1, 'dragleave', { related: '#proj-p1 .proj-name' });
      d.snap('left towards its own child keeps the mark');
      const drop = await d.drag(p1, 'drop', { clientY: 5 });
      await d.settle();
      d.snap('dropped after the second: shown at once, kept by main', { drop, order: order(d), ranks: ranks(d) });
      await d.drag(p1, 'dragend');
      d.snap('drag over');
    },
  },
  'starred-drop-before-and-error': {
    results: { setStarredOrder: { error: 'Cannot save the order' } },
    async run(d) {
      await d.call('renderProjectList');
      await d.drag(p1, 'dragstart');
      await d.drag(p2, 'dragover', { clientY: 0 });
      const drop = await d.drag(p2, 'drop', { clientY: 0 });
      await d.settle();
      d.snap('dropped before the first, main refuses', { drop, order: order(d), ranks: ranks(d) });
    },
  },
  'starred-drop-nowhere': {
    results: { setStarredOrder: {} },
    async run(d) {
      await d.call('renderProjectList');
      await d.drag(p2, 'dragstart');
      await d.drag(p2, 'dragover', { clientY: 5 });
      const drop = await d.drag(p2, 'drop', { clientY: 5 });
      d.snap('dropped on itself: nothing moves, no call', { drop, order: order(d) });
      const stray = await d.drag(p1, 'drop', { clientY: 0 });
      d.snap('a drop with no drag in progress is not taken', stray);
      const strayOver = await d.drag(p1, 'dragover', { clientY: 0 });
      d.snap('nor is a dragover', strayOver);
    },
  },
  'rows-of-other-groups': {
    results: { setStarredOrder: {}, setPinnedOrder: {} },
    async run(d) {
      ui(d).expandedProjects = { p3: true };
      await d.call('renderProjectList');
      d.snap('a drawer with a Pinned group', { order: order(d), pinned: pinned(d) });
      await d.drag(p2, 'dragstart');
      const onPinned = await d.drag('.pane-session[data-session-id="c14"]', 'dragover', { clientY: 0 });
      d.snap('a starred row over a pinned one is refused', onPinned);
      const onActive = await d.drag('#proj-p3', 'dragover', { clientY: 0 });
      d.snap('and over a row that is not marked', onActive);
      const ignored = await d.drag('#proj-p3', 'dragstart');
      d.snap('a row that is not marked cannot start a drag', { ignored, dragging: d.world.projectsContent.querySelectorAll('.is-dragging').length });
      await d.drag(p2, 'dragend');
      d.snap('end');
    },
  },
  'pinned-drag': {
    results: { setPinnedOrder: {} },
    async run(d) {
      ui(d).expandedProjects = { p3: true };
      await d.call('renderProjectList');
      await d.settle();
      d.snap('the Pinned group of a drawer', { pinned: pinned(d) });
      await d.drag('.pane-session[data-session-id="c13"]', 'dragstart');
      await d.drag('.pane-session[data-session-id="c14"]', 'dragover', { clientY: 0 });
      d.snap('over the first pinned row');
      const drop = await d.drag('.pane-session[data-session-id="c14"]', 'drop', { clientY: 0 });
      await d.settle();
      d.snap('dropped before it: the drawer shows it at once', {
        drop,
        pinned: pinned(d),
        ranks: jsonList(d.world.cachedProjectTreeAll.projects.find((p) => p.id === 'p3')?.sessions)
          .filter((s) => s.pinRank !== undefined)
          .map((s) => [s.sessionId, s.pinRank]),
      });
      await d.drag('.pane-session[data-session-id="c13"]', 'dragend');
      d.snap('end');
    },
  },
  'pinned-error': {
    results: { setPinnedOrder: { error: 'No luck' } },
    async run(d) {
      ui(d).expandedProjects = { p1: true };
      d.world.cachedProjectTreeAll.projects.find((p) => p.id === 'p1')?.sessions;
      await d.call('renderProjectList');
      await d.settle();
      d.snap('the drawer of the first project', { pinned: pinned(d) });
      await d.call('setPinnedOrder', ['a4'], 'pinned:p1');
      d.snap('an order main refuses');
      await d.call('setStarredOrder', ['p1', 'missing', 'p2']);
      d.snap('an unknown id in the starred order', { ranks: ranks(d) });
    },
  },
  'mark-and-clear': {
    async run(d) {
      await d.call('renderProjectList');
      const row = element(d.world.projectsContent.querySelector('#proj-p3'));
      await d.call('markOrderRow', row, 'demo', 'p3');
      d.snap('a row marked by hand', { group: row.dataset.orderGroup, id: row.dataset.orderId, draggable: row.getAttribute('draggable') });
      await d.drag(p2, 'dragstart');
      await d.drag('#proj-p3', 'dragover', { clientY: 0 });
      d.snap('marks while over', { marked: d.world.projectsContent.querySelectorAll('.drop-before, .drop-after').length });
      await d.call('clearOrderDropMarks');
      d.snap('all marks cleared', { marked: d.world.projectsContent.querySelectorAll('.drop-before, .drop-after').length });
      await d.call('clearOrderDropMarks', row);
    },
  },
};
