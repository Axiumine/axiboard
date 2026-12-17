// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/main-page.ts: whether the main window's page has loaded, who holds its background throttling off, and
// the script that sends window.open to the system browser. src/main/app/page-load.ts: a load that failed is logged.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');

const { backgroundThrottle, trackPageLoad, WINDOW_OPEN_SCRIPT } = require(srcPaths.file('src/main/app/main-page.ts'));

test('a page tells when it has loaded, and when it has not: its main frame loading again, or its process gone', () => {
  const page = new EventEmitter();
  const told = [];
  trackPageLoad(page, { pageLoaded: () => told.push('loaded'), pageLeft: () => told.push('left') });
  assert.deepEqual(told, []);
  page.emit('did-finish-load');
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  page.emit('did-finish-load');
  page.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.deepEqual(told, ['loaded', 'left', 'loaded', 'left']);
});

test('what loads in a frame of the page, or in the same document, does not take the page away', () => {
  const page = new EventEmitter();
  const told = [];
  trackPageLoad(page, { pageLoaded: () => told.push('loaded'), pageLeft: () => told.push('left') });
  page.emit('did-finish-load');
  // An iframe or a <webview> (a preview) loads: the page tells 'did-start-loading', but 'did-finish-load' comes for its main frame alone.
  page.emit('did-start-loading');
  page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.deepEqual(told, ['loaded']);
});

function windowWith(calls) {
  const win = { destroyed: false, isDestroyed: () => win.destroyed, webContents: { setBackgroundThrottling: (allowed) => calls.push(allowed) } };
  return win;
}

test('the page is throttled while nothing holds it, and kept running while anything does', () => {
  const calls = [];
  const win = windowWith(calls);
  const throttle = backgroundThrottle(() => win);
  throttle.hold('sessions', true);
  throttle.hold('sidebar', true);
  assert.deepEqual(calls, [false], 'told when the first reason comes');
  assert.equal(throttle.holding('sessions'), true);
  throttle.hold('sessions', false);
  assert.deepEqual(calls, [false], 'the sidebar still holds it');
  throttle.hold('sidebar', false);
  assert.deepEqual(calls, [false, true], 'told when the last one goes');
  assert.equal(throttle.holding('sidebar'), false);
});

test('a reason that stands, or does not, is not told again', () => {
  const calls = [];
  const throttle = backgroundThrottle(() => windowWith(calls));
  throttle.hold('sessions', true);
  throttle.hold('sessions', true);
  throttle.hold('sidebar', false);
  assert.deepEqual(calls, [false]);
});

test('a window that is made starts throttled: apply gives it what holds it', () => {
  const calls = [];
  let win = windowWith(calls);
  const throttle = backgroundThrottle(() => win);
  throttle.apply();
  throttle.hold('sessions', true);
  win = windowWith(calls);
  throttle.apply();
  assert.deepEqual(calls, [true, false, false]);
});

test('with no window, or one that is gone, nothing is told', () => {
  const calls = [];
  const gone = windowWith(calls);
  gone.destroyed = true;
  let win = null;
  const throttle = backgroundThrottle(() => win);
  throttle.hold('sessions', true);
  win = gone;
  throttle.hold('sessions', false);
  throttle.apply();
  assert.deepEqual(calls, []);
});

test('window.open in the page opens a web address in the system browser and gives a stand-in for the rest', () => {
  const opened = [];
  const page = { api: { openExternal: (url) => opened.push(url) } };
  vm.runInNewContext(WINDOW_OPEN_SCRIPT, { window: page });
  assert.equal(page.open('https://example.com/a'), null);
  assert.deepEqual(opened, ['https://example.com/a']);
  const stand = page.open('');
  stand.location.href = 'https://example.com/b';
  stand.location.href = 'file:///etc/passwd';
  assert.deepEqual(opened, ['https://example.com/a', 'https://example.com/b']);
});
