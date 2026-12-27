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
  40: { exe: 'C:\\Windows\\notepad.exe' },
  41: { exe: 'C:\\Program Files\\Calc\\CalculatorApp.EXE', level: 0x1000 },
  42: { exe: 'C:\\Windows\\System32\\ApplicationFrameHost.exe' },
  43: { exe: 'C:\\Windows\\System32\\cmd.exe' },
  44: { exe: 'C:\\Edge\\msedgewebview2.exe' },
  45: { exe: 'C:\\Windows\\explorer.exe' },
};
const targets = (more) => {
  const { koffi, world } = fakeWin32({ programs: PROGRAMS, ...more });
  return { targets: new Win32Targets(koffi), world };
};
const never = (target) => whyNever({ ...target, isOurs: false });
const OVERLAPPED = 0xcf0000;
const POPUP = -0x80000000;

test('a window is told by its number, its program, its title and its kind, also from a part of it', () => {
  const {
    targets: { under },
    targets: all,
    world,
  } = targets({ windows: { 100: { kind: 'Notepad', title: 'è.txt', pid: 40, style: OVERLAPPED }, 101: { in: 100, pid: 40, at: BIG }, 102: { in: 101, pid: 40, at: { ...BIG, width: 50 } } } });
  assert.equal(typeof under, 'function');
  for (const at of [AT, { x: 99.6, y: 10 }]) assert.deepEqual(all.under(at), { id: '100', app: 'notepad', title: 'è.txt', kind: 'Notepad', pid: 40 });
  assert.equal(all.under({ x: 900, y: 10 }), null);
  assert.equal(world.open, 0, 'what was opened to ask is closed');
});

test('what the keys go to is asked of the thread in front, and is the window itself where that does not say', () => {
  const windows = { 100: { pid: 40, thread: 7 }, 101: { in: 100, pid: 40 }, 200: { pid: 41 } };
  for (const [front, threads, id] of [
    [100, { 7: { focus: 101 } }, '100'],
    [100, { 7: { active: 200 } }, '200'],
    [100, { 7: {} }, '100'],
    [200, {}, '200'],
  ]) {
    assert.equal(targets({ windows, front, threads }).targets.front().id, id);
  }
  for (const front of [0, 999]) assert.equal(targets({ windows, front }).targets.front(), null, 'none, or one that is gone by now');
});

test('while a menu of Windows is open it has the keys, as one of the window it belongs to', () => {
  const windows = { 100: { pid: 40, thread: 7 }, 101: { in: 100, pid: 40 }, 200: { pid: 40, thread: 7 } };
  const front = (threads) => {
    const { id, isMenu, of } = targets({ windows, front: 200, threads }).targets.front();
    return [id, isMenu, of];
  };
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
  for (const [program, why] of [
    [{ ...editor, level: 0x3000 }, 'above'],
    [{ ...editor, level: 0x2010 }, 'above'],
    [{ ...editor, level: -1 }, 'above'],
    [{ ...editor, level: 0 }, 'above'],
    [{ ...editor, isEnding: true }, 'unknown'],
    [{}, 'unknown'],
  ]) {
    const { targets: all, world } = targets({ windows: { 100: { pid: 50, at: BIG } }, programs: { 50: program }, front: 100 });
    assert.equal(never(all.under(AT)), why, JSON.stringify(program));
    assert.equal(never(all.front()), why);
    assert.equal(world.open, 0);
  }
});

test('nor a window with a part of one that never is, such as a console; another program in it changes nothing', () => {
  const windows = (pid) => ({ 100: { pid: 40, title: 'Tabs' }, 101: { in: 100, pid }, 102: { in: 101, pid, at: BIG } });
  assert.equal(never(targets({ windows: windows(43) }).targets.under(AT)), 'commands');
  assert.equal(never(targets({ windows: windows(99) }).targets.under(AT)), 'unknown');
  const above = targets({ windows: windows(46), programs: { ...PROGRAMS, 46: { exe: 'C:\\Editor.exe', level: 0x3000 } } }).targets.under(AT);
  assert.deepEqual([never(above), above.app], ['above', 'Editor'], 'nor one of a program that runs above the others');
  const { app, pid } = targets({ windows: windows(44) }).targets.under(AT);
  assert.deepEqual([app, pid], ['notepad', 40]);
  // A console has the process of what runs in it.
  assert.equal(never(targets({ windows: { 100: { pid: 40, kind: 'ConsoleWindowClass', at: BIG } } }).targets.under(AT)), 'commands');
});

test('of the program that shows files only those windows, not its bar', () => {
  const kindOf = (kind) => never(targets({ windows: { 100: { pid: 45, kind }, 101: { in: 100, pid: 45, kind: 'SHELLDLL_DefView', at: BIG } } }).targets.under(AT));
  assert.deepEqual(['CabinetWClass', 'Shell_TrayWnd', 'Progman'].map(kindOf), [null, 'opens', 'opens']);
});

/** A window with these parts, each in the one before, the last of them under the mouse and with the keys. */
const nested = (kind, kinds, { pid = 45, beside = [] } = {}) => {
  const windows = { 100: { pid, kind, thread: 7 } };
  for (const [at, each] of kinds.entries()) windows[101 + at] = { in: 100 + at, pid, kind: each, at: BIG };
  for (const [at, each] of beside.entries()) windows[150 + at] = { in: 100, pid, kind: each };
  if (!kinds.length) windows[100].at = BIG;
  return targets({ windows, front: 100, threads: { 7: { focus: 100 + kinds.length } } }).targets;
};
const filesOf = (...args) => {
  const all = nested(...args);
  return [all.under(AT).files, all.front().files];
};

test('of the windows of files only the list may be used, and where that is not found, nothing', () => {
  const inList = ['ShellTabWindowClass', 'DUIViewWndClassName', 'DirectUIHWND', 'CtrlNotifySink', 'SHELLDLL_DefView', 'DirectUIHWND'];
  assert.deepEqual(filesOf('CabinetWClass', inList), ['list', 'list']);
  assert.deepEqual(filesOf('CabinetWClass', [...inList, 'Edit']), ['name', 'name'], 'the field to rename one');
  assert.equal(never(nested('CabinetWClass', [...inList, 'Edit']).front()), null);
  for (const parts of [[], ['WorkerW', 'ReBarWindow32', 'Address Band Root'], ['Microsoft.UI.Content.DesktopChildSiteBridge'], ['ShellTabWindowClass', 'DUIViewWndClassName', 'DirectUIHWND']]) {
    assert.deepEqual(filesOf('CabinetWClass', parts), ['address', 'address'], parts.join(' > '));
    assert.equal(never(nested('CabinetWClass', parts).under(AT)), 'address');
  }
});

test('in a dialog that opens or saves a file all may be clicked but the address, and only what is known may have the keys', () => {
  const dialog = (parts) => filesOf('#32770', parts, { pid: 40, beside: ['DUIViewWndClassName', 'WorkerW'] });
  const address = ['WorkerW', 'ReBarWindow32', 'Address Band Root', 'msctls_progress32'];
  assert.deepEqual(dialog([...address, 'ComboBoxEx32', 'ComboBox', 'Edit']), ['address', 'address']);
  assert.deepEqual(dialog([...address, 'Breadcrumb Parent', 'ToolbarWindow32']), ['address', 'address']);
  for (const parts of [['ComboBoxEx32', 'ComboBox', 'Edit'], ['Button'], ['DUIViewWndClassName', 'DirectUIHWND', 'FloatNotifySink', 'ComboBox', 'Edit'], ['SHELLDLL_DefView', 'SysListView32']]) assert.deepEqual(dialog(parts), ['list', 'list'], parts.join(' > '));
  for (const parts of [['WorkerW', 'ReBarWindow32', 'UniversalSearchBand'], ['Something new'], []]) assert.deepEqual(dialog(parts), ['list', 'address'], parts.join(' > '));
  assert.deepEqual(filesOf('#32770', ['Edit'], { pid: 40 }), [undefined, undefined], 'any other dialog');
  assert.deepEqual(filesOf('Notepad', ['Address Band Root'], { pid: 40 }), [undefined, undefined]);
});

test('the menus of a window of files may be used, and not those of the bar or the desktop', () => {
  for (const kind of ['#32768', 'Microsoft.UI.Content.PopupWindowSiteBridge']) {
    const of = (owner) => never(targets({ windows: { 100: { pid: 45, kind: owner }, 101: { in: 100, pid: 45, kind: 'SHELLDLL_DefView' }, 200: { pid: 45, kind, of: 101, at: BIG } }, threads: { 45: { menuOwner: 101 } } }).targets.under(AT));
    assert.deepEqual(['CabinetWClass', 'Shell_TrayWnd', 'Progman'].map(of), [null, 'opens', 'opens'], kind);
  }
  assert.equal(never(targets({ windows: { 200: { pid: 45, kind: '#32768', at: BIG } } }).targets.under(AT)), 'opens', 'nor one that belongs to nobody knows what');
});

test('what was written in an address before, which opens under it, is as the address; under any other field it is a menu', () => {
  const suggested = (kind, beside = []) => {
    const windows = { 100: { pid: 45, kind }, 200: { pid: 45, kind: 'Auto-Suggest Dropdown', more: 0x80, of: 100 }, 201: { in: 200, pid: 45, kind: 'SysListView32', at: BIG } };
    for (const [at, each] of beside.entries()) windows[150 + at] = { in: 100, pid: 45, kind: each };
    const { files, isMenu, of } = targets({ windows }).targets.under(AT);
    return [files, isMenu, of];
  };
  assert.deepEqual(suggested('CabinetWClass'), ['address', true, '100']);
  assert.deepEqual(suggested('#32770', ['DUIViewWndClassName', 'WorkerW']), ['address', true, '100'], 'it may be of the name as well: nobody can tell');
  assert.deepEqual(suggested('#32770'), [undefined, true, '100']);
});

test('what is sent comes through only at the desktop of the user, and with no program in front that runs above the others', () => {
  const { targets: all, world } = targets({ windows: { 100: { pid: 40 }, 200: { pid: 50 }, 300: { pid: 51 } }, programs: { ...PROGRAMS, 50: { exe: 'C:\\Editor.exe', level: 0x3000 } } });
  const isOpen = (more) => {
    Object.assign(world, { desktop: 'Default', front: 100 }, more);
    return all.isOpen();
  };
  assert.deepEqual([{}, { front: 0 }, { front: 200 }, { front: 300 }, { desktop: null }, { desktop: 'Winlogon' }].map(isOpen), [true, true, false, false, false, false]);
  assert.equal(world.open, 0);
});

test('a menu says so, and whose it is, through other menus too', () => {
  const window = { pid: 40, style: OVERLAPPED };
  const menuOf = (menus, more = {}) => {
    const { isMenu, of } = targets({ windows: { 100: window, 101: { in: 100, pid: 40 }, ...menus }, ...more }).targets.under(AT);
    return [isMenu, of];
  };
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
