// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// What the terminal zoom (src/renderer/terminal/terminal-zoom.ts) does when the page cannot do what it asks: no fit
// installed by the terminal manager, a scroll that xterm refuses. Neither stops the zoom of the others.
const MODULE = require.resolve(srcPaths.file('public/terminal-zoom'));

function load({ installFit = true } = {}) {
  const frames = [];
  global.localStorage = { getItem: () => null, setItem: () => {} };
  global.requestAnimationFrame = (callback) => frames.push(callback);
  const observers = [];
  global.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  };
  delete require.cache[MODULE];
  const zoom = require(MODULE);
  if (installFit)
    zoom.setTerminalFit({
      isAtBottom: () => true,
      safeFit: (entry) => {
        entry.fits += 1;
      },
    });
  const flush = () => {
    while (frames.length) frames.splice(0).forEach((callback) => callback());
  };
  return { zoom, flush, observers };
}

function entryWith(scrollLines) {
  const element = { isConnected: true, clientWidth: 800, clientHeight: 600, querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  const terminal = {
    options: { fontSize: 12 },
    buffer: { active: { viewportY: 5, baseY: 5, length: 100 } },
    scrollLines,
    scrollToLine() {},
  };
  return { terminal, element, fits: 0 };
}

function open({ zoom, observers }, entry) {
  zoom.createTerminalZoomAddon(entry, {}).activate();
  observers.at(-1).callback([{ isIntersecting: true }]);
}

test('without a fit from the terminal manager the zoom changes nothing and says nothing', () => {
  const page = load({ installFit: false });
  const entry = entryWith(() => {});
  open(page, entry);
  page.zoom.setTerminalFontSize(14);
  page.flush();
  assert.equal(entry.terminal.options.fontSize, 12);
  assert.equal(entry.fits, 0);
});

test('a scroll xterm refuses after the new size is set leaves the size as it is', () => {
  const page = load();
  const entry = entryWith(() => {
    throw new Error('xterm is gone');
  });
  open(page, entry);
  page.zoom.setTerminalFontSize(14);
  page.flush();
  assert.equal(entry.terminal.options.fontSize, 14);
  assert.equal(entry.fits, 1);
});

test('a wheel listener for a page of its own gives the steps of the zoom wheel and leaves other wheels alone', () => {
  const { zoom } = load();
  const steps = [];
  let heard = 0;
  const listener = zoom.createZoomWheelListener({
    onStep: (step) => steps.push(step),
    onWheel: () => {
      heard += 1;
    },
  });
  const wheel = (fields) => {
    const event = {
      deltaY: -120,
      deltaMode: 0,
      timeStamp: 1000,
      ctrlKey: true,
      metaKey: false,
      prevented: false,
      preventDefault() {
        this.prevented = true;
      },
      stopPropagation() {},
      ...fields,
    };
    listener(event);
    return event;
  };
  assert.equal(wheel({ ctrlKey: false }).prevented, false);
  assert.equal(wheel({ timeStamp: 2000 }).prevented, true);
  assert.deepEqual(steps, [1]);
  assert.equal(heard, 1);
});
