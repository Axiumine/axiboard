// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on X11 (src/main/hands/x11-hands.ts), over a server that is made up:
// what they do, whose they say a window is, and that somebody else is told apart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const v8 = require('node:v8');
const vm = require('node:vm');
const srcPaths = require('../testing/paths');
const { fakeX11Hands, OPCODE } = require('../testing/fake-x11-hands');

const { X11Hands } = require(srcPaths.file('src/main/hands/x11-hands'));

v8.setFlagsFromString('--expose-gc');
/** @type {() => void} */
const collectGarbage = vm.runInNewContext('gc');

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
  hands.key('b', true);
  hands.key('enter', false);
  assert.deepEqual(world.log, ['Control_L down', 'b down', 'Return up']);
  assert.throws(() => { hands.key('pagedown', true); }, /no key for pagedown/);
});

test('the letter of a shortcut is looked for in the layout in use, and none is pressed when that one has it not', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  choose({ 9: 'aAqQ', 15: 'qQaA', 10: 'bBbB' });
  world.mask = 1 << 13;
  hands.key('main', true);
  hands.key('a', true);
  // The user changes layout before it is let go of: it is still the key that went down.
  world.mask = 0;
  hands.key('a', false);
  hands.key('main', false);
  assert.deepEqual(world.log.splice(0), ['Control_L down', 'a down', 'q up', 'Control_L up']);
  // A layout with other Latin letters, but not this one.
  choose({ 9: 'aAyY', 10: 'bBxX', 15: 'qQèÈ' });
  world.mask = 1 << 13;
  assert.throws(() => { hands.key('a', true); }, /no key for a/);
  hands.ready(new Set('a'));
  assert.throws(() => { hands.key('a', true); }, /no key for a/, 'nor with one that is lent to it');
  // Of a third layout X11 tells nothing here.
  world.mask = 2 << 13;
  assert.throws(() => { hands.key('b', true); }, /no key for b/);
  world.log.length = 0;
  hands.key('enter', true);
  assert.deepEqual(world.log, ['Return down']);
});

test('in a layout without Latin letters a shortcut is that of the first that has them, where every program agrees which key that is', () => {
  // By their numbers: 38 is A and 24 Q on a keyboard of the United States, by which some programs go here.
  const { koffi, world, choose } = fakeX11Hands({ keyboard: { 24: 'qQйЙ', 38: 'aAфФ', 54: 'cCсС' } });
  const hands = new X11Hands(koffi);
  world.mask = 1 << 13;
  hands.key('c', true);
  hands.key('a', true);
  hands.key('enter', true);
  assert.deepEqual(world.log.splice(0), ['Return down']);
  assert.equal(world.typed, 'сф');
  choose({ 24: 'aAйЙ', 38: 'qQфФ' });
  assert.throws(() => { hands.key('a', true); }, /no key for a/);
  for (const none of ['z', 'è']) assert.throws(() => { hands.key(none, true); }, { message: `This keyboard has no key for ${none}` });
  choose({ 24: 'йЙйЙ', 38: 'фФфФ', 54: 'сСсС' });
  assert.throws(() => { hands.key('c', true); }, /no key for c/);
});

test('a button and the wheel go with their place, with nothing asked of X11 in between', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.press('left', true, { x: 10.4, y: 20 });
  hands.turn(true, { x: 11, y: 21 });
  assert.deepEqual(world.log, ['to 10,20', 'button 1 down', 'to 11,21', 'button 5 down', 'button 5 up']);
  assert.deepEqual(world.asks, [0, 2]);
});

test('the left button is the one that the programs are told is the left one', () => {
  const { koffi, world } = fakeX11Hands({ buttons: [3, 2, 1, 5, 4] });
  const hands = new X11Hands(koffi);
  hands.press('left', true);
  hands.press('right', true);
  hands.turn(true);
  assert.deepEqual(world.log.splice(0), ['button 3 down', 'button 1 down', 'button 4 down', 'button 4 up']);
  world.buttons = [2];
  assert.throws(() => { hands.press('left', true); }, /no such button/);
});

test('it says that it holds something until that is up, also a button that the mouse has no more', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.equal(hands.isHolding(), false);
  hands.key('main', true);
  assert.equal(hands.isHolding(), true);
  hands.key('main', false);
  assert.equal(hands.isHolding(), false);
  hands.press('right', true);
  world.buttons = [1];
  hands.letGoOfAll();
  assert.equal(hands.isHolding(), true);
  world.buttons = [1, 2, 3];
  hands.letGoOfAll();
  assert.equal(hands.isHolding(), false);
});

test('it tells where the mouse is', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  world.pointer = { x: 1599, y: 20 };
  assert.deepEqual(hands.pointer(), { x: 1599, y: 20 });
});

test('a letter goes with the key that writes it, with Shift where it takes that, and only the others are lent one', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.equal(hands.lettersAtOnce, 4);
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
  assert.deepEqual(world.log.filter(what => what.startsWith('key')).slice(2).map(what => what.split(' ')[1]).toSorted(), ['16', '8']);
});

test('at the end all is let go of, each thing by itself, and each key that was lent is free again', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'α');
  hands.key('enter', true);
  world.log.length = 0;
  hands.letGoOfAll();
  assert.deepEqual(world.log.splice(0), ['button 1 up', 'button 3 up', 'Return up', 'Shift_L up', 'Control_L up', 'Alt_L up', 'key 8 free']);
  world.buttons = [2, 1];
  hands.letGoOfAll();
  assert.deepEqual(world.log, ['button 2 up', 'Shift_L up', 'Control_L up', 'Alt_L up'], 'without a right button the rest is let go of as well');
});

test('it is told of the keys it lends before they are, and of those that hands which are gone had it takes back only what is still so', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const told = [];
  const hands = new X11Hands(koffi, { lends: (lent) => { told.push([world.log.length, ...lent.map(({ code, letter }) => `${code} ${letter}`)]); } });
  typing(hands, 'αa');
  typing(hands, 'β');
  assert.deepEqual(told, [[0, '8 α'], [1, '8 α', '12 β']]);
  const next = new X11Hands(koffi);
  // The user chose another keyboard meanwhile, where one of them is a key.
  choose({ 8: 'qQqQ', 13: 'γγγγ' });
  world.log.length = 0;
  next.letGoOfAll([{ code: 8, letter: 'α' }, { code: 12, letter: 'α' }, { code: 12, letter: 'β' }, { code: 13, letter: 'δ' }, { code: 99, letter: 'α' }]);
  assert.deepEqual(world.log.filter(what => what.startsWith('key')), ['key 12 free']);
  hands.letGoOfAll();
  assert.deepEqual(world.log.filter(what => what.startsWith('key')), ['key 12 free'], 'nor are its own, when they are a key of the user now');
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
  await new Promise((resolve) => { setImmediate(resolve); });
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
  windows[21].goes = true;
  assert.equal(hands.under({ x: 120, y: 120 }).id, '21', 'one that closes meanwhile is still what was there');
  delete windows[20];
  delete windows[21];
  assert.equal(hands.under({ x: 120, y: 120 }).app, 'Numbers');
});

test('what is dragged goes along under the mouse as a window of its own: the one under it is told, which it would fall on', () => {
  const windows = {
    7: program('Numbers', 40, BIG), 8: program('Mail', 41, { x: 100, y: 0, width: 300, height: 300 }), 9: program('Notes', 42, BIG, { isHidden: true }), 10: program('Other', 43, { x: 700, y: 0, width: 9, height: 9 }),
    30: program('Numbers', 40, { x: 190, y: 90, width: 20, height: 20 }), 31: program('Numbers', 40, { x: 190, y: 90, width: 20, height: 20 }),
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
    7: program('Numbers', 40, BIG), 8: program('Mail', 41, BIG), 20: { properties: {}, area: BIG }, 21: program('Numbers', 40, BIG, { inside: 20 }), 22: program('', null, BIG, { inside: 21 }),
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
  world.afterTry = () => { take(true); };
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

test('a menu that is open has every key: it is in front, whichever program it is of, and neither a hint nor what is Axiboard\'s own is one', () => {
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
