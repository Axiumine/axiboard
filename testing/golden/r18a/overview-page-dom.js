// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The markup, the geometry and the events of the Session Overview's page (overview-page.js).

const PAGE = `<!doctype html><html><head></head><body>
<div id="app-container">
<div id="sidebar">
  <div id="sidebar-tabs">
    <button class="sidebar-tab" data-tab="projects"></button>
    <button class="sidebar-tab active" data-tab="sessions"></button>
  </div>
  <div id="session-filters"></div><div id="search-bar"></div><div id="sidebar-content"></div><div id="overview-panel" hidden></div>
</div>
<div id="main">
  <div id="placeholder"></div>
  <div id="jsonl-viewer" style="display:none;"></div>
  <div id="terminal-area">
    <div id="terminal-header" style="display:none;"><span id="terminal-header-id"></span><div id="terminal-header-controls"><button id="terminal-stop-btn">Stop</button></div></div>
    <div id="terminals"></div>
  </div>
</div>
</div>
<div id="bar-popover"></div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** jsdom has no geometry: the cards are laid out in `geometry.cols` columns. @param {import('./types').OverviewWindow} w @param {{ cols: number, width: number, height: number }} geometry */
function fakeGeometry(w, geometry) {
  // ---- geometry: jsdom has none ----
  const /** @type {{ getBoundingClientRect(this: import('./types').PageElement): Omit<DOMRect, 'toJSON'> }} */ proto = w.HTMLElement.prototype;
  const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
  proto.getBoundingClientRect = function () {
    if (this.classList.contains('ov-card') && this.closest('.ov-cards')) {
      const cards = [...this.closest('.ov-cards').querySelectorAll('.ov-card')];
      const i = cards.indexOf(this);
      const left = (i % geometry.cols) * 300;
      const top = Math.floor(i / geometry.cols) * 200;
      return { left, top, width: 280, height: 180, right: left + 280, bottom: top + 180, x: left, y: top };
    }
    return { ...zero };
  };
  Object.defineProperty(proto, 'clientWidth', {
    configurable: true,
    get: /** @this {HTMLElement} */ function () {
      return this.classList.contains('ov-cards') ? geometry.width : 0;
    },
  });
  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get: /** @this {HTMLElement} */ function () {
      return this.classList.contains('ov-cards') ? geometry.height : 0;
    },
  });
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get: /** @this {HTMLElement} */ function () {
      return this.classList.contains('ov-group-header') ? 28 : 0;
    },
  });
  const realComputedStyle = w.getComputedStyle.bind(w);
  w.getComputedStyle = (el, ...rest) => (el && el.classList && el.classList.contains('ov-cards') ? { paddingLeft: '8px', paddingRight: '8px', paddingTop: '8px', paddingBottom: '8px' } : realComputedStyle(el, ...rest));
  w.CSS = { escape: (s) => String(s) };
}

function mouse(/** @type {Element} */ el, /** @type {string} */ type, /** @type {import('./types').OverviewWindow} */ w, /** @type {MouseEventInit} */ init = {}) {
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}

function key(/** @type {EventTarget} */ target, /** @type {string} */ keyName, /** @type {import('./types').OverviewWindow} */ w, /** @type {KeyboardEventInit} */ mods = {}) {
  const event = new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods });
  target.dispatchEvent(event);
  return event;
}

module.exports = { PAGE, fakeGeometry, mouse, key };
