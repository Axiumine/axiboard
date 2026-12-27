// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on Windows (src/main/hands/win32-hands.ts), over a Windows that is
// made up: what they send, that somebody else is told apart, and that nothing
// stays down. Whose they say a window is, is in hands-win32-targets.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeWin32 } = require('../testing/fake-win32');
const { fakeX11Hands } = require('../testing/fake-x11-hands');

const { handsOf } = require(srcPaths.file('src/main/hands/hands-of'));
const { Win32Hands } = require(srcPaths.file('src/main/hands/win32-hands'));
const { X11Hands } = require(srcPaths.file('src/main/hands/x11-hands'));

const NOTES = { 100: { pid: 40, title: 'Notes', at: { x: 0, y: 0, width: 800, height: 600 } } };
const NOTEPAD = { 40: { exe: 'C:\\Windows\\notepad.exe' } };
test('the process of the hands has those of its system', () => {
  assert.ok(handsOf('win32', fakeWin32().koffi, {}) instanceof Win32Hands);
  assert.ok(handsOf('linux', fakeX11Hands().koffi, {}) instanceof X11Hands);
});

/** Notepad in front, and hands that touch nothing yet. */
const atNotes = (more = {}) => {
  const windows = fakeWin32({ windows: NOTES, programs: NOTEPAD, front: 100, ...more });
  return { ...windows, hands: new Win32Hands(windows.koffi) };
};

test('the mouse goes to each pixel there is, on every display, and is where it was sent', () => {
  for (const screen of [
    { left: -1920, top: -300, width: 4480, height: 1740 },
    { left: 0, top: 0, width: 2736, height: 1824 },
    { left: 0, top: 0, width: 16384, height: 2048 },
  ]) {
    const { hands, world } = atNotes();
    world.screen = screen;
    const { left, top, width, height } = screen;
    const wrong = [];
    for (let at = 0; at < Math.max(width, height); at += 1) {
      const to = { x: left + Math.min(at, width - 1), y: top + Math.min(at, height - 1) };
      hands.moveTo(to);
      const is = hands.pointer();
      if (is.x !== to.x || is.y !== to.y) wrong.push({ to, is });
    }
    assert.deepEqual(wrong, [], `${width}x${height}`);
  }
});

test('a place between two pixels is the nearest, and each display counts by its own scale', () => {
  const { hands, world } = atNotes();
  hands.moveTo({ x: 10.4, y: 20.6 });
  assert.deepEqual(hands.pointer(), { x: 10, y: 21 });
  assert.equal(world.awareness, -4);
});

test('a button and the wheel go with their place', () => {
  const { hands, world } = atNotes();
  hands.press('left', true, { x: 10, y: 20 });
  hands.press('left', false);
  hands.press('right', true);
  hands.press('right', false, { x: 11, y: 21 });
  hands.turn(true, { x: 12, y: 22 });
  hands.turn(false);
  assert.deepEqual(world.log, ['to 10,20', 'button 1 down', 'button 1 up', 'button 2 down', 'to 11,21', 'button 2 up', 'to 12,22', 'wheel -120', 'to 12,22', 'wheel 120']);
});

test('the left button is the one that the programs are told is the left one', () => {
  const { hands, world } = atNotes();
  world.isSwapped = true;
  hands.press('left', true);
  hands.press('left', false);
  hands.press('right', true);
  assert.deepEqual(world.log, ['button 2 down', 'button 2 up', 'button 1 down']);
});

test('where the wheel goes to the window that has the keys, it turns only in that one', () => {
  const windows = { ...NOTES, 101: { pid: 41, at: { x: 900, y: 0, width: 100, height: 100 } } };
  const { hands, world } = atNotes({ windows, programs: { ...NOTEPAD, 41: { exe: 'C:\\Excel.exe' } } });
  for (const routing of [0, 1, null]) {
    world.routing = routing;
    world.log.length = 0;
    assert.throws(
      () => {
        hands.turn(true, { x: 950, y: 50 });
      },
      { reason: { why: 'other' } },
    );
    assert.deepEqual(world.log, []);
    hands.turn(true, { x: 50, y: 50 });
    assert.deepEqual(world.log, ['to 50,50', 'wheel -120']);
  }
  world.routing = 2;
  hands.turn(true, { x: 950, y: 50 });
});

test('a key is known by its name, and one of those a keyboard has twice says which', () => {
  const { hands, world } = atNotes();
  for (const [name, down] of [
    ['shift', true],
    ['up', true],
    ['up', false],
    ['shift', false],
    ['main', true],
    ['c', true],
    ['c', false],
    ['main', false],
    ['enter', true],
    ['enter', false],
  ])
    hands.key(name, down);
  assert.deepEqual(world.log, ['shift down', 'up (extended) down', 'up (extended) up', 'shift up', 'ctrl down', 'c down', 'c up', 'ctrl up', 'enter down', 'enter up']);
  for (const none of ['è', 'insert', '1'])
    assert.throws(
      () => {
        hands.key(none, true);
      },
      { message: `This keyboard has no key for ${none}` },
    );
});

test('a shortcut is looked for in the layout of what has the keys, and what went down goes up, whichever is in use by then', () => {
  const { hands, world } = atNotes({ windows: { 100: { ...NOTES[100], thread: 7 } }, threads: { 7: { focus: 100 } }, layouts: { 7: [0xa2], 8: [0x43] } });
  assert.throws(() => {
    hands.key('c', true);
  }, /no key for c/);
  world.layouts = { 7: [0x43, 0xa2] };
  hands.key('main', true);
  hands.key('c', true);
  world.layouts = { 7: [] };
  hands.key('c', false);
  hands.key('main', false);
  assert.deepEqual(world.log, ['ctrl down', 'c down', 'c up', 'ctrl up']);
  assert.deepEqual([...world.down], []);
});

test('a text goes as letters, whatever the keyboard has, and needs nothing made ready', () => {
  const { hands, world } = atNotes({ layouts: { 40: [] } });
  const text = 'Perché è così: €, ß, Привет, 日本語, 👍';
  assert.equal(hands.ready(new Set(text)), false);
  assert.deepEqual([hands.lettersAtOnce, hands.readyMs, hands.isLate()], [Infinity, 0, false]);
  for (const letter of text) hands.letter(letter);
  assert.equal(world.typed, text);
  assert.deepEqual(world.log, []);
});

test('what a user holds is told, a button of the mouse too', () => {
  const { hands, world } = atNotes();
  assert.equal(hands.held(), 'nothing');
  for (const key of [0xa0, 0xa3, 0x5b, 0x01, 0x05]) {
    world.down = new Set([key]);
    assert.equal(hands.held(), 'something', String(key));
  }
});

test('somebody else at the mouse, the keyboard or the screen is told apart from what was sent here', () => {
  const { hands, world, happens } = atNotes();
  assert.deepEqual(
    world.asked,
    [
      [1, 2],
      [1, 6],
      [13, 2],
      [13, 4],
      [13, 5],
    ].map(([page, usage]) => ({ page, usage, flags: 0x100, window: 500 })),
  );
  hands.press('left', true, { x: 1, y: 1 });
  hands.press('left', false);
  hands.key('enter', true);
  hands.key('enter', false);
  hands.letter('è');
  assert.equal(hands.touches(), 0);
  // A remote control sends as this does, with another mark or none.
  for (const what of ['mouse', 'keyboard', 'touch']) happens(what);
  happens('mouse', 12);
  assert.equal(hands.touches(), 4);
  assert.equal(hands.touches(), 0);
  assert.equal(world.queue.length, 0);
});

test('without a way to know who touches them there are no hands', () => {
  assert.throws(() => new Win32Hands(fakeWin32({ hasInput: false }).koffi), /who touches/);
  const { koffi, calls } = fakeWin32();
  calls.CreateWindowExW = () => 0;
  assert.throws(() => new Win32Hands(koffi), /no window/);
});

test('a copy is another number, and none where Windows does not tell', () => {
  const { hands, world } = atNotes();
  assert.equal(hands.copies(), 7);
  world.copies = 0;
  assert.equal(hands.copies(), null);
});

test('a window is brought to the front, also one that is minimised', () => {
  const { hands, world } = atNotes({ windows: { ...NOTES, 101: { pid: 40 }, 102: { pid: 40, isMinimised: true } } });
  hands.raise('101');
  assert.equal(world.front, 101);
  assert.deepEqual(world.restored, []);
  hands.raise('102');
  assert.deepEqual([world.front, world.restored], [102, [102]]);
  assert.deepEqual(world.log, []);
  assert.equal(hands.touches(), 0, 'what it takes is ours');
});

test('only what these hands pressed is let go of, also when the user changed keyboard meanwhile, and never what the user holds', () => {
  const { hands, world } = atNotes();
  world.down = new Set([1, 0xa0]);
  assert.equal(hands.letGoOfAll(), true);
  hands.press('left', false);
  hands.key('shift', false);
  assert.deepEqual([world.log, [...world.down]], [[], [1, 0xa0]], 'a file that the user drags is not dropped');
  world.down.clear();
  hands.press('right', true);
  for (const name of ['main', 'c']) hands.key(name, true);
  world.layouts = { 40: [] };
  world.log.length = 0;
  assert.equal(hands.letGoOfAll(), true);
  assert.deepEqual([...world.down], []);
  assert.deepEqual(world.log, ['c up', 'ctrl up', 'button 2 up']);
});

test('what is down is told before it goes down, and others let go of just that', () => {
  const told = [];
  const { koffi, world } = atNotes();
  const hands = new Win32Hands(koffi, {
    holds: (held) => {
      told.push([held, [...world.down]]);
    },
  });
  hands.press('left', true, { x: 5, y: 6 });
  hands.moveTo({ x: 7, y: 8 });
  hands.moveTo({ x: 8, y: 8 });
  hands.key('main', true);
  const button = { button: 'left', window: '100', isDrag: false };
  assert.deepEqual(told, [
    [[button], []],
    [[{ ...button, isDrag: true }], [1]],
    [[{ ...button, isDrag: true }, { key: 'main' }], [1]],
  ]);
  // The user holds Shift: it is not in what they left.
  world.down.add(0xa0);
  world.layouts = { 40: [] };
  world.log.length = 0;
  assert.equal(new Win32Hands(koffi).letGoOfAll([], told.at(-1)[0]), true);
  assert.deepEqual([...world.down], [0xa0]);
  assert.deepEqual(world.log, ['ctrl up', 'escape down', 'escape up', 'button 1 up'], 'and what was dragged is given up');
});

test('what Windows does not take is not down, and nothing is let go of for it', () => {
  const told = [];
  const { koffi, world } = atNotes();
  const hands = new Win32Hands(koffi, {
    holds: (held) => {
      told.push(held.length);
    },
  });
  world.desktop = 'Winlogon';
  assert.throws(() => {
    hands.press('right', true);
  }, /did not take it/);
  assert.throws(() => {
    hands.key('main', true);
  }, /did not take it/);
  world.desktop = 'Default';
  hands.press('right', false);
  hands.touches();
  assert.deepEqual([told, world.log], [[1, 0, 1, 0], []]);
});
