// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the hand tool's scenarios (pan-scenarios.js) do to the page and read from it.
const { must } = require('./common');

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
    scrollLeft: {
      configurable: true,
      get: () => left,
      set: (/** @type {number} */ value) => {
        left = Math.min(maxX, Math.max(0, value));
      },
    },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (/** @type {number} */ value) => {
        top = Math.min(maxY, Math.max(0, value));
      },
    },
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
  w.HTMLElement.prototype.setPointerCapture = function (/** @type {number} */ id) {
    log.push(`setPointerCapture ${id} on ${this.className}`);
  };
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
    carousels: carousels.map((el) => [el.scrollLeft, el.scrollTop]),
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

module.exports = { scrollable, prepare, state, pointer, shieldOf, handOn, drag, release };
