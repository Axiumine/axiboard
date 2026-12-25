// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on X11 (src/main/hands/x11-hands.ts), over a server that is made up:
// what they do, whose they say a window is, and that somebody else is told apart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeX11Hands, OPCODE } = require('../testing/fake-x11-hands');

const { X11Hands } = require(srcPaths.file('src/main/hands/x11-hands'));

const TYPES = { keyDown: 13, buttonUp: 16, motion: 17, touch: 22 };
const program = (app, pid, area, more = {}) => ({ properties: { ...(app ? { WM_CLASS: `${app.toLowerCase()}\0${app}\0` } : {}), ...(pid ? { _NET_WM_PID: [pid] } : {}) }, area, ...more });
const BIG = { x: 0, y: 0, width: 800, height: 600 };
const typing = (hands, text) => {
  const isNew = hands.ready(new Set(text));
  for (const letter of text) hands.letter(letter);
  return isNew;
};

test('the mouse goes to a pixel, its buttons go down and up, and the wheel turns by its own', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.moveTo({ x: 10.4, y: 20.6 });
  hands.press('left', true);
  hands.press('left', false);
  hands.press('right', true);
  hands.turn(true);
  hands.turn(false);
  assert.deepEqual(world.log, ['to 10,21', 'button 1 down', 'button 1 up', 'button 3 down', 'button 5 down', 'button 5 up', 'button 4 down', 'button 4 up']);
});

test('a key is known by its name, a modifier too, and one the keyboard has not is an error', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.key('main', true);
  hands.key('s', true);
  hands.key('enter', false);
  assert.deepEqual(world.log, ['Control_L down', 's down', 'Return up']);
  assert.throws(() => { hands.key('pagedown', true); }, /no key for Next/);
});

test('a letter goes with the key that writes it, with Shift where it takes that, and only the others are lent one', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.deepEqual([hands.lettersAtOnce, hands.lends], [4, [8, 12, 13, 16]]);
  assert.equal(typing(hands, 'aAb B1'), false);
  assert.equal(typing(hands, 'a€é'), true);
  assert.equal(world.typed, 'aAb B1a€é');
  assert.deepEqual(world.log.filter(what => what.startsWith('key')), ['key 8 €']);
  assert.equal(typing(hands, '€'), false, 'what was lent stays so');
});

test('in another layout the same keys write other letters', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  world.mask = 1 << 13;
  typing(hands, 'aè<>È');
  assert.equal(world.typed, 'aè<>È');
  assert.deepEqual(world.log.filter(what => what.startsWith('key')), []);
  // Of a third one X11 tells nothing here, so each letter is lent a key.
  world.mask = 2 << 13;
  assert.equal(typing(hands, 'a'), true);
});

test('with more letters than free keys the one lent longest ago gives its own, and with none there is an error', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'αβγδ');
  typing(hands, 'βε');
  typing(hands, 'ζ');
  assert.equal(world.typed, 'αβγδβεζ');
  assert.deepEqual(world.log.filter(what => what.startsWith('key')).slice(4), ['key 8 ε', 'key 12 ζ']);
  assert.throws(() => { hands.ready(new Set('ηθικλ')); }, /no key to lend/);
  assert.throws(() => { hands.letter('ω'); }, /no key to lend/);
});

test('when the user changes keyboard what was lent is lent again, and a key that is no longer free is left alone', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'αβ');
  choose({ 8: '', 12: 'zZzZ', 13: 'yYyY' });
  assert.equal(typing(hands, 'αβ'), true);
  assert.equal(world.typed, 'αβαβ');
  assert.deepEqual(hands.lends.toSorted((a, b) => a - b), [8, 16]);
  assert.deepEqual(world.log.filter(what => what.startsWith('key')).slice(2).map(what => what.split(' ')[1]).toSorted(), ['16', '8']);
});

test('at the end all is let go of, and each key that was lent is free again; so are those of hands that are gone', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi, { lent: [9] });
  assert.deepEqual(world.log.splice(0), ['key 9 free']);
  assert.ok(hands.lends.includes(9));
  typing(hands, 'α');
  world.log.length = 0;
  hands.letGoOfAll();
  assert.deepEqual(world.log, ['button 1 up', 'button 3 up', 'Shift_L up', 'Control_L up', 'Alt_L up', 'key 8 free']);
});

test('what it does itself is not somebody else at the mouse, and all the rest is', () => {
  const { koffi, world, happens } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.moveTo({ x: 1, y: 1 });
  hands.press('left', true);
  typing(hands, 'aA');
  assert.equal(hands.touches(), 0);
  hands.moveTo({ x: 2, y: 2 });
  happens(TYPES.motion);
  assert.equal(hands.touches(), 1);
  for (const type of Object.values(TYPES)) happens(type);
  assert.equal(hands.touches(), 4);
  // Of another part of the server, or an event that tells of nobody.
  world.queue.push({ kind: 34, opcode: OPCODE, type: 17 }, { kind: 35, opcode: 1, type: 17 }, { kind: 35, opcode: OPCODE, type: 11 });
  assert.equal(hands.touches(), 0);
  const { mask } = world.masks;
  assert.deepEqual([13, 14, 15, 16, 17, 22, 18].map(type => mask[type >> 3] >> (type & 7) & 1), [1, 1, 1, 1, 1, 1, 0]);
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
  for (const [mask, held] of [[0, 'nothing'], [0x10, 'nothing'], [0x4, 'something'], [0x100, 'something'], [0x2, 'caps'], [0x3, 'something'], [1 << 13, 'nothing']]) {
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
  delete windows[20];
  delete windows[21];
  assert.equal(hands.under({ x: 120, y: 120 }).app, 'Numbers');
});

test('a menu is of its program: by its own name, or by its process', () => {
  const windows = { 7: program('Numbers', 40, BIG), 30: program('Numbers', 40, { x: 0, y: 0, width: 10, height: 10 }), 31: program('', 40, { x: 20, y: 0, width: 10, height: 10 }), 32: program('', 99, { x: 40, y: 0, width: 10, height: 10 }), 33: program('', null, { x: 60, y: 0, width: 10, height: 10 }) };
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7] }, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual([5, 25, 45, 65].map(x => hands.under({ x, y: 5 })), [
    { id: '30', app: 'Numbers', title: '', pid: 40, isMenu: true }, { id: '31', app: 'Numbers', title: '', pid: 40, isMenu: true },
    { id: '32', app: '', title: '', pid: 99, isMenu: true }, { id: '33', app: '', title: '', pid: null, isMenu: true },
  ]);
});

test('a menu says which window it is of, through the menus between them', () => {
  const windows = {
    7: program('Numbers', 40, BIG), 8: program('Numbers', 40, { x: 700, y: 500, width: 9, height: 9 }), 30: program('Numbers', 40, { x: 0, y: 0, width: 10, height: 10 }), 31: program('Numbers', 40, { x: 20, y: 0, width: 10, height: 10 }),
    32: program('Numbers', 40, { x: 40, y: 0, width: 10, height: 10 }),
  };
  windows[30].properties.WM_TRANSIENT_FOR = [8];
  windows[31].properties.WM_TRANSIENT_FOR = [30];
  windows[32].properties.WM_TRANSIENT_FOR = [32];
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7, 8] }, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual([5, 25, 45].map(x => hands.under({ x, y: 5 }).of), ['8', '8', undefined]);
});

test('what the entry of a program says it is for comes with its window', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const { koffi } = fakeX11Hands({ root: { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] }, windows });
  const hands = new X11Hands(koffi, { categoriesOf: app => (app === 'Numbers' ? ['Office'] : []) });
  assert.deepEqual([hands.under({ x: 5, y: 5 }).categories, hands.front().categories, hands.under({ x: 900, y: 900 })], [['Office'], ['Office'], null]);
});

test('the keys go to the window in front, unless something that is no window of the desktop lies over it', () => {
  const windows = { 7: program('Numbers', 40, BIG) };
  const root = { _NET_CLIENT_LIST_STACKING: [7], _NET_ACTIVE_WINDOW: [7] };
  const { koffi } = fakeX11Hands({ root, windows });
  const hands = new X11Hands(koffi);
  assert.deepEqual(hands.front(), { id: '7', app: 'Numbers', title: '', pid: 40 });
  windows[30] = program('Locker', 60, { x: 0, y: 0, width: 1600, height: 1000 });
  assert.deepEqual(hands.front(), { id: '30', app: 'Locker', title: '', pid: 60, isMenu: true });
  delete windows[30];
  windows[7].area = undefined;
  assert.equal(hands.front().id, '7', 'one whose place is not told is still the one in front');
  root._NET_ACTIVE_WINDOW = [0];
  assert.equal(hands.front(), null);
  delete root._NET_ACTIVE_WINDOW;
  delete root._NET_CLIENT_LIST_STACKING;
  assert.equal(hands.front(), null);
  windows[7].area = BIG;
  assert.equal(hands.under({ x: 5, y: 5 }).isMenu, true, 'nothing is known of the windows there');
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
