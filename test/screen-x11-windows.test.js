// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on an X11 screen (src/main/screen/x11-windows.ts), as its window
// manager tells them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeX11 } = require('../testing/fake-x11');

const { x11Windows } = require(srcPaths.file('src/main/screen/x11-windows'));

const AREA = { x: 10, y: 20, width: 300, height: 200 };
const windowOf = (app, properties = {}, area = AREA) => ({ properties: { WM_CLASS: `${app.toLowerCase()}\0${app}\0`, _NET_WM_NAME: `${app} — è`, _NET_WM_PID: [40], ...properties }, area });

test('the windows come from the front to the back, with their program, title, process and place', () => {
  const { koffi, calls } = fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [7, 9] }, windows: { 7: windowOf('Gimp'), 9: windowOf('Firefox', { _NET_WM_PID: [41] }, { x: -5, y: 0, width: 800, height: 600 }) } });
  const read = x11Windows(koffi);
  assert.deepEqual(read(), [
    { id: '9', app: 'Firefox', title: 'Firefox — è', pid: 41, area: { x: -5, y: 0, width: 800, height: 600 } },
    { id: '7', app: 'Gimp', title: 'Gimp — è', pid: 40, area: AREA },
  ]);
  read();
  assert.equal(calls.opened, 1);
  assert.ok(calls.freed > 0);
});

test('a window that is minimised, on another desktop, or a part of the desktop is not on the screen', () => {
  const server = { root: { _NET_CLIENT_LIST_STACKING: [2, 3, 4, 5, 6, 7], _NET_CURRENT_DESKTOP: [1] }, windows: {} };
  const { koffi, atomsOf } = fakeX11(server);
  Object.assign(server.windows, {
    2: windowOf('Minimised', { _NET_WM_STATE: atomsOf('_NET_WM_STATE_MAXIMIZED_VERT', '_NET_WM_STATE_HIDDEN') }),
    3: windowOf('Elsewhere', { _NET_WM_DESKTOP: [0] }),
    4: windowOf('Panel', { _NET_WM_WINDOW_TYPE: atomsOf('_NET_WM_WINDOW_TYPE_DOCK') }),
    5: windowOf('Icons', { _NET_WM_WINDOW_TYPE: atomsOf('_NET_WM_WINDOW_TYPE_DESKTOP') }),
    6: windowOf('Here', { _NET_WM_DESKTOP: [1], _NET_WM_STATE: atomsOf('_NET_WM_STATE_FOCUSED'), _NET_WM_WINDOW_TYPE: atomsOf('_NET_WM_WINDOW_TYPE_NORMAL') }),
    7: windowOf('Everywhere', { _NET_WM_DESKTOP: [0xffffffff] }),
  });
  assert.deepEqual(
    x11Windows(koffi)().map(({ app }) => app),
    ['Everywhere', 'Here'],
  );
});

test('a window that says little of itself is still one, and one that went meanwhile is not', () => {
  const { koffi } = fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [2, 3, 4] }, windows: { 2: { properties: {}, area: AREA }, 3: { properties: { WM_NAME: 'xterm' }, area: AREA } } });
  assert.deepEqual(x11Windows(koffi)(), [
    { id: '3', app: '', title: 'xterm', pid: null, area: AREA },
    { id: '2', app: '', title: '', pid: null, area: AREA },
  ]);
});

test('a window that goes while its place is read is not one, and a property that does not come is not there', () => {
  const { koffi } = fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [2, 3] }, windows: { 2: { ...windowOf('Gimp'), goes: true }, 3: windowOf('Firefox', { _NET_WM_NAME: null, _NET_WM_PID: null }) } });
  assert.deepEqual(x11Windows(koffi)(), [{ id: '3', app: 'Firefox', title: '', pid: null, area: AREA }]);
});

test('the window the user works in is told, where the window manager says which it is', () => {
  const windows = { 7: windowOf('Gimp'), 9: windowOf('Firefox') };
  const told = (root) => x11Windows(fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [7, 9], ...root }, windows }).koffi)().map(({ app, isActive }) => [app, isActive]);
  assert.deepEqual(told({ _NET_ACTIVE_WINDOW: [7] }), [
    ['Firefox', undefined],
    ['Gimp', true],
  ]);
  assert.deepEqual(told({}), [
    ['Firefox', undefined],
    ['Gimp', undefined],
  ]);
});

test('an old title, which is not in UTF-8, is read as it was written', () => {
  const { koffi } = fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [2] }, windows: { 2: { properties: { WM_NAME: Buffer.from('perché', 'latin1') }, area: AREA } } });
  assert.equal(x11Windows(koffi)()[0].title, 'perché');
});

test('a screen with nothing on it has no windows', () => {
  assert.deepEqual(x11Windows(fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [] }, windows: {} }).koffi)(), []);
});

test('a window manager that does not tell is an error, not an empty screen: a password manager may be on it', () => {
  assert.throws(() => x11Windows(fakeX11({ root: {}, windows: {} }).koffi)(), /does not tell/);
});

test('without a display there is nothing to read', () => {
  assert.throws(() => x11Windows(fakeX11({ root: {}, windows: {}, hasDisplay: false }).koffi), /no X11 display/);
});

test('it can be asked for again, as after a first time that failed', () => {
  const server = { root: { _NET_CLIENT_LIST_STACKING: [] }, windows: {}, hasDisplay: false };
  const { koffi } = fakeX11(server);
  assert.throws(() => x11Windows(koffi), /display/);
  server.hasDisplay = true;
  assert.deepEqual(x11Windows(koffi)(), []);
});

test('an error of the server is not the end of the process', () => {
  const { koffi, calls } = fakeX11({ root: {}, windows: {} });
  x11Windows(koffi);
  assert.equal(calls.handlers.length, 1);
  assert.equal(calls.handlers[0](), 0);
});
