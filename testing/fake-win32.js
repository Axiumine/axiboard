// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What of Windows the hands use, behind koffi: windows in one another with
// their programs, a mouse, a keyboard, and the raw input that all who touch
// either of them make. What is written into memory is laid out as on 64 bits.

const assert = require('node:assert/strict');

/** @typedef {{ x: number, y: number }} Point */
/**
 * What the caller has room for, filled in.
 * @typedef {number[]} Out
 */
/**
 * A window. `in`: the one it is a part of. `of`: the one it belongs to, though it is one by itself. `at`: where it is seen.
 * @typedef {{ kind?: string, title?: string, pid?: number, thread?: number, in?: number, of?: number, at?: { x: number, y: number, width: number, height: number }, style?: number, more?: number, isMinimised?: boolean }} Win32Window
 */
/**
 * A program: the path of its file, none when it may not be read, and how far it is trusted, none when that may not be.
 * @typedef {{ exe?: string, level?: number, isEnding?: boolean }} FakeProgram
 */
/** @typedef {{ focus?: number, active?: number, menuOwner?: number }} FakeThread */
/** @typedef {{ windows?: Record<number, Win32Window>, programs?: Record<number, FakeProgram>, threads?: Record<number, FakeThread>, front?: number, hasInput?: boolean, layouts?: Record<number, number[]> }} FakeWindows */

const [MOUSE, KEYBOARD, OTHER] = [0, 1, 2];
const WM_INPUT = 0xff;
const FAILED = 0xffffffff;
/** Where SendInput has each thing, and where raw input does. */
const IN = { type: 0, dx: 8, dy: 12, data: 16, mouseFlags: 20, mouseMark: 32, key: 8, scan: 10, keyFlags: 12, keyMark: 24 };
const INPUT_BYTES = 40;
/** @type {Map<number, { bytes: number, mark: number }>} */
const RAW = new Map([
  [MOUSE, { bytes: 48, mark: 44 }],
  [KEYBOARD, { bytes: 40, mark: 36 }],
]);
/** The flags of the mouse: which button by the key it has among those that are down, and whether it goes down. @type {[number, number, boolean][]} */
const BUTTONS = [
  [0x2, 1, true],
  [0x4, 1, false],
  [0x8, 2, true],
  [0x10, 2, false],
];
const VIRTUAL = { left: 76, top: 77, width: 78, height: 79 };
const SWAPPED = 23;
/** @param {number} vk */
const nameOf = (vk) => ({ 0xa0: 'shift', 0xa2: 'ctrl', 0xa4: 'alt', 0x0d: 'enter', 0x1b: 'escape', 0x26: 'up' })[vk] ?? String.fromCharCode(vk).toLowerCase();
/** The keys that stand for the left and the right one. @type {Record<number, number[]>} */
const EITHER = { 0x10: [0xa0, 0xa1], 0x11: [0xa2, 0xa3], 0x12: [0xa4, 0xa5] };
/**
 * @param {string} text
 * @param {Uint16Array} buffer
 */
const put = (text, buffer) => {
  [...text].forEach((letter, at) => {
    buffer[at] = letter.charCodeAt(0);
  });
  return text.length;
};
const MEDIUM = 0x2000;
/** How a function is called, and a word that names no type of ours. @type {Set<unknown>} */
const OF_C = new Set(['__stdcall', 'int']);

/**
 * koffi over calls that are made up. As the real one it knows each named type once, and a BOOL of Windows is a whole number: read as a `bool` of C, only its first byte would count.
 * @param {Record<string, (...args: any[]) => unknown>} calls
 */
function koffiOver(calls) {
  /** @type {Set<unknown>} */
  const named = new Set();
  /** @param {unknown[]} given */
  const type = (...given) => {
    // A type is named first, or in the words of C; how a function is called comes before its name.
    const name = given.find((each) => typeof each === 'string' && !OF_C.has(each));
    if (named.has(name)) throw new Error(`Duplicate type name '${name}'`);
    if (name) named.add(name);
    return 'type';
  };
  /** @param {unknown} of */
  const same = (of) => of;
  return {
    load: () => ({
      func: (/** @type {string} */ _convention, /** @type {string} */ name, /** @type {unknown} */ result, /** @type {unknown[]} */ taken) => {
        assert.ok(calls[name], `no ${name} in this Windows`);
        assert.ok(![result, ...taken].includes('bool'), `${name} has a BOOL, which is an int`);
        return (/** @type {unknown[]} */ ...args) => {
          const given = calls[name]?.(...args);
          return typeof given === 'boolean' ? Number(given) : given;
        };
      },
    }),
    out: same,
    inout: same,
    pointer: same,
    proto: type,
    struct: type,
    register: same,
    decode: same,
  };
}

/** @param {FakeWindows} [options] */
function fakeWin32({ windows = {}, programs = {}, threads = {}, front = 0, hasInput = true, layouts = {} } = {}) {
  const world = {
    windows,
    programs,
    threads,
    front,
    layouts,
    /** @type {string[]} */
    log: [],
    typed: '',
    pointer: { x: 0, y: 0 },
    screen: { left: -1920, top: 0, width: 4480, height: 1440 },
    /** The keys and the buttons that are down. */
    down: /** @type {Set<number>} */ (new Set()),
    isSwapped: false,
    /** The desktop that has the mouse and the keyboard: 'Default' is the user's, one that may not be opened is null, and of 'nameless' nothing more is told. */
    desktop: /** @type {string | null} */ ('Default'),
    routing: /** @type {number | null} */ (2),
    copies: 7,
    awareness: 0,
    /** What has happened and was not read yet. @type {{ type: number, mark: number }[]} */
    queue: [],
    asked: /** @type {{ page: number, usage: number, flags: number, window: number }[]} */ ([]),
    /** The handles that are open: each is closed once. */
    open: 0,
    restored: /** @type {number[]} */ ([]),
    dispatched: 0,
  };
  let read = { type: OTHER, mark: 0 };
  /** Somebody touches something. @param {'mouse' | 'keyboard' | 'touch'} what @param {number} [mark] */
  const happens = (what, mark = 0) => {
    world.queue.push({ type: { mouse: MOUSE, keyboard: KEYBOARD, touch: OTHER }[what], mark });
  };
  /** @param {number | bigint} id */
  const of = (id) => world.windows[Number(id)] ?? {};
  /** @param {number} id @returns {number} */
  const rootOf = (id) => {
    const parent = of(id).in;
    if (parent) return rootOf(parent);
    return id in world.windows ? id : 0;
  };
  /** Whether the window in front is one that runs above the others: nothing gets through to it, and Windows does not say so. */
  const isDeaf = () => (world.programs[of(world.front).pid ?? 0]?.level ?? 0) > MEDIUM;
  /**
   * @param {Point} at
   * @param {Win32Window} window
   */
  const isIn = ({ x, y }, { at }) => at !== undefined && x >= at.x && x < at.x + at.width && y >= at.y && y < at.y + at.height;
  /** @param {DataView} event */
  const mouse = (event) => {
    const flags = event.getUint32(IN.mouseFlags, true);
    const { left, top, width, height } = world.screen;
    const [x, y] = [event.getInt32(IN.dx, true), event.getInt32(IN.dy, true)];
    if ((flags & 0x1) !== 0) {
      if ((flags & 0xc000) !== 0xc000) throw new Error('not over all the displays');
      world.pointer = { x: left + Math.floor((x * width) / 65536), y: top + Math.floor((y * height) / 65536) };
      world.log.push(`to ${world.pointer.x},${world.pointer.y}`);
    }
    for (const [, vk, isDown] of BUTTONS.filter(([flag]) => flags & flag)) {
      world.log.push(`button ${vk} ${isDown ? 'down' : 'up'}`);
      world.down[isDown ? 'add' : 'delete'](vk);
    }
    if ((flags & 0x800) !== 0) world.log.push(`wheel ${event.getInt32(IN.data, true)}`);
    happens('mouse', event.getUint32(IN.mouseMark, true));
  };
  /** @param {DataView} event */
  const key = (event) => {
    const [vk, scan, flags] = [event.getUint16(IN.key, true), event.getUint16(IN.scan, true), event.getUint32(IN.keyFlags, true)];
    const isUp = Boolean(flags & 0x2);
    if ((flags & 0x4) !== 0) {
      world.typed += isUp ? '' : String.fromCharCode(scan);
    } else {
      world.log.push(`${nameOf(vk)}${(flags & 0x1) === 0 ? '' : ' (extended)'} ${isUp ? 'up' : 'down'}`);
      world.down[isUp ? 'delete' : 'add'](vk);
    }
    happens('keyboard', event.getUint32(IN.keyMark, true));
  };
  /** @template T @param {T} handle */
  const opened = (handle) => {
    if (handle) world.open += 1;
    return handle;
  };
  /** @type {Record<string, (...args: any[]) => unknown>} */
  const calls = {
    SetThreadDpiAwarenessContext: (/** @type {number} */ context) => {
      world.awareness = context;
      return 1;
    },
    SendInput: (/** @type {number} */ count, /** @type {Uint8Array} */ bytes, /** @type {number} */ size) => {
      if (size !== INPUT_BYTES || bytes.length !== count * size) throw new Error('not the size of an input');
      if (world.desktop !== 'Default') return 0;
      if (isDeaf()) return count;
      for (let at = 0; at < count; at += 1) {
        const event = new DataView(bytes.buffer, bytes.byteOffset + at * size, size);
        (event.getUint32(IN.type, true) === MOUSE ? mouse : key)(event);
      }
      return count;
    },
    GetSystemMetrics: (/** @type {number} */ what) => ({ [VIRTUAL.left]: world.screen.left, [VIRTUAL.top]: world.screen.top, [VIRTUAL.width]: world.screen.width, [VIRTUAL.height]: world.screen.height, [SWAPPED]: world.isSwapped ? 1 : 0 })[what],
    SystemParametersInfoW: (/** @type {number} */ _what, /** @type {number} */ _size, /** @type {Out} */ out) => {
      out[0] = world.routing ?? 0;
      return world.routing !== null;
    },
    GetCursorPos: (/** @type {Int32Array} */ out) => {
      out.set([world.pointer.x, world.pointer.y]);
      return true;
    },
    // Of what goes on elsewhere it says that nothing is down.
    GetAsyncKeyState: (/** @type {number} */ vk) => (world.desktop === 'Default' && !isDeaf() && [vk, ...(EITHER[vk] ?? [])].some((each) => world.down.has(each)) ? -0x8000 : 0),
    GetClipboardSequenceNumber: () => world.copies,
    // The last in the list is the one in front.
    WindowFromPoint: (/** @type {Point} */ at) => Number(Object.keys(world.windows).findLast((id) => isIn(at, of(Number(id)))) ?? 0),
    GetForegroundWindow: () => world.front,
    SetForegroundWindow: (/** @type {bigint} */ id) => {
      world.front = Number(id);
      return true;
    },
    ShowWindowAsync: (/** @type {bigint} */ id, /** @type {number} */ how) => {
      if (how === 9) world.restored.push(Number(id));
      return true;
    },
    IsIconic: (/** @type {bigint} */ id) => Boolean(of(id).isMinimised),
    GetAncestor: (/** @type {number} */ id, /** @type {number} */ which) => (which === 1 ? (of(id).in ?? 1) : rootOf(id)),
    GetWindow: (/** @type {number} */ id, /** @type {number} */ which) => (which === 4 ? (of(id).of ?? 0) : -1),
    FindWindowExW: (/** @type {number} */ parent, /** @type {number} */ _after, /** @type {string} */ kind) => Number(Object.keys(world.windows).find((id) => of(Number(id)).in === Number(parent) && of(Number(id)).kind === kind) ?? 0),
    GetClassNameW: (/** @type {number} */ id, /** @type {Uint16Array} */ text) => put(of(id).kind ?? 'Window', text),
    GetWindowTextW: (/** @type {number} */ id, /** @type {Uint16Array} */ text) => put(of(id).title ?? '', text),
    GetWindowLongW: (/** @type {number} */ id, /** @type {number} */ what) => (what === -16 ? of(id).style : of(id).more) ?? 0,
    GetWindowThreadProcessId: (/** @type {number} */ id, /** @type {Out} */ out) => {
      out[0] = of(id).pid ?? 0;
      return of(id).thread ?? of(id).pid ?? 0;
    },
    GetGUIThreadInfo: (/** @type {number} */ thread, /** @type {Uint8Array} */ bytes) => {
      const info = world.threads[thread];
      const fields = new DataView(bytes.buffer);
      if (fields.getUint32(0, true) !== 72) throw new Error('not the size of what a thread tells');
      if (!info) return false;
      for (const [at, id] of [
        [8, info.active],
        [16, info.focus],
        [32, info.menuOwner],
      ])
        fields.setBigInt64(at ?? 0, BigInt(id ?? 0), true);
      return true;
    },
    GetKeyboardLayout: (/** @type {number} */ thread) => thread,
    // A keyboard that is not listed has every key.
    MapVirtualKeyExW: (/** @type {number} */ vk, /** @type {number} */ _what, /** @type {number} */ layout) => ((world.layouts[layout]?.includes(vk) ?? true) ? vk + 1 : 0),
    GetCurrentThreadId: () => 1,
    GetThreadDesktop: () => 'Default',
    OpenInputDesktop: () => opened(world.desktop ?? 0),
    GetUserObjectInformationW: (/** @type {string} */ desktop, /** @type {number} */ _what, /** @type {Uint16Array} */ text) => {
      put(`${desktop}\0`, text);
      return desktop !== 'nameless';
    },
    CloseDesktop: () => {
      world.open -= 1;
      return true;
    },
    OpenProcess: (/** @type {number} */ _access, /** @type {boolean} */ _inherit, /** @type {number} */ pid) => opened(world.programs[pid]?.exe === undefined ? 0 : pid),
    QueryFullProcessImageNameW: (/** @type {number} */ pid, /** @type {number} */ _flags, /** @type {Uint16Array} */ text, /** @type {Out} */ length) => {
      length[0] = put(world.programs[pid]?.exe ?? '', text);
      return !world.programs[pid]?.isEnding;
    },
    OpenProcessToken: (/** @type {number} */ pid, /** @type {number} */ _access, /** @type {Out} */ out) => {
      out[0] = world.programs[pid]?.level ?? MEDIUM;
      return out[0] >= 0 && opened(true);
    },
    GetTokenInformation: (/** @type {[number, number, Uint8Array, number, Out]} */ ...[level, what, bytes, , length]) => {
      if (what !== 25) throw new Error('not how far it is trusted');
      // The label: where its number starts, then the number itself, of one part, by the authority 16.
      bytes.set([1, 1, 0, 0, 0, 0, 0, 16], 16);
      new DataView(bytes.buffer).setUint32(24, level, true);
      length[0] = 28;
      return level !== 0;
    },
    CloseHandle: () => {
      world.open -= 1;
      return true;
    },
    CreateWindowExW: (/** @type {unknown[]} */ ...args) => (args[8] === -3 ? 500 : 0),
    RegisterRawInputDevices: (/** @type {Uint8Array} */ bytes, /** @type {number} */ count, /** @type {number} */ size) => {
      const fields = new DataView(bytes.buffer);
      world.asked = [...Array(count).keys()].map((at) => ({ page: fields.getUint16(at * size, true), usage: fields.getUint16(at * size + 2, true), flags: fields.getUint32(at * size + 4, true), window: Number(fields.getBigInt64(at * size + 8, true)) }));
      return hasInput;
    },
    PeekMessageW: (/** @type {Uint8Array} */ message) => {
      const next = world.queue.shift();
      if (!next) return false;
      read = next;
      const fields = new DataView(message.buffer);
      fields.setUint32(8, WM_INPUT, true);
      fields.setBigInt64(24, 99n, true);
      return true;
    },
    GetRawInputData: (/** @type {[bigint, number, Uint8Array, Out, number]} */ ...[input, , bytes, size]) => {
      if (input !== 99n) throw new Error('not what was told of');
      const raw = RAW.get(read.type);
      if (!raw || (size[0] ?? 0) < raw.bytes) return FAILED;
      const fields = new DataView(bytes.buffer);
      fields.setUint32(0, read.type, true);
      fields.setUint32(raw.mark, read.mark, true);
      return raw.bytes;
    },
    DispatchMessageW: () => {
      world.dispatched += 1;
      return 0;
    },
  };
  return { koffi: koffiOver(calls), calls, world, happens };
}

module.exports = { fakeWin32, koffiOver };
