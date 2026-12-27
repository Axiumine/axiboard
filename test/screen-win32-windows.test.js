// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on a Windows screen (src/main/screen/win32-windows.ts), as
// EnumWindows gives them: from the front to the back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { koffiOver } = require('../testing/fake-win32');

const { win32Windows } = require(srcPaths.file('src/main/screen/win32-windows'));

const FRAME = 9;
const CLOAKED = 14;
const NOTEPAD = { title: 'Notes è', pid: 40, exe: 'C:\\Windows\\notepad.exe', frame: { left: -10, top: 5, right: 290, bottom: 205 } };

/** A desktop that is made up, behind koffi. A window without a frame has only its rectangle. */
function fakeWindows(windows, front = 0) {
  const closed = [];
  const put = (text, buffer) => {
    [...text].forEach((letter, i) => {
      buffer[i] = letter.charCodeAt(0);
    });
    return text.length;
  };
  const of = (id) => windows[Number(id) - 1];
  const calls = {
    EnumWindows: (each) => {
      windows.every((_window, i) => each(i + 1, 0));
      return true;
    },
    IsWindowVisible: (id) => !of(id).hidden,
    GetForegroundWindow: () => front,
    IsIconic: (id) => Boolean(of(id).minimised),
    GetWindowTextW: (id, buffer) => put(of(id).title ?? '', buffer),
    GetWindowThreadProcessId: (id, out) => {
      out[0] = of(id).pid ?? 0;
      return 1;
    },
    GetWindowRect: (id, out) => {
      out[0] = of(id).rect;
      return Boolean(of(id).rect);
    },
    DwmGetWindowAttribute: (id, what, out) => {
      if (what === CLOAKED) {
        out[0] = of(id).cloaked ? 1 : 0;
        return 0;
      }
      assert.equal(what, FRAME);
      if (!of(id).frame) return -1;
      out[0] = of(id).frame;
      return 0;
    },
    OpenProcess: (_access, _inherit, pid) => (windows.find((window) => window.pid === pid)?.exe ? pid : 0),
    QueryFullProcessImageNameW: (pid, _flags, buffer, length) => {
      const { exe, isEnding = false } = windows.find((window) => window.pid === pid);
      length[0] = put(exe, buffer);
      return !isEnding;
    },
    GetClassNameW: (id, buffer) => put(of(id).kind ?? 'Window', buffer),
    FindWindowExW: (id, _after, kind) => (kind === 'Windows.UI.Core.CoreWindow' ? (of(id).inside ?? 0) : assert.fail(kind)),
    // How far a program is trusted changes nothing of its name.
    OpenProcessToken: () => false,
    GetTokenInformation: () => false,
    CloseHandle: (handle) => {
      closed.push(handle);
      return true;
    },
  };
  return { koffi: koffiOver(calls), closed };
}

test('the windows come from the front to the back, with their program, class, title, process and place', () => {
  const { koffi, closed } = fakeWindows([NOTEPAD, { title: 'Page', kind: 'MozillaWindowClass', pid: 41, exe: 'C:\\Apps\\Firefox.EXE', rect: { left: 0, top: 0, right: 8, bottom: 6 } }]);
  assert.deepEqual(win32Windows(koffi)(), [
    { id: '1', app: 'notepad', title: 'Notes è', pid: 40, kind: 'Window', area: { x: -10, y: 5, width: 300, height: 200 } },
    { id: '2', app: 'Firefox', title: 'Page', pid: 41, kind: 'MozillaWindowClass', area: { x: 0, y: 0, width: 8, height: 6 } },
  ]);
  assert.deepEqual(closed, [40, 41]);
});

test('a window that is hidden, minimised, on another desktop, or has no place is not on the screen', () => {
  const { koffi } = fakeWindows([
    { ...NOTEPAD, hidden: true },
    { ...NOTEPAD, minimised: true },
    { ...NOTEPAD, cloaked: true },
    { ...NOTEPAD, frame: undefined },
    { ...NOTEPAD, frame: { left: 5, top: 5, right: 5, bottom: 9 } },
  ]);
  assert.deepEqual(win32Windows(koffi)(), []);
});

test("a window without a title is told all the same: it may be a password manager's", () => {
  assert.equal(win32Windows(fakeWindows([{ ...NOTEPAD, title: '' }]).koffi)()[0].title, '');
});

test('the window that has the keyboard is told, whatever is kept over it', () => {
  const over = { ...NOTEPAD, title: 'Always on top' };
  assert.deepEqual(
    win32Windows(fakeWindows([over, NOTEPAD], 2).koffi)().map(({ isActive }) => isActive),
    [undefined, true],
  );
});

test('an app of the Store has its own name, and none while Windows does not say which it is', () => {
  const frame = { title: 'Calcolatrice', kind: 'ApplicationFrameWindow', pid: 42, exe: 'C:\\Windows\\System32\\ApplicationFrameHost.exe', rect: { left: 0, top: 0, right: 8, bottom: 6 } };
  const app = { pid: 43, exe: 'C:\\Apps\\CalculatorApp.exe', hidden: true };
  const [window] = win32Windows(fakeWindows([{ ...frame, inside: 2 }, app]).koffi)();
  assert.deepEqual([window.id, window.app, window.title, window.pid], ['1', 'CalculatorApp', 'Calcolatrice', 43]);
  assert.equal(win32Windows(fakeWindows([frame]).koffi)()[0].app, 'ApplicationFrameHost');
});

test('a program that does not let its name be read has none', () => {
  assert.equal(win32Windows(fakeWindows([{ ...NOTEPAD, exe: undefined }]).koffi)()[0].app, '');
  const ending = fakeWindows([{ ...NOTEPAD, isEnding: true }]);
  assert.equal(win32Windows(ending.koffi)()[0].app, '');
  assert.deepEqual(ending.closed, [40]);
});

test('it can be asked for again, as after a first time that failed', () => {
  const { koffi } = fakeWindows([NOTEPAD]);
  for (let time = 0; time < 2; time += 1) assert.equal(win32Windows(koffi)().length, 1);
});
