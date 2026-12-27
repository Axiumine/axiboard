// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The mouse, pointer and key events of the split panes' scenarios (tile-view-scenarios.js).

/**
 * Events, as a user makes them.
 * @param {import('./types').TilePage} page
 * @param {Element} el
 * @param {string} type
 * @param {object} [init]
 */
function mouse(page, el, type, init = {}) {
  const { w } = page;
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}
/**
 * @param {import('./types').TilePage} page
 * @param {Element} el
 * @param {string} type
 * @param {object} [init]
 */
function pointer(page, el, type, init = {}) {
  const { w } = page;
  const event = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el.dispatchEvent(event);
}
/**
 * @param {import('./types').TilePage} page
 * @param {Element} target
 * @param {string} keyName
 * @param {object} [mods]
 */
function key(page, target, keyName, mods = {}) {
  const { w } = page;
  target.dispatchEvent(new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods }));
}

module.exports = { mouse, pointer, key };
