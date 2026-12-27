// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Sessions tab: dragging a session into the split.
// Part of sessions-tab-scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, runRows } = require('./sessions-tab-scenarios-base');
const { must } = require('./common');

// ---- Dragging a session into the split ----

/** A DataTransfer stand-in. */
const dataTransfer = () => ({
  /** @type {Record<string, string>} */ data: {},
  /** @type {string[]} */ types: [],
  effectAllowed: '',
  dropEffect: '',
  setData(/** @type {string} */ type, /** @type {string} */ value) {
    this.data[type] = value;
    if (!this.types.includes(type)) this.types.push(type);
  },
  getData(/** @type {string} */ type) {
    return this.data[type] || '';
  },
});

/** A drag or mouse event of `type` on `target`. @param {import('./types').SessionsTabPage} p */
function fire(p, /** @type {Element} */ target, /** @type {string} */ type, /** @type {{ dt?: object, x?: number, y?: number, related?: Element | null, button?: number }} */ options = {}) {
  const { dt, x = 0, y = 0, related = null, button = 0 } = options;
  const event = new p.w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, relatedTarget: related, button });
  if (dt) Object.defineProperty(event, 'dataTransfer', { value: dt });
  target.dispatchEvent(event);
  return event;
}

/** The session shown alone in the terminal area, as the drop target. @param {import('./types').SessionsTabPage} p @param {number} i */
function showAlone(p, i) {
  p.w.activeSessionId = must(p.ids[i]);
  const entry = must(p.w.openSessions.get(must(p.ids[i])));
  entry.element.classList.add('visible');
  return entry.element;
}

SCENARIOS['row-arming'] = (golden) =>
  runRows(golden, {}, async (p, add) => {
    const { w, env, ids } = p;
    Reflect.set(must(w.sessionMap.get(must(ids[3]))), 'archived', 0);
    const row = p.drawerRows([must(ids[0]), must(ids[1]), must(ids[2]), must(ids[3])], [must(ids[3])]);
    must(w.openSessions.get(must(ids[2]))).closed = true;
    must(w.openSessions.get(must(ids[1]))).shadow = {};
    const state = () => ({ draggable: [must(ids[0]), must(ids[1]), must(ids[2]), must(ids[3])].map((id) => `${p.short(id)}: ${row(id).draggable}`) });
    add('rows: S4 is a Pinned row (draggable anyway)', state());
    fire(p, row(must(ids[0])), 'mousedown');
    add("a press on an open session's row arms it", state());
    fire(p, row(must(ids[0])), 'mouseup');
    add('mouseup puts it back', state());
    fire(p, row(must(ids[0])).querySelector('button'), 'mousedown');
    add('a press on a button in the row: not armed', state());
    fire(p, row(must(ids[0])), 'mousedown', { button: 2 });
    add('a right press: not armed', state());
    fire(p, row(must(ids[2])), 'mousedown');
    fire(p, row(must(ids[1])), 'mousedown');
    add("a closed session's row and one in a window of its own: not armed", state());
    fire(p, row(must(ids[3])), 'mousedown');
    fire(p, row(must(ids[3])), 'mouseup');
    add('a Pinned row stays draggable after the press', state());
    fire(p, env.document.body, 'mousedown');
    add('a press elsewhere: nothing');
    fire(p, row(must(ids[0])), 'mousedown');
    fire(p, row(must(ids[0])), 'mousedown');
    fire(p, row(must(ids[0])), 'mouseup');
    add('pressed twice, released once', state());
  });

SCENARIOS['drag-into-split'] = (golden) =>
  runRows(golden, {}, async (p, add) => {
    const { doc, env, ids } = p;
    const row = p.drawerRows([must(ids[0]), must(ids[2]), must(ids[1])]);
    const target = showAlone(p, 0);
    const dt = dataTransfer();
    const hint = () => {
      const el = doc.getElementById('session-drop-hint');
      return el ? { hidden: el.hidden, style: el.getAttribute('style') } : null;
    };
    const reached = /** @type {string[]} */ ([]);
    for (const type of ['dragenter', 'dragleave', 'dragover', 'drop']) target.addEventListener(type, () => reached.push(type));
    fire(p, row(must(ids[2])), 'mousedown');
    fire(p, row(must(ids[2])), 'dragstart', { dt });
    add("dragstart on S3's row: its id and title in the data, a move", { data: dt.data, types: dt.types, effect: dt.effectAllowed, hint: hint() });
    const enter = fire(p, target, 'dragenter', { dt, x: 120, y: 200 });
    add('dragenter over the terminals stops there: a terminal would mark itself as a file drop', { reached: reached.splice(0), prevented: enter.defaultPrevented });
    const over = fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    add('dragover on the left of the session shown alone: the left half is lit', { reached: reached.splice(0), prevented: over.defaultPrevented, effect: dt.dropEffect, hint: hint() });
    fire(p, target, 'dragover', { dt, x: 480, y: 200 });
    add('on the right: the right half', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 300, y: 60 });
    add('near the top: the upper half', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 300, y: 340 });
    add('near the bottom: the lower half', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 900, y: 900 });
    add('outside the pane: no half is lit', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    fire(p, doc.getElementById('elsewhere'), 'dragover', { dt, x: 120, y: 200 });
    add('over something that is not the terminals: the hint is hidden', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    fire(p, target, 'dragleave', { dt, related: doc.body });
    add('dragleave over the terminals stops there too', { reached: reached.splice(0), hint: hint() });
    fire(p, doc.body, 'dragleave', { dt, related: null });
    add('the pointer leaves the window: no half is lit', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    fire(p, doc.body, 'dragleave', { dt, related: target });
    add('dragleave to another element: the hint stays', { hint: hint() });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    const drop = fire(p, target, 'drop', { dt, x: 120, y: 200 });
    await env.settle();
    add('drop on the left: the session is placed beside S1 (placeTileDrop) and shown, the drag is over', { reached: reached.splice(0), prevented: drop.defaultPrevented, layouts: p.layouts(), hint: hint(), draggable: row(must(ids[2])).draggable });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    add('no drag any more: dragover is left alone', { reached: reached.splice(0), hint: hint() });
  });

SCENARIOS['drag-cannot-drop'] = (golden) =>
  runRows(golden, {}, async (p, add) => {
    const { w, doc, env, ids } = p;
    const row = p.drawerRows([must(ids[1]), must(ids[2]), must(ids[3]), must(ids[5])]);
    const target = showAlone(p, 0);
    const hint = () => {
      const el = doc.getElementById('session-drop-hint');
      return el ? { hidden: el.hidden, style: el.getAttribute('style') } : null;
    };
    const tryDrop = async (/** @type {number} */ i, /** @type {string} */ name) => {
      const dragDt = dataTransfer();
      fire(p, row(must(ids[i])), 'dragstart', { dt: dragDt });
      const over = fire(p, target, 'dragover', { dt: dragDt, x: 120, y: 200 });
      const drop = fire(p, target, 'drop', { dt: dragDt, x: 120, y: 200 });
      await env.settle();
      add(name, { data: dragDt.data, overPrevented: over.defaultPrevented, dropPrevented: drop.defaultPrevented, layouts: p.layouts(), hint: hint() });
    };
    await tryDrop(1, 'a session of another project (S2 onto S1): no hint, nothing placed');
    await tryDrop(3, 'a session of no project (S4)');
    must(w.openSessions.get(must(ids[2]))).closed = true;
    await tryDrop(2, 'a stopped session: no drag starts at all');
    must(w.openSessions.get(must(ids[2]))).closed = false;
    must(w.openSessions.get(must(ids[2]))).shadow = {};
    await tryDrop(2, 'a session in a window of its own');
    must(w.openSessions.get(must(ids[2]))).shadow = null;
    Reflect.set(must(w.sessionMap.get(must(ids[2]))), 'archived', 1);
    await tryDrop(2, 'an archived session');
    Reflect.set(must(w.sessionMap.get(must(ids[2]))), 'archived', 0);
    w.activeSessionId = null;
    await tryDrop(2, 'nothing shown to drop on');
    w.activeSessionId = must(ids[2]);
    await tryDrop(2, 'a session onto itself');
  });

SCENARIOS['drag-ends'] = (golden) =>
  runRows(golden, {}, async (p, add) => {
    const { w, doc, env, ids } = p;
    const row = p.drawerRows([must(ids[0]), must(ids[2])]);
    const target = showAlone(p, 0);
    const hint = () => {
      const el = doc.getElementById('session-drop-hint');
      return el ? el.hidden : null;
    };
    const dt = dataTransfer();
    fire(p, row(must(ids[2])), 'mousedown');
    fire(p, row(must(ids[2])), 'dragstart', { dt });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    add('a drag over the terminals', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
    fire(p, doc.body, 'drop', { dt, x: 5, y: 5 });
    add('dropped anywhere else: the drag ends a tick later, not at once', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
    await env.tick(1);
    add('a tick later: over', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
    fire(p, row(must(ids[2])), 'mousedown');
    fire(p, row(must(ids[2])), 'dragstart', { dt });
    fire(p, target, 'dragover', { dt, x: 120, y: 200 });
    fire(p, doc.body, 'dragend', { dt });
    add('dragend: over, the hint hidden, the row put back', { hiddenHint: hint(), draggable: row(must(ids[2])).draggable });
    fire(p, doc.body, 'drop', { dt });
    await env.tick(1);
    add('a drop with no drag under way: nothing', { hiddenHint: hint() });
    fire(p, row(must(ids[2])), 'mousedown');
    fire(p, row(must(ids[2])), 'dragstart', { dt });
    fire(p, doc.getElementById('elsewhere'), 'dragover', { dt, x: 1, y: 1 });
    add('over something else with a drag under way: the hint is hidden (and made if it was not there)', { hiddenHint: hint() });
    fire(p, target, 'dragover', { dt: dataTransfer(), x: 120, y: 200 });
    add('a drag with other data over the terminals (a file): not ours, left alone', { hiddenHint: hint() });
    w.endSessionDrag();
    add('endSessionDrag', { hiddenHint: hint() });
  });

SCENARIOS['drag-pane-header'] = (golden) =>
  run(golden, {}, async (p, add) => {
    const { w, doc, ids } = p;
    const header = doc.createElement('div');
    header.className = 'tile-pane-header';
    doc.body.appendChild(header);
    const startOn = (/** @type {string} */ id, /** @type {Element} */ el) => {
      const dt = dataTransfer();
      const event = new w.MouseEvent('dragstart', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: dt });
      el.addEventListener('dragstart', (e) => w.startSessionDrag(e, id), { once: true });
      el.dispatchEvent(event);
      return { prevented: event.defaultPrevented, data: dt.data, effect: dt.effectAllowed };
    };
    add('a pane header of an open session: its id and title, a move', { drag: startOn(must(ids[2]), header) });
    w.endSessionDrag();
    must(w.openSessions.get(must(ids[2]))).closed = true;
    add('a pane header of a stopped session: nothing to drag, the drag is cancelled', { drag: startOn(must(ids[2]), header) });
    add('an unknown id from a pane header', { drag: startOn('nobody', header) });
    add("a drawer's row of a stopped session: left alone (it may still reorder its group)", { drag: startOn(must(ids[2]), doc.body) });
    add('no id', { drag: startOn('', header) });
  });

SCENARIOS['can-drop'] = (golden) =>
  run(golden, { sessions: 8 }, async (p, add) => {
    const { w, ids } = p;
    must(w.openSessions.get(must(ids[6]))).closed = true;
    must(w.openSessions.get(must(ids[2]))).shadow = {};
    Reflect.set(must(w.sessionMap.get(must(ids[4]))), 'archived', 1);
    const can = (/** @type {number} */ a, /** @type {number} */ b) => w.canDropSession(must(ids[a]), must(ids[b]));
    add('canDropSession', {
      sameProject: can(0, 4),
      toATargetInAWindow: can(0, 2),
      fromASessionInAWindow: can(2, 0),
      archived: can(4, 0),
      closed: can(6, 0),
      otherProject: can(0, 1),
      noProject: can(3, 0),
      self: can(0, 0),
      unknown: w.canDropSession('zz', must(ids[0])),
      noTarget: w.canDropSession(must(ids[0]), null),
      noId: w.canDropSession(null, must(ids[0])),
    });
  });
