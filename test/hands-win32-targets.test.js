// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose a window of Windows is (src/main/hands/win32-targets.ts and
// src/main/screen/win32-programs.ts): the one under a point, and the one that
// the keys go to, each with its program.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeWin32 } = require('../testing/fake-win32');

const { Win32Targets } = require(srcPaths.file('src/main/hands/win32-targets'));
const { whyNever } = require(srcPaths.file('src/main/hands/never'));

const BIG = { x: 0, y: 0, width: 800, height: 600 };
const AT = { x: 10, y: 10 };
const PROGRAMS = {
  40: { exe: 'C:\\Windows\\notepad.exe' }, 41: { exe: 'C:\\Program Files\\Calc\\CalculatorApp.EXE', level: 0x1000 }, 42: { exe: 'C:\\Windows\\System32\\ApplicationFrameHost.exe' },
  43: { exe: 'C:\\Windows\\System32\\cmd.exe' }, 44: { exe: 'C:\\Edge\\msedgewebview2.exe' }, 45: { exe: 'C:\\Windows\\explorer.exe' },
};
const targets = (more) => {
  const { koffi, world } = fakeWin32({ programs: PROGRAMS, ...more });
  return { targets: new Win32Targets(koffi), world };
};
const never = target => whyNever({ ...target, isOurs: false });
const OVERLAPPED = 0xcf0000;
const POPUP = -0x80000000;

test('a window is told by its number, its program, its title and its kind, also from a part of it', () => {
  const { targets: { under }, targets: all, world } = targets({ windows: { 100: { kind: 'Notepad', title: 'è.txt', pid: 40, style: OVERLAPPED }, 101: { in: 100, pid: 40, at: BIG }, 102: { in: 101, pid: 40, at: { ...BIG, width: 50 } } } });
  assert.equal(typeof under, 'function');
  for (const at of [AT, { x: 99.6, y: 10 }]) assert.deepEqual(all.under(at), { id: '100', app: 'notepad', title: 'è.txt', kind: 'Notepad', pid: 40 });
  assert.equal(all.under({ x: 900, y: 10 }), null);
  assert.equal(world.open, 0, 'what was opened to ask is closed');
});

test('what the keys go to is asked of the thread in front, and is the window itself where that does not say', () => {
  const windows = { 100: { pid: 40, thread: 7 }, 101: { in: 100, pid: 40 }, 200: { pid: 41 } };
  for (const [front, threads, id] of [[100, { 7: { focus: 101 } }, '100'], [100, { 7: { active: 200 } }, '200'], [100, { 7: {} }, '100'], [200, {}, '200']]) {
    assert.equal(targets({ windows, front, threads }).targets.front().id, id);
  }
  for (const front of [0, 999]) assert.equal(targets({ windows, front }).targets.front(), null, 'none, or one that is gone by now');
});

test('while a menu of Windows is open it has the keys, as one of the window it belongs to', () => {
  const windows = { 100: { pid: 40, thread: 7 }, 101: { in: 100, pid: 40 }, 200: { pid: 40, thread: 7 } };
  const front = threads => { const { id, isMenu, of } = targets({ windows, front: 200, threads }).targets.front(); return [id, isMenu, of]; };
  assert.deepEqual(front({ 7: { focus: 200, menuOwner: 101 } }), ['100', true, '100']);
  assert.deepEqual(front({ 7: { focus: 200 } }), ['200', undefined, undefined]);
  assert.equal(targets({ windows, front: 200, threads: { 7: { menuOwner: 999 } } }).targets.front(), null, 'it is gone by now');
});

test('an app of the Store is told by its own name, not by that of the window around it', () => {
  const frame = { 100: { kind: 'ApplicationFrameWindow', title: 'Calcolatrice', pid: 42 }, 101: { in: 100, kind: 'ApplicationFrameTitleBarWindow', pid: 42, at: BIG } };
  const inside = { 102: { in: 100, kind: 'Windows.UI.Core.CoreWindow', pid: 41, at: { ...BIG, width: 100 } } };
  const { targets: all } = targets({ windows: { ...frame, ...inside }, front: 100 });
  for (const target of [all.under(AT), all.under({ x: 300, y: 10 }), all.front()]) {
    assert.deepEqual([target.id, target.app, target.pid], ['100', 'CalculatorApp', 41]);
    assert.equal(never(target), null);
  }
  assert.equal(never(targets({ windows: frame }).targets.under(AT)), 'unknown', 'while it starts nobody can say whose it is');
});

test('one that runs as an administrator, or that nobody may ask about, is never touched', () => {
  const editor = { exe: 'C:\\Editor.exe' };
  for (const [program, why] of [[{ ...editor, level: 0x3000 }, 'above'], [{ ...editor, level: 0x2010 }, 'above'], [{ ...editor, level: -1 }, 'above'], [{ ...editor, level: 0 }, 'above'], [{ ...editor, isEnding: true }, 'unknown'], [{}, 'unknown']]) {
    const { targets: all, world } = targets({ windows: { 100: { pid: 50, at: BIG } }, programs: { 50: program }, front: 100 });
    assert.equal(never(all.under(AT)), why, JSON.stringify(program));
    assert.equal(never(all.front()), why);
    assert.equal(world.open, 0);
  }
});

test('nor a window with a part of one that never is, such as a console; another program in it changes nothing', () => {
  const windows = pid => ({ 100: { pid: 40, title: 'Tabs' }, 101: { in: 100, pid }, 102: { in: 101, pid, at: BIG } });
  assert.equal(never(targets({ windows: windows(43) }).targets.under(AT)), 'commands');
  assert.equal(never(targets({ windows: windows(99) }).targets.under(AT)), 'unknown');
  const { app, pid } = targets({ windows: windows(44) }).targets.under(AT);
  assert.deepEqual([app, pid], ['notepad', 40]);
  // A console has the process of what runs in it.
  assert.equal(never(targets({ windows: { 100: { pid: 40, kind: 'ConsoleWindowClass', at: BIG } } }).targets.under(AT)), 'commands');
});

test('of the program that shows files only those windows, not its bar', () => {
  const kindOf = kind => never(targets({ windows: { 100: { pid: 45, kind, at: BIG } } }).targets.under(AT));
  assert.deepEqual(['CabinetWClass', 'Shell_TrayWnd', 'Progman'].map(kindOf), [null, 'opens', 'opens']);
});

test('a menu says so, and whose it is, through other menus too', () => {
  const window = { pid: 40, style: OVERLAPPED };
  const menuOf = (menus, more = {}) => { const { isMenu, of } = targets({ windows: { 100: window, 101: { in: 100, pid: 40 }, ...menus }, ...more }).targets.under(AT); return [isMenu, of]; };
  // Those of the programs that draw their own: out of the bar, or never with the keys.
  for (const more of [0x80, 0x8000000]) assert.deepEqual(menuOf({ 200: { pid: 40, style: POPUP, more, of: 101, at: BIG } }), [true, '100']);
  assert.deepEqual(menuOf({ 200: { pid: 40, more: 0x80, of: 100 }, 201: { pid: 40, more: 0x80, of: 200, at: BIG } }), [true, '100']);
  // Those of Windows: its thread knows.
  assert.deepEqual(menuOf({ 200: { pid: 40, kind: '#32768', at: BIG } }, { threads: { 40: { menuOwner: 101 } } }), [true, '100']);
  assert.deepEqual(menuOf({ 200: { pid: 40, kind: '#32768', at: BIG } }), [true, undefined]);
  assert.deepEqual(menuOf({ 200: { pid: 40, kind: 'ComboLBox', at: BIG } }), [true, undefined]);
  assert.deepEqual(menuOf({ 200: { pid: 40, more: 0x80, of: 999, at: BIG } }), [true, undefined]);
  // Two that belong to each other belong to nobody.
  assert.deepEqual(menuOf({ 200: { pid: 40, more: 0x80, of: 201, at: BIG }, 201: { pid: 40, more: 0x80, of: 200 } }), [true, undefined]);
});

test('a dialog is a window of its own, also one without a bar for its title', () => {
  for (const dialog of [{ style: OVERLAPPED, more: 0x80 }, { style: POPUP }]) {
    const { isMenu, of } = targets({ windows: { 100: { pid: 40 }, 200: { pid: 40, of: 100, at: BIG, ...dialog } } }).targets.under(AT);
    assert.deepEqual([isMenu, of], [undefined, undefined]);
  }
});

test('while the user is asked as an administrator, or the screen is locked, there is no window', () => {
  const { targets: all, world } = targets({ windows: { 100: { pid: 40, at: BIG } }, front: 100 });
  for (const desktop of ['Winlogon', null, 'nameless']) {
    world.desktop = desktop;
    assert.deepEqual([all.under(AT), all.front()], [null, null]);
  }
  world.desktop = 'Default';
  assert.equal(all.front().id, '100');
  assert.equal(world.open, 0);
});
