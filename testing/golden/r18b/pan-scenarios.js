// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview's hand tool (session-overview-pan.js; later
// views/overview/pan): the button at the end of the page's header, the shield
// over the body, a pointer drag that scrolls the carousel under the pointer, then
// the cards area, then moves the area past its edge (clamped), the wheel, the
// double click that puts the area back, a maximized card, a layout change, and
// the page closing. Driven through the page's globals and DOM events
// (r18a/overview-page.js), so the same scenarios run before and after the
// conversion (test/overview-pan-golden.test.js).
// Goldens: testing/golden/r18b/__goldens__/pan-*.json.
//
// jsdom has no scrolling, pointer capture or elementsFromPoint: the scenarios give
// the cards area and the carousels a scroll position that clamps like a browser's
// (`scrollable`), `Element.setPointerCapture` (logged) and `document.elementsFromPoint`
// (what `hit.el` says), the same way before and after the conversion.
//
// What a module has to keep (found by reading the legacy file):
// 1. mountOverviewPan(root) (the page's mount hook) appends `button.ov-pan-btn`
//    (type button, the hand icon as innerHTML) as the LAST child of `.ov-header`;
//    the button's title, aria-label "Hand tool", aria-pressed and `.active`
//    follow the tool. unmountOverviewPan (the page's unmount) turns the tool off,
//    resets the offsets and removes the button.
// 2. Turning it on appends `div.ov-pan-shield` as the last child of `.ov-body`;
//    while a drag is under way it has `.dragging`. Listeners: pointerdown,
//    pointermove, pointerup / pointercancel / lostpointercapture, wheel
//    (non-passive), dblclick, contextmenu (prevented).
// 3. The offsets are CSS variables --ov-pan-x / --ov-pan-y on `.ov-cards` and the
//    attribute `data-panned=""` while either is not 0 (an attribute, because the
//    page rewrites the cards area's classes), never a class.
// 4. pointerdown calls preventDefault and shield.setPointerCapture(pointerId);
//    only the left and the middle button start a drag. A maximized card: drags
//    and wheel move nothing (the wheel is still prevented).
const { loadOverviewPage } = require('../r18a/overview-page');
const { runPage, saved, legacyExists, GOLDENS, must } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacyPan = () => legacyExists('session-overview-pan.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const REGION = '#session-overview';

/**
 * @param {import('./types').Golden} golden
 * @param {import('./types').OverviewOptions} [more]
 */
const page = (golden, more = {}) => loadOverviewPage(golden, { sessions: 4, ready: true, state: () => 'running', ...more });

/**
 * @param {import('./types').Golden} golden
 * @param {import('./types').OverviewOptions} more
 * @param {import('./types').Body<import('./types').OverviewPage>} body
 */
const run = (golden, more, body) => runPage(golden, page(golden, more), body, REGION);

/**
 * A scroll position that clamps like a browser's: 0 to `maxX` across, 0 to `maxY` down.
 * @param {import('./types').PageElement} el
 * @param {number} maxX
 * @param {number} maxY
 */
function scrollable(el, maxX, maxY) {
  let left = 0;
  let top = 0;
  Object.defineProperties(el, {
    scrollLeft: { configurable: true, get: () => left, set: (/** @type {number} */ value) => { left = Math.min(maxX, Math.max(0, value)); } },
    scrollTop: { configurable: true, get: () => top, set: (/** @type {number} */ value) => { top = Math.min(maxY, Math.max(0, value)); } },
  });
}

/**
 * What jsdom lacks, for the hand tool. `hit.el` is what document.elementsFromPoint says is under the pointer.
 * @param {import('./types').OverviewPage} p the page
 * @param {{ maxX?: number, maxY?: number, carouselMax?: [number, number] }} [options]
 */
function prepare(p, options = {}) {
  const { maxX = 0, maxY = 0, carouselMax = [0, 0] } = options;
  const { w, doc, log } = p;
  /** @type {{ el: import('./types').PageElement | null }} */ const hit = { el: null };
  doc.elementsFromPoint = () => (hit.el ? [hit.el, doc.body] : [doc.body]);
  w.HTMLElement.prototype.setPointerCapture = function (/** @type {number} */ id) { log.push(`setPointerCapture ${id} on ${this.className}`); };
  p.geometry.width = 1000;
  p.geometry.height = 600;
  const cards = doc.querySelector('.ov-cards');
  scrollable(cards, maxX, maxY);
  const carousels = [...doc.querySelectorAll('.ov-group-cards')];
  for (const el of carousels) scrollable(el, carouselMax[0], carouselMax[1]);
  return { hit, cards, carousels };
}

/** The state of the hand tool, from the page. @param {import('./types').OverviewPage} p @param {import('./types').PageElement} cards @param {import('./types').PageElement[]} [carousels] */
function state(p, cards, carousels = []) {
  const header = p.doc.querySelector('.ov-header');
  const button = p.doc.querySelector('.ov-pan-btn');
  const shield = p.doc.querySelector('.ov-pan-shield');
  return {
    button: button && { last: header.lastElementChild === button, title: button.title, pressed: button.getAttribute('aria-pressed'), active: button.classList.contains('active') },
    shield: shield && { last: must(shield.parentNode).lastElementChild === shield, parent: must(shield.parentNode).className, classes: shield.className },
    area: { style: cards.getAttribute('style'), panned: cards.hasAttribute('data-panned'), scroll: [cards.scrollLeft, cards.scrollTop] },
    carousels: carousels.map(el => [el.scrollLeft, el.scrollTop]),
  };
}

/** A pointer event of `type` on `target`. @param {import('./types').OverviewPage} p @param {Element} target @param {string} type @param {object} [init] */
function pointer(p, target, type, init = {}) {
  const event = new p.w.PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 500, clientY: 300, ...init });
  target.dispatchEvent(event);
  return event;
}

const shieldOf = (/** @type {import('./types').OverviewPage} */ p) => p.doc.querySelector('.ov-pan-shield');
const handOn = (/** @type {import('./types').OverviewPage} */ p) => p.doc.querySelector('.ov-pan-btn').click();

/**
 * A drag of the pointer from (500, 300): down, a move by each of `moves` ([dx, dy] from the start), up.
 * @param {import('./types').OverviewPage} p
 * @param {Array<[number, number]>} moves
 * @param {object} [init]
 */
function drag(p, moves, init = {}) {
  const shield = shieldOf(p);
  const down = pointer(p, shield, 'pointerdown', init);
  for (const [dx, dy] of moves) pointer(p, shield, 'pointermove', { clientX: 500 + dx, clientY: 300 + dy, ...init });
  return down;
}
const release = (/** @type {import('./types').OverviewPage} */ p, type = 'pointerup') => pointer(p, shieldOf(p), type);

// ---- The button and the shield ----

SCENARIOS['button'] = golden => run(golden, { sessions: 2 }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  prepare(p);
  add('the page has the hand tool\'s button at the end of its header', { tool: state(p, p.doc.querySelector('.ov-cards')) });
  handOn(p);
  add('on: the shield over the body, the button pressed', { tool: state(p, p.doc.querySelector('.ov-cards')) });
  handOn(p);
  add('off: the shield gone', { tool: state(p, p.doc.querySelector('.ov-cards')) });
  handOn(p);
  handOn(p);
  handOn(p);
  add('on, off, on: one shield', { tool: state(p, p.doc.querySelector('.ov-cards')), shields: p.doc.querySelectorAll('.ov-pan-shield').length });
});

SCENARIOS['shield-events'] = golden => run(golden, { sessions: 2 }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  prepare(p);
  p.snap();
  handOn(p);
  const menu = new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  shieldOf(p).dispatchEvent(menu);
  const click = new w.MouseEvent('click', { bubbles: true, cancelable: true });
  shieldOf(p).dispatchEvent(click);
  add('a right click on the shield is prevented; a click is left alone (nothing under it is reached)', { menuPrevented: menu.defaultPrevented, clickPrevented: click.defaultPrevented });
  const down = pointer(p, shieldOf(p), 'pointerdown');
  add('pointerdown: prevented, the pointer captured, the shield dragging', { prevented: down.defaultPrevented, tool: state(p, p.doc.querySelector('.ov-cards')) });
  release(p);
  add('pointerup: not dragging', { tool: state(p, p.doc.querySelector('.ov-cards')) });
  pointer(p, shieldOf(p), 'pointerdown');
  release(p, 'pointercancel');
  add('pointercancel ends a drag too', { tool: state(p, p.doc.querySelector('.ov-cards')) });
  pointer(p, shieldOf(p), 'pointerdown');
  release(p, 'lostpointercapture');
  add('and so does lostpointercapture', { tool: state(p, p.doc.querySelector('.ov-cards')) });
});

// ---- Dragging ----

SCENARIOS['drag-scrolls-page'] = golden => run(golden, { sessions: 6, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p, { maxX: 300, maxY: 500 });
  p.snap();
  handOn(p);
  drag(p, [[-100, -200]]);
  release(p);
  add('drag up and left: the cards area scrolls the other way (the sessions follow the hand)', { tool: state(p, cards) });
  drag(p, [[50, 80]]);
  release(p);
  add('a second drag back: scrolls back', { tool: state(p, cards) });
  drag(p, [[-100, -50], [-250, -150]]);
  release(p);
  add('two moves in one drag: the second is from the first\'s end', { tool: state(p, cards) });
});

SCENARIOS['drag-past-edge'] = golden => run(golden, { sessions: 6, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p, { maxX: 100, maxY: 100 });
  p.snap();
  handOn(p);
  drag(p, [[150, 130]]);
  release(p);
  add('at the top left already: the whole cards area moves, as far as the move', { tool: state(p, cards) });
  drag(p, [[-60, -40]]);
  release(p);
  add('back first: the offset comes back before anything scrolls', { tool: state(p, cards) });
  drag(p, [[-60, -40]]);
  release(p);
  add('then the area scrolls', { tool: state(p, cards) });
  drag(p, [[-400, -300]]);
  release(p);
  add('past the far edge: scrolled to its end, the rest moves the area', { tool: state(p, cards) });
  drag(p, [[2000, 2000]]);
  release(p);
  add('a huge move: clamped to what the area leaves in view (its size less 80 px)', { tool: state(p, cards) });
  drag(p, [[-5000, -5000]]);
  release(p);
  add('and the other way', { tool: state(p, cards) });
  resizeArea(p, 100, 60);
  drag(p, [[500, 500]]);
  release(p);
  add('a small area: nothing is moved past the edge (its size is under the part left in view)', { tool: state(p, cards) });
});

/** The cards area's size, as the page measures it. @param {import('./types').OverviewPage} p @param {number} width @param {number} height */
function resizeArea(p, width, height) {
  p.geometry.width = width;
  p.geometry.height = height;
}

SCENARIOS['drag-carousel'] = golden => run(golden, {
  sessions: 8, localStorage: saved({ group: { by: 'folder', display: 'carousels', axis: 'across' }, layout: { mode: 'grid-across' } }),
}, async (p, add) => {
  const { w, doc, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { hit, cards, carousels } = prepare(p, { maxX: 200, maxY: 200, carouselMax: [150, 0] });
  p.snap();
  handOn(p);
  add('carousels: one per group', { count: carousels.length, tool: state(p, cards, carousels) });
  hit.el = doc.querySelector('.ov-group-cards .ov-card');
  drag(p, [[-100, -50]]);
  release(p);
  add('a drag over a carousel: it scrolls first (across); the cards area takes what it cannot (down)', { tool: state(p, cards, carousels) });
  drag(p, [[-120, 0]]);
  release(p);
  add('the carousel at its end: the cards area takes the rest', { tool: state(p, cards, carousels) });
  hit.el = null;
  drag(p, [[100, 0]]);
  release(p);
  add('a drag over no carousel: the cards area only', { tool: state(p, cards, carousels) });
  hit.el = must(doc.querySelectorAll('.ov-group-cards .ov-card')[2]);
  drag(p, [[200, 0]]);
  release(p);
  add('over the third group\'s carousel', { tool: state(p, cards, carousels) });
});

SCENARIOS['drag-buttons'] = golden => run(golden, { sessions: 4, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p, { maxX: 400, maxY: 400 });
  p.snap();
  handOn(p);
  const right = drag(p, [[-50, -50]], { button: 2 });
  release(p);
  add('the right button does not start a drag', { prevented: right.defaultPrevented, tool: state(p, cards) });
  const middle = drag(p, [[-50, -50]], { button: 1 });
  release(p);
  add('the middle button does', { prevented: middle.defaultPrevented, tool: state(p, cards) });
  pointer(p, shieldOf(p), 'pointermove', { clientX: 400, clientY: 200 });
  add('a move with no drag under way: nothing', { tool: state(p, cards) });
  pointer(p, shieldOf(p), 'pointerdown', { pointerId: 7 });
  pointer(p, shieldOf(p), 'pointermove', { pointerId: 8, clientX: 400, clientY: 200 });
  add('a move of another pointer: nothing', { tool: state(p, cards) });
  pointer(p, shieldOf(p), 'pointermove', { pointerId: 7, clientX: 450, clientY: 250 });
  add('the pointer that went down moves the sessions', { tool: state(p, cards) });
  handOn(p);
  add('the tool turned off in the middle of a drag: the shield goes, the sessions stay', { tool: state(p, cards) });
  handOn(p);
  pointer(p, shieldOf(p), 'pointermove', { pointerId: 7, clientX: 300, clientY: 100 });
  add('a new shield knows no drag', { tool: state(p, cards) });
});

// ---- The wheel ----

SCENARIOS['wheel'] = golden => run(golden, { sessions: 6, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p, { maxX: 300, maxY: 300 });
  p.snap();
  handOn(p);
  const wheel = (/** @type {object} */ init) => {
    const event = new w.WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 500, clientY: 300, ...init });
    shieldOf(p).dispatchEvent(event);
    return event.defaultPrevented;
  };
  let prevented = wheel({ deltaY: -120 });
  add('the wheel up at the top: nothing to scroll, and it never moves the area past the edge', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaY: 120 });
  add('the wheel down scrolls down', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaY: -80 });
  add('the wheel up: back', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaX: 60 });
  add('a sideways wheel', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaY: 60, shiftKey: true });
  add('Shift and the wheel: across', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaX: 20, deltaY: 40, shiftKey: true });
  add('Shift with a sideways delta too: both axes, as they come', { prevented, tool: state(p, cards) });
  prevented = wheel({ deltaX: 10000, deltaY: 10000 });
  add('far past the edges: nothing moves the area', { prevented, tool: state(p, cards) });
});

SCENARIOS['wheel-carousel'] = golden => run(golden, {
  sessions: 8, localStorage: saved({ group: { by: 'folder', display: 'carousels', axis: 'across' }, layout: { mode: 'grid-across' } }),
}, async (p, add) => {
  const { w, doc, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { hit, cards, carousels } = prepare(p, { maxX: 100, maxY: 100, carouselMax: [200, 0] });
  p.snap();
  handOn(p);
  hit.el = doc.querySelector('.ov-group-cards .ov-card');
  const wheel = (/** @type {object} */ init) => {
    const event = new w.WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 500, clientY: 300, ...init });
    shieldOf(p).dispatchEvent(event);
  };
  wheel({ deltaX: 150 });
  add('the wheel over a carousel scrolls it first', { tool: state(p, cards, carousels) });
  wheel({ deltaX: 150 });
  add('then the cards area takes the rest of the move', { tool: state(p, cards, carousels) });
  wheel({ deltaY: 50 });
  add('down: the carousel cannot, the cards area does', { tool: state(p, cards, carousels) });
});

// ---- Putting the sessions back ----

SCENARIOS['dblclick-reset'] = golden => run(golden, { sessions: 6, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p);
  p.snap();
  handOn(p);
  drag(p, [[120, 90]]);
  release(p);
  add('moved past the edge', { tool: state(p, cards) });
  shieldOf(p).dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  add('a double click puts the cards area back (the tool stays on)', { tool: state(p, cards) });
  drag(p, [[120, 90]]);
  release(p);
  handOn(p);
  add('the tool turned off: the sessions stay where they are', { tool: state(p, cards) });
  handOn(p);
  shieldOf(p).dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  add('on again, a double click', { tool: state(p, cards) });
});

SCENARIOS['maximized'] = golden => run(golden, { sessions: 4, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env, ids } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p, { maxX: 300, maxY: 300 });
  p.snap();
  handOn(p);
  w.toggleOverviewMaximize(must(ids[1]));
  p.snap();
  drag(p, [[-100, -100]]);
  release(p);
  const wheel = new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
  shieldOf(p).dispatchEvent(wheel);
  add('a maximized card fills the area: a drag moves nothing, the wheel is prevented and moves nothing', { prevented: wheel.defaultPrevented, tool: state(p, cards) });
  w.toggleOverviewMaximize(must(ids[1]));
  drag(p, [[-100, -100]]);
  release(p);
  add('restored: the drag works', { tool: state(p, cards) });
});

SCENARIOS['reset-on-change'] = golden => run(golden, { sessions: 12, localStorage: saved({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const { cards } = prepare(p);
  p.snap();
  handOn(p);
  drag(p, [[120, 90]]);
  release(p);
  add('moved past the edge', { tool: state(p, cards) });
  w.turnOverviewPage(1);
  await env.settle();
  add('another page of cards: put back, the tool stays on', { tool: state(p, cards) });
  drag(p, [[120, 90]]);
  release(p);
  w.setOverviewPrefs({ layout: { mode: 'grid-down' } });
  await env.settle();
  add('another layout: put back', { tool: state(p, cards) });
  drag(p, [[120, 90]]);
  release(p);
  w.setOverviewPrefs({ sort: { by: 'name' } });
  await env.settle();
  add('a new sort is no change of the cards as a whole: the offsets stay', { tool: state(p, cards) });
});

SCENARIOS['unmount'] = golden => run(golden, { sessions: 4, localStorage: saved({ layout: { mode: 'grid-down' } }) }, async (p, add) => {
  const { w, env } = p;
  w.openSessionOverview();
  await env.settle();
  const first = prepare(p);
  p.snap();
  handOn(p);
  drag(p, [[120, 90]]);
  add('a drag under way', { tool: state(p, first.cards) });
  w.closeSessionOverview('page');
  add('the page closed with the tool on: the shield and the button are gone', { buttons: p.doc.querySelectorAll('.ov-pan-btn').length, shields: p.doc.querySelectorAll('.ov-pan-shield').length });
  w.openSessionOverview();
  await env.settle();
  const second = prepare(p);
  add('opened again: the tool is off, the sessions are where they start', { tool: state(p, second.cards) });
  w.closeSessionOverview('page');
  w.closeSessionOverview('page');
  add('closed twice', { buttons: p.doc.querySelectorAll('.ov-pan-btn').length });
});

SCENARIOS['pure'] = golden => run(golden, { sessions: 1 }, async (p, add) => {
  const { w } = p;
  /** A scroller that clamps. @param {number} max */
  const scroller = max => {
    let value = 0;
    return { get scrollLeft() { return value; }, set scrollLeft(v) { value = Math.min(max, Math.max(0, v)); } };
  };
  const a = scroller(100);
  const b = scroller(50);
  /** @type {[string, ...number[]][]} */
  const rows = [];
  rows.push(['no move', w.overviewPanAxis(0, 0, [a], 'scrollLeft'), a.scrollLeft]);
  rows.push(['move left by 30', w.overviewPanAxis(-30, 0, [a], 'scrollLeft'), a.scrollLeft]);
  rows.push(['move right by 20', w.overviewPanAxis(20, 0, [a], 'scrollLeft'), a.scrollLeft]);
  rows.push(['two scrollers, 150 to the left', w.overviewPanAxis(-150, 0, [a, b], 'scrollLeft'), a.scrollLeft, b.scrollLeft]);
  rows.push(['past the edge: the rest', w.overviewPanAxis(-100, 0, [a, b], 'scrollLeft'), a.scrollLeft, b.scrollLeft]);
  rows.push(['an offset comes back first', w.overviewPanAxis(40, -30, [a], 'scrollLeft'), a.scrollLeft]);
  rows.push(['no scrollers', w.overviewPanAxis(25, 10, [], 'scrollLeft')]);
  rows.push(['a fraction left by a rounded scroll is no move', w.overviewPanAxis(-0.4, 0, [scroller(100)], 'scrollLeft')]);
  const clamps = [[0, 1000], [500, 1000], [950, 1000], [-950, 1000], [-30, 1000], [200, 50], [-200, 80], [10, 0]].map(([offset = 0, size = 0]) => [offset, size, w.clampOverviewPan(offset, size)]);
  add('overviewPanAxis and clampOverviewPan', { rows, clamps });
});

module.exports = { SCENARIOS, GOLDENS, legacyPan };
