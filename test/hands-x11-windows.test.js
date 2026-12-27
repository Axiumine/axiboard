// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of hands-x11.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const v8 = require('node:v8');
const vm = require('node:vm');
const srcPaths = require('../testing/paths');
const { fakeX11Hands } = require('../testing/fake-x11-hands');

const { X11Hands } = require(srcPaths.file('src/main/hands/x11-hands'));

v8.setFlagsFromString('--expose-gc');
/** @type {() => void} */
const collectGarbage = vm.runInNewContext('gc');

const TYPES = { keyDown: 13, buttonUp: 16, motion: 17, touch: 22 };
const program = (app, pid, area, more = {}) => ({ properties: { ...(app ? { WM_CLASS: `${app.toLowerCase()}\0${app}\0` } : {}), ...(pid ? { _NET_WM_PID: [pid] } : {}) }, area, ...more });
const BIG = { x: 0, y: 0, width: 800, height: 600 };

test('it tells that somebody copied something, once for each time, and whoever was at the mouse meanwhile is not forgotten', () => {
  const { koffi, world, copy, happens, atomsOf } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.deepEqual(world.selection, [1, ...atomsOf('CLIPBOARD'), 1]);
  const before = hands.copies();
  assert.equal(hands.copies(), before);
  copy();
  happens(TYPES.motion);
  copy();
  assert.equal(hands.copies(), before + 2);
  assert.equal(hands.touches(), 1);
  assert.equal(new X11Hands(fakeX11Hands({ hasFixes: false }).koffi).copies(), null);
  const { koffi: old } = fakeX11Hands();
  const { load } = old;
  old.load = (name) => {
    if (name === 'libXfixes.so.3') throw new Error('No such file');
    return load(name);
  };
  assert.equal(new X11Hands(old).copies(), null);
});

test('the library that tells of the clipboard stays as long as the hands do: X11 calls it at each copy, and koffi unloads what nobody refers to', async () => {
  const { koffi, copy } = fakeX11Hands();
  const { load } = koffi;
  /** @type {WeakRef<object> | null} */
  let fixes = null;
  koffi.load = (name) => {
    const library = { ...load(name) };
    if (name === 'libXfixes.so.3') fixes = new WeakRef(library);
    return library;
  };
  const hands = new X11Hands(koffi);
  // What a WeakRef was asked for stays until the turn ends.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  collectGarbage();
  assert.ok(fixes?.deref());
  const before = hands.copies();
  copy();
  assert.equal(hands.copies(), before + 1);
});

test('one of its own that a window manager holds back is late, and not of somebody else when it comes', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { koffi, world, letGo } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  world.isHolding = true;
  hands.press('left', false);
  assert.equal(hands.touches(), 0);
  assert.equal(hands.isLate(), true);
  now = 5000;
  letGo();
  assert.equal(hands.touches(), 0);
  assert.equal(hands.isLate(), false);
  world.isHolding = true;
  hands.press('left', false);
  now = 14_000;
  assert.equal(hands.isLate(), false, 'one that never comes is not waited for');
  letGo();
  assert.equal(hands.touches(), 1);
});

test('what is held down is told, and Num Lock is not', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  for (const [mask, held] of [
    [0, 'nothing'],
    [0x10, 'nothing'],
    [0x4, 'something'],
    [0x100, 'something'],
    [0x2, 'caps'],
    [0x3, 'something'],
    [1 << 13, 'nothing'],
  ]) {
    world.mask = mask;
    assert.equal(hands.held(), held);
  }
});

test('the window under a point is the one a click goes to, however deep, and the desktop is none', () => {
  const windows = { 7: program('Numbers', 40, BIG), 20: { properties: {}, area: BIG }, 21: program('Mail', 41, { x: 100, y: 100, width: 50, height: 50 }, { inside: 20 }) };
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7, 21] }, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual(hands.under({ x: 120.4, y: 120 }), { id: '21', app: 'Mail', title: '', pid: 41 });
  assert.equal(hands.under({ x: 900, y: 900 }), null);
  windows[21].goes = true;
  assert.equal(hands.under({ x: 120, y: 120 }).id, '21', 'one that closes meanwhile is still what was there');
  delete windows[20];
  delete windows[21];
  assert.equal(hands.under({ x: 120, y: 120 }).app, 'Numbers');
});

test('what is dragged goes along under the mouse as a window of its own: the one under it is told, which it would fall on', () => {
  const windows = {
    7: program('Numbers', 40, BIG),
    8: program('Mail', 41, { x: 100, y: 0, width: 300, height: 300 }),
    9: program('Notes', 42, BIG, { isHidden: true }),
    10: program('Other', 43, { x: 700, y: 0, width: 9, height: 9 }),
    30: program('Numbers', 40, { x: 190, y: 90, width: 20, height: 20 }),
    31: program('Numbers', 40, { x: 190, y: 90, width: 20, height: 20 }),
  };
  const { koffi, atomsOf } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7, 8, 9, 10] }, windows });
  for (const id of [30, 31]) windows[id].properties._NET_WM_WINDOW_TYPE = atomsOf('_NET_WM_WINDOW_TYPE_DND');
  const hands = new X11Hands(koffi);
  assert.equal(hands.under({ x: 200, y: 100 }).id, '8');
  windows[8].area = undefined;
  assert.equal(hands.under({ x: 200, y: 100 }).id, '7');
  delete windows[7];
  assert.equal(hands.under({ x: 200, y: 100 }), null);
});

test('a menu is of its program: by its own name, or by its process', () => {
  const windows = { 7: program('Numbers', 40, BIG), 30: program('Numbers', 40, { x: 0, y: 0, width: 10, height: 10 }), 31: program('', 40, { x: 20, y: 0, width: 10, height: 10 }), 32: program('', 99, { x: 40, y: 0, width: 10, height: 10 }), 33: program('', null, { x: 60, y: 0, width: 10, height: 10 }) };
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7] }, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual(
    [5, 25, 45, 65].map((x) => hands.under({ x, y: 5 })),
    [
      { id: '30', app: 'Numbers', title: '', pid: 40, isMenu: true },
      { id: '31', app: 'Numbers', title: '', pid: 40, isMenu: true },
      { id: '32', app: '', title: '', pid: 99, isMenu: true },
      { id: '33', app: '', title: '', pid: null, isMenu: true },
    ],
  );
});

test('a menu says which window it is of, through the menus between them', () => {
  const windows = {
    7: program('Numbers', 40, BIG),
    8: program('Numbers', 40, { x: 700, y: 500, width: 9, height: 9 }),
    30: program('Numbers', 40, { x: 0, y: 0, width: 10, height: 10 }),
    31: program('Numbers', 40, { x: 20, y: 0, width: 10, height: 10 }),
    32: program('Numbers', 40, { x: 40, y: 0, width: 10, height: 10 }),
  };
  windows[30].properties.WM_TRANSIENT_FOR = [8];
  windows[31].properties.WM_TRANSIENT_FOR = [30];
  windows[32].properties.WM_TRANSIENT_FOR = [32];
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7, 8] }, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual(
    [5, 25, 45].map((x) => hands.under({ x, y: 5 }).of),
    ['8', '8', undefined],
  );
});

test('what the entry of a program says it is for comes with its window', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] }, windows });
  const hands = new X11Hands(koffi, { categoriesOf: (app) => (app === 'Numbers' ? ['Office'] : []) });
  assert.deepEqual([hands.under({ x: 5, y: 5 }).categories, hands.front().categories, hands.under({ x: 900, y: 900 })], [['Office'], ['Office'], null]);
});

test('whether an input method would take the letters is asked where it was said how, and otherwise none does', async () => {
  assert.equal(await new X11Hands(fakeX11Hands({}).koffi, { isComposing: async () => true }).isComposing(), true);
  assert.equal(await new X11Hands(fakeX11Hands({}).koffi).isComposing(), false);
});

test('the keys go to the window that has them, unless something that is no window of the desktop lies over it', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const server = { root: { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] }, windows };
  const hands = new X11Hands(fakeX11Hands(server).koffi);
  const numbers = { id: '7', app: 'Numbers', title: '', pid: 40 };
  assert.deepEqual(hands.front(), numbers);
  windows[30] = program('Locker', 60, { x: 0, y: 0, width: 1600, height: 1000 });
  assert.deepEqual(hands.front(), { id: '30', app: 'Locker', title: '', pid: 60, isMenu: true });
  delete windows[30];
  windows[7].area = { x: 2000, y: 0, width: 10, height: 10 };
  windows[8] = program('Mail', 41, BIG);
  assert.deepEqual(hands.front(), numbers);
  windows[7].area = undefined;
  assert.deepEqual(hands.front(), numbers, 'one whose place is not told is still the one that has them');
});

test('who has the keys is asked of X11 itself: what a window manager says is in front may have none', () => {
  const windows = {
    7: program('Numbers', 40, BIG),
    8: program('Mail', 41, BIG),
    20: { properties: {}, area: BIG },
    21: program('Numbers', 40, BIG, { inside: 20 }),
    22: program('', null, BIG, { inside: 21 }),
    30: program('Dmenu', 60, { x: 0, y: 0, width: 1600, height: 20 }),
  };
  const root = { _NET_CLIENT_LIST_STACKING: [7, 8, 21], _NET_ACTIVE_WINDOW: [7] };
  const front = (focus) => new X11Hands(fakeX11Hands({ root, windows, focus }).koffi).front();
  assert.equal(front(30).app, 'Dmenu');
  assert.equal(front(8), null, 'the window manager says it is another');
  root._NET_ACTIVE_WINDOW = [21];
  windows[8].area = undefined;
  windows[30].area = undefined;
  assert.equal(front(22).id, '21', 'a part of a window is that window');
  for (const nobody of [0, 1, 99]) assert.equal(front(nobody)?.app ?? '', '', String(nobody));
  delete root._NET_ACTIVE_WINDOW;
  assert.equal(front(22).id, '21');
  delete root._NET_CLIENT_LIST_STACKING;
  assert.equal(front(22).isMenu, true, 'nothing is known of the windows there');
});

test('when something has every key for itself nobody is in front', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const { koffi, world, take } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] }, windows });
  const hands = new X11Hands(koffi);
  take(true);
  assert.equal(hands.front(), null);
  take(false);
  assert.equal(hands.front().app, 'Numbers');
  assert.equal(world.grabs, 0, 'and it takes them for no longer than it asks');
});

test('whether something has every key is tried once, as a program loses its keys for that moment, and again only when they went somewhere', () => {
  const windows = { 7: program('Numbers', 40, BIG), 8: program('Mail', 41, BIG) };
  const root = { _NET_CLIENT_LIST_STACKING: [7, 8], _NET_ACTIVE_WINDOW: [7] };
  const { koffi, world, take } = fakeX11Hands({ root, windows });
  const hands = new X11Hands(koffi);
  for (let time = 0; time < 5; time += 1) assert.equal(hands.front().app, 'Numbers');
  assert.deepEqual([world.tries, world.watched], [1, [7]]);
  take(true);
  assert.equal(hands.front(), null);
  assert.equal(hands.front(), null);
  take(false);
  assert.equal(hands.front().app, 'Numbers');
  assert.equal(world.tries, 4);
  root._NET_ACTIVE_WINDOW = [8];
  assert.equal(hands.front().app, 'Mail');
  assert.deepEqual([world.tries, world.watched], [5, [8]]);
  // Something else took them right after the try.
  root._NET_ACTIVE_WINDOW = [7];
  world.afterTry = () => {
    take(true);
  };
  assert.equal(hands.front(), null);
});

test('a window that comes after one that is gone may have its number, and is another', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const { koffi, world, close } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] }, windows });
  const hands = new X11Hands(koffi);
  hands.front();
  close();
  assert.equal(hands.front().app, 'Numbers');
  assert.deepEqual([world.tries, world.watched], [2, [7]]);
});

test('without a window that has the keys it is tried each time, as nothing tells when they go', () => {
  const { koffi, world } = fakeX11Hands({ focus: 1 });
  const hands = new X11Hands(koffi);
  assert.deepEqual([hands.front(), hands.front(), world.tries, world.watched], [null, null, 2, []]);
});

test("a menu that is open has every key: it is in front, whichever program it is of, and neither a hint nor what is Axiboard's own is one", () => {
  const small = { x: 0, y: 0, width: 100, height: 100 };
  const windows = { 20: { properties: {}, area: BIG }, 21: program('Numbers', 40, BIG, { inside: 20 }), 30: program('Numbers', 40, small), 31: program('Numbers', 40, small), 32: program('Frame', 1, small), 33: program('Gone', 40, undefined), 35: program('Openbox', 9, { x: -100, y: -100, width: 1, height: 1 }) };
  const { koffi, take, atomsOf } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [21], _NET_ACTIVE_WINDOW: [21] }, windows });
  const hands = new X11Hands(koffi, { ours: [1] });
  windows[31].properties._NET_WM_WINDOW_TYPE = atomsOf('_NET_WM_WINDOW_TYPE_TOOLTIP');
  take(true);
  // Each lies over the one before: a menu that is covered is not the one that is open.
  assert.equal(hands.front(), null);
  windows[31].area = { x: 200, y: 0, width: 100, height: 100 };
  windows[32].area = { x: 400, y: 0, width: 100, height: 100 };
  assert.deepEqual(hands.front(), { id: '30', app: 'Numbers', title: '', pid: 40, isMenu: true });
  windows[34] = program('Dmenu', 60, { x: 0, y: 0, width: 1600, height: 200 });
  assert.equal(hands.front().app, 'Dmenu');
  // What is dragged by a program that took the keys for it.
  windows[34] = program('Numbers', 40, { x: 0, y: 0, width: 10, height: 10 });
  windows[34].properties._NET_WM_WINDOW_TYPE = atomsOf('_NET_WM_WINDOW_TYPE_DND');
  assert.equal(hands.front().id, '34');
  delete windows[34];
  delete windows[30];
  assert.equal(hands.front(), null, 'a window of the window manager is no menu');
});

test('a window is brought to the front by the window manager, asked as a pager asks', () => {
  const { koffi, world } = fakeX11Hands();
  new X11Hands(koffi).raise('4194307');
  const fields = new DataView(world.sent.bytes.buffer);
  assert.deepEqual([world.sent.to, world.sent.mask, fields.getInt32(0, true), fields.getBigUint64(32, true), fields.getInt32(48, true), fields.getBigUint64(56, true)], [1, 0x180000, 33, 4194307n, 32, 2n]);
});

test('a server that tells of no input, or of no keys, has no hands', () => {
  assert.throws(() => new X11Hands(fakeX11Hands({ hasInput: false }).koffi), /no XInput/);
  assert.throws(() => new X11Hands(fakeX11Hands({ hasMapping: false }).koffi), /what the keys are/);
});
