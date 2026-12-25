// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows a drawing is on (src/main/screen/drawings.ts), and the keys that
// take it away (stop-keys.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Drawings } = require(srcPaths.file('src/main/screen/drawings'));
const { DRAWN_SECONDS } = require(srcPaths.file('src/main/screen/marking'));
const { StopKeys } = require(srcPaths.file('src/main/screen/stop-keys'));
const { readDrawing } = require(srcPaths.file('src/common/screen-drawing'));

const DISPLAYS = [{ id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 } }, { id: 2, bounds: { x: -800, y: 0, width: 800, height: 600 } }];
const NEAR = { x: 100, y: 50, width: 800, height: 600 };
const pointer = (x, y) => ({ kind: 'pointer', at: { x, y }, text: null });

/** Windows that write down what is done to them. */
function world({ platform = 'linux', loads = () => Promise.resolve() } = {}) {
  const windows = [];
  class FakeWindow {
    constructor(options) { Object.assign(this, { options, calls: [], isGone: false }); windows.push(this); }

    isDestroyed() { return this.isGone; }

    destroy() { this.isGone = true; }

    getMediaSourceId() { return `window:${40 + windows.indexOf(this)}:0`; }

    loadFile(file, { hash }) { this.file = file; this.hash = hash; return loads(); }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setIgnoreMouseEvents', 'setContentProtection', 'showInactive', 'hide', 'setBounds']) {
    FakeWindow.prototype[name] = function note(...args) { this.calls.push([name, ...args]); };
  }
  const held = [];
  const keys = { name: 'Ctrl+Shift+Backspace', holdFor: ms => held.push(ms) };
  const drawings = new Drawings({ platform, BrowserWindow: FakeWindow, screen: { getAllDisplays: () => DISPLAYS }, page: '/out/annotations.html', keys });
  return { drawings, windows, held, open: () => windows.filter(window => !window.isGone) };
}
const callsOf = (window, name) => window.calls.filter(([called]) => called === name);
const settled = () => new Promise((resolve) => { setImmediate(resolve); });

test('a long name is cut, and a session with no name yet is not given one', () => {
  const { drawings, windows } = world();
  drawings.show({ by: 'x'.repeat(41), near: NEAR, marks: [pointer(120, 60)] });
  assert.equal(readDrawing(windows[0].hash).by, `"${'x'.repeat(40)}…"`);
  drawings.show({ by: null, near: NEAR, marks: [pointer(120, 60)] });
  assert.equal(readDrawing(windows[1].hash).by, 'a session');
  drawings.clear();
});

test('a drawing covers the display it is about, lets clicks through and never takes the keyboard', async () => {
  const { drawings, windows, held } = world();
  drawings.show({ by: 'Fix the parser', near: NEAR, marks: [pointer(120, 60)] });
  await settled();
  const [window] = windows;
  assert.equal(windows.length, 1);
  const { x, y, width, height, focusable, transparent, frame, show, skipTaskbar, webPreferences } = window.options;
  assert.deepEqual({ x, y, width, height, focusable, transparent, frame, show, skipTaskbar }, { ...DISPLAYS[0].bounds, focusable: false, transparent: true, frame: false, show: false, skipTaskbar: true });
  assert.deepEqual(webPreferences, { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false });
  assert.deepEqual(callsOf(window, 'setIgnoreMouseEvents'), [['setIgnoreMouseEvents', true]]);
  assert.equal(callsOf(window, 'showInactive').length, 1);
  assert.equal(window.file, '/out/annotations.html');
  assert.deepEqual(readDrawing(window.hash), { by: '"Fix the parser"', keys: 'Ctrl+Shift+Backspace', about: NEAR, marks: [pointer(120, 60)] });
  assert.deepEqual(held, [DRAWN_SECONDS * 1000]);
  drawings.clear();
});

test('on each display a place is from its own corner, whichever kind of mark it is', () => {
  const { drawings, windows } = world();
  const at = { x: -700, y: 100 };
  const marks = [
    { kind: 'circle', at, radius: { width: 5, height: 6 }, text: null }, { kind: 'box', area: { ...at, width: 9, height: 8 }, text: 'Here' }, { kind: 'arrow', from: at, to: { x: 0, y: 0 }, text: null },
    { kind: 'step', at, number: 2, text: null }, { kind: 'label', at, text: 'A' }, pointer(-700, 100),
  ];
  drawings.show({ by: 's', near: { x: -100, y: 0, width: 200, height: 10 }, marks });
  assert.equal(windows.length, 2);
  const there = { x: 100, y: 100 };
  assert.deepEqual(readDrawing(windows[1].hash).marks, [
    { ...marks[0], at: there }, { ...marks[1], area: { ...there, width: 9, height: 8 } }, { ...marks[2], from: there, to: { x: 800, y: 0 } },
    { ...marks[3], at: there }, { ...marks[4], at: there }, { ...marks[5], at: there },
  ]);
  drawings.clear();
});

test('what it covers is told in points of the screen, on each display it is on', () => {
  const { drawings } = world();
  const near = { x: -100, y: 0, width: 200, height: 100 };
  const extents = drawings.extentsOf({ by: 's', near, marks: [pointer(-50, 40)] });
  // Its mark and whose it is, on each of the two: the mark is in one place, whichever display tells of it.
  assert.equal(extents.length, 4);
  assert.deepEqual(extents[2], extents[0]);
  assert.ok(extents[0].x < -61 && extents[0].x + extents[0].width > -39);
  assert.deepEqual(drawings.extentsOf({ by: 's', near: { x: 5000, y: 0, width: 10, height: 10 }, marks: [] }), []);
});

test('its windows are known by the number the system gives them, while they are there', () => {
  const { drawings } = world();
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  assert.deepEqual([drawings.owns('40'), drawings.owns('41')], [true, false]);
  drawings.clear();
  assert.equal(drawings.owns('40'), false);
});

test('a new drawing takes the place of the one before, and it goes by itself after its time', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { drawings, windows, open } = world();
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  drawings.show(drawing);
  t.mock.timers.tick(DRAWN_SECONDS * 1000 - 1);
  drawings.show(drawing);
  assert.deepEqual(windows.map(({ isGone }) => isGone), [true, false]);
  t.mock.timers.tick(DRAWN_SECONDS * 1000 - 1);
  assert.equal(open().length, 1);
  t.mock.timers.tick(1);
  assert.equal(open().length, 0);
});

test('one taken away while its page loads is not shown', async () => {
  let loaded;
  const { drawings, windows } = world({ loads: () => new Promise((resolve) => { loaded = resolve; }) });
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  drawings.clear();
  loaded();
  await settled();
  assert.deepEqual(callsOf(windows[0], 'showInactive'), []);
});

test('it is taken away for a picture of the screen, and put back in its place', async () => {
  const { drawings, windows } = world();
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  await settled();
  windows[0].calls.length = 0;
  assert.equal(await drawings.aside(() => { assert.deepEqual(windows[0].calls, [['hide']]); return Promise.resolve('picture'); }), 'picture');
  assert.deepEqual(windows[0].calls, [['hide'], ['showInactive'], ['setBounds', DISPLAYS[0].bounds]]);
  // Also when the picture failed; and not one that went meanwhile.
  await assert.rejects(drawings.aside(() => Promise.reject(new Error('no'))), /no/);
  assert.equal(callsOf(windows[0], 'showInactive').length, 2);
  await drawings.aside(() => { drawings.clear(); return Promise.resolve(); });
  assert.equal(callsOf(windows[0], 'showInactive').length, 2);
});

test('on a Mac and on Windows it is never in a picture of the screen, and over a full screen too', () => {
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  for (const [platform, type, isProtected] of [['darwin', 'panel', true], ['win32', undefined, true], ['linux', undefined, false]]) {
    const { drawings, windows } = world({ platform });
    drawings.show(drawing);
    assert.equal(windows[0].options.type, type);
    assert.equal(callsOf(windows[0], 'setContentProtection').length, isProtected ? 1 : 0, platform);
    assert.deepEqual(callsOf(windows[0], 'setVisibleOnAllWorkspaces'), [['setVisibleOnAllWorkspaces', true, { visibleOnFullScreen: true, skipTransformProcessType: true }]]);
    drawings.clear();
  }
});

// --- The keys ---

function keyboard({ isTaken = false } = {}) {
  const held = new Map();
  const register = (keys, pressed) => {
    if (!isTaken) held.set(keys, pressed);
    return !isTaken;
  };
  return { held, shortcuts: { register, unregister: (keys) => { held.delete(keys); } } };
}

test('the keys are held only while there is something to stop', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { held, shortcuts } = keyboard();
  let stopped = 0;
  const keys = new StopKeys({ platform: 'linux', shortcuts, pressed: () => { stopped += 1; } });
  assert.equal(keys.name, 'Ctrl+Shift+Backspace');
  assert.equal(held.size, 0);
  keys.holdFor(1000);
  // A shorter time does not cut a longer one.
  keys.holdFor(10);
  assert.equal(keys.name, 'Ctrl+Shift+Backspace');
  t.mock.timers.tick(999);
  held.get('Control+Shift+Backspace')();
  assert.equal(stopped, 1);
  t.mock.timers.tick(1);
  assert.equal(held.size, 0);
  keys.holdFor(1000);
  keys.release();
  assert.equal(held.size, 0);
  keys.release();
});

test('keys that another program has are not promised to the user', () => {
  const { shortcuts } = keyboard({ isTaken: true });
  const keys = new StopKeys({ platform: 'linux', shortcuts, pressed: () => {} });
  assert.equal(keys.name, null);
  keys.holdFor(1000);
  assert.equal(keys.name, null);
  keys.release();
});

test('on a Mac the keys have their own signs', () => {
  assert.equal(new StopKeys({ platform: 'darwin', shortcuts: keyboard().shortcuts, pressed: () => {} }).name, '⌃⇧⌫');
});
