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
const { Performer } = require(srcPaths.file('src/main/hands/performer'));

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
  for (const screen of [{ left: -1920, top: -300, width: 4480, height: 1740 }, { left: 0, top: 0, width: 2736, height: 1824 }, { left: 0, top: 0, width: 16384, height: 2048 }]) {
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
  assert.deepEqual(world.log, [
    'to 10,20', 'button 1 down', 'button 1 up', 'button 2 down', 'to 11,21', 'button 2 up', 'to 12,22', 'wheel -120', 'to 12,22', 'wheel 120',
  ]);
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
    assert.throws(() => { hands.turn(true, { x: 950, y: 50 }); }, /another window/);
    assert.deepEqual(world.log, []);
    hands.turn(true, { x: 50, y: 50 });
    assert.deepEqual(world.log, ['to 50,50', 'wheel -120']);
  }
  world.routing = 2;
  hands.turn(true, { x: 950, y: 50 });
});

test('a key is known by its name, and one of those a keyboard has twice says which', () => {
  const { hands, world } = atNotes();
  for (const [name, down] of [['shift', true], ['up', true], ['up', false], ['shift', false], ['main', true], ['c', true], ['c', false], ['main', false], ['enter', true], ['enter', false]]) hands.key(name, down);
  assert.deepEqual(world.log, ['shift down', 'up (extended) down', 'up (extended) up', 'shift up', 'ctrl down', 'c down', 'c up', 'ctrl up', 'enter down', 'enter up']);
  for (const none of ['è', 'insert', '1']) assert.throws(() => { hands.key(none, true); }, { message: `This keyboard has no key for ${none}` });
});

test('a shortcut is looked for in the layout of what has the keys, and what went down goes up, whichever is in use by then', () => {
  const { hands, world } = atNotes({ windows: { 100: { ...NOTES[100], thread: 7 } }, threads: { 7: { focus: 100 } }, layouts: { 7: [0xa2], 8: [0x43] } });
  assert.throws(() => { hands.key('c', true); }, /no key for c/);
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
  assert.deepEqual(world.asked, [[1, 2], [1, 6], [13, 2], [13, 4], [13, 5]].map(([page, usage]) => ({ page, usage, flags: 0x100, window: 500 })));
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

test('only what is down is let go of, also when the user changed keyboard meanwhile', () => {
  const { hands, world } = atNotes();
  hands.letGoOfAll();
  assert.deepEqual(world.log, []);
  hands.press('right', true);
  for (const name of ['main', 'c']) hands.key(name, true);
  world.layouts = { 40: [] };
  world.log.length = 0;
  hands.letGoOfAll();
  assert.deepEqual([...world.down], []);
  assert.deepEqual(world.log, ['button 2 up', 'ctrl up', 'c up']);
});

test('others let go of what these left down', () => {
  const { hands, world, koffi } = atNotes();
  hands.press('left', true);
  hands.key('shift', true);
  new Win32Hands(koffi).letGoOfAll();
  assert.deepEqual([...world.down], []);
  // A modifier that the keyboard has not keeps nothing else down.
  world.layouts = { 40: [0xa2] };
  world.down = new Set([1, 0xa2]);
  new Win32Hands(koffi).letGoOfAll();
  assert.deepEqual([...world.down], []);
});

test('what cannot go up while Windows asks for the administrator goes up as soon as it can', () => {
  for (const blocked of [{ desktop: 'Winlogon' }, { isDeaf: true }]) {
    const { hands, world } = atNotes();
    hands.press('left', true);
    hands.key('main', true);
    Object.assign(world, blocked);
    for (const up of [() => { hands.press('left', false, { x: 5, y: 6 }); }, () => { hands.key('main', false); }]) try { up(); } catch (err) { assert.match(err.message, /did not take it/); }
    hands.touches();
    assert.deepEqual([...world.down], [1, 0xa2]);
    Object.assign(world, { desktop: 'Default', isDeaf: false, pointer: { x: 700, y: 500 } });
    hands.touches();
    assert.deepEqual([...world.down], []);
    assert.deepEqual(world.pointer, { x: 5, y: 6 }, 'where it was to be let go of, not where the mouse is by now');
    const { length } = world.log;
    hands.touches();
    assert.equal(world.log.length, length, 'and only once');
  }
});

/** All of an act, with the clock of the test. */
async function perform(hands, act, { pause = () => {}, ending = new AbortController().signal } = {}) {
  const performer = new Performer({ native: hands, pause: async () => { pause(); }, ours: [1], touched: () => {} });
  performer.allow({ apps: ['notepad'], seconds: 60 });
  return performer.perform(act, { id: '100', app: 'notepad' }, ending);
}
const CLICK = { act: 'click', at: { x: 30, y: 40 }, button: 'left', times: 1 };

test('each act is done in the window it is for', async () => {
  const { hands, world } = atNotes();
  assert.deepEqual(await perform(hands, CLICK), { done: true });
  assert.deepEqual(await perform(hands, { act: 'type', text: 'Ciao è 👍' }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'keys', keys: { with: ['main', 'shift'], key: 'z' } }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'scroll', at: { x: 30, y: 40 }, by: 2 }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'drag', from: { x: 30, y: 40 }, to: { x: 300, y: 400 } }), { done: true });
  assert.equal(world.typed, 'Ciao è 👍');
  assert.deepEqual([...world.down], []);
  assert.deepEqual(world.pointer, { x: 300, y: 400 });
});

test('it ends at the first sign of the user, at a question for the administrator and at another window, with nothing down', async () => {
  const other = { 101: { pid: 41, at: NOTES[100].at } };
  for (const [why, happen] of [['user', ({ happens }) => { happens('mouse'); }], ['user', ({ happens }) => { happens('touch'); }], ['other', ({ world }) => { Object.assign(world.windows, other); }], ['other', ({ world }) => { world.pointer = { x: 0, y: 0 }; }]]) {
    const made = atNotes({ windows: { ...NOTES }, programs: { ...NOTEPAD, 41: { exe: 'C:\\Excel.exe' } } });
    let paused = 0;
    const done = await perform(made.hands, { ...CLICK, times: 2 }, { pause: () => { paused += 1; if (paused === 3) happen(made); } });
    assert.equal(done.why, why);
    assert.deepEqual([...made.world.down], []);
  }
  const { hands, world } = atNotes();
  world.desktop = null;
  assert.equal((await perform(hands, CLICK)).why, 'other');
  assert.deepEqual(world.log, []);
});
