// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What of an X server the hands use besides its windows (testing/fake-x11.js):
// a keyboard of a few keys, a mouse, and the events that all who touch either
// of them make, which come to whoever asked for them.
const { fakeX11 } = require('./fake-x11');

/** @typedef {{ x: number, y: number }} Point */
/**
 * What the caller has room for, filled in.
 * @typedef {number[]} Out
 */
/** @typedef {{ kind: number, opcode: number, type: number }} XEvent */
/** @typedef {[display: string, window: number, root: Out, child: Out, x: Out, y: Out, inX: Out, inY: Out, mask: Out]} PointerArgs */
/** @typedef {[display: string, to: number, propagate: number, mask: number, bytes: Uint8Array]} SendArgs */
/** @typedef {Partial<Parameters<typeof fakeX11>[0]>} Server */
/** @typedef {{ keyboard?: Record<number, string>, hasInput?: boolean, hasMapping?: boolean, hasFixes?: boolean, buttons?: number[] }} Has */

const OPCODE = 131;
/** The events of a window that has the keys, or has them no more: also when something takes them all for a moment. */
const [FOCUS_IN, FOCUS_OUT] = [9, 10];
/** The event of a window that is gone. */
const GONE = 17;
/** The event of a clipboard that has a new owner. */
const NEW_CLIPBOARD = 87;
/** The places of a key: alone and with Shift, in each layout. */
const PLACES = [0, 1, 2, 3];
/** @param {string} letter */
const codeOf = (letter) => letter.codePointAt(0) ?? 0;
/** What X11 calls a letter: as in src/main/hands/x11-keyboard.ts. @param {string} letter */
const keysym = (letter) => (codeOf(letter) < 0x100 ? codeOf(letter) : 0x01000000 | codeOf(letter));
/** @param {bigint} sym */
const letterOf = (sym) => (sym ? String.fromCodePoint(Number(sym) & 0xffffff) : '');
/** Keys 8 to 16: what each writes alone and with Shift, in the first layout and in the second. Those without anything are free. */
const KEYBOARD = { 8: '', 9: 'aAèÈ', 10: 'bB<>', 11: '1!1!', 12: '', 13: '', 14: '  ', 15: 'èéaA', 16: '' };
/** The keys that write nothing, by what X11 calls them, each with its number there. @type {Record<string, bigint>} */
const NAMED = { Shift_L: 0xffe1n, Control_L: 0xffe3n, Alt_L: 0xffe9n, Return: 0xff0dn, Next: 0xff56n };
/** Where they are; the last is in the first layout alone. @type {[number, string, string | null][]} */
const NAMED_KEYS = [
  [17, 'Shift_L', 'Shift_L'],
  [18, 'Control_L', 'Control_L'],
  [19, 'Alt_L', 'Alt_L'],
  [20, 'Return', null],
];
/** @param {string | null} name */
const numberOf = (name) => (name === null ? 0n : (NAMED[name] ?? 0n));
/** What a key has in each of its places. @param {string} letters */
const placesOf = (letters) => PLACES.map((at) => (letters[at] ? BigInt(keysym(letters[at] ?? '')) : 0n));

/** @param {Server & Has} [options] */
function fakeX11Hands({ root = {}, windows = {}, focus: focused, keyboard = KEYBOARD, hasInput = true, hasMapping = true, hasFixes = true, buttons = [1, 2, 3, 4, 5] } = {}) {
  /** @type {Map<number, bigint[]>} */
  const keys = new Map();
  /** The user chooses another keyboard, which has these keys. @param {Record<number, string>} more */
  const choose = (more) => {
    for (const [code, letters] of Object.entries(more)) keys.set(Number(code), placesOf(letters));
  };
  choose(keyboard);
  for (const [code, first, second] of NAMED_KEYS) keys.set(code, [numberOf(first), 0n, numberOf(second), 0n]);
  const world = {
    /** @type {string[]} */
    log: [],
    mask: 0,
    pointer: { x: 0, y: 0 },
    buttons,
    /** After how many of the things in the log it was asked which button is which. @type {number[]} */
    asks: [],
    /** Something has every key for itself. */
    isTaken: false,
    grabs: 0,
    /** How often it was tried whether something has, and the windows whose keys are listened for. */
    tries: 0,
    watched: /** @type {number[]} */ ([]),
    /** What has happened and was not read yet, and what the server holds back. */
    queue: /** @type {XEvent[]} */ ([]),
    held: /** @type {XEvent[]} */ ([]),
    isHolding: false,
    typed: '',
    isShifted: false,
    isCtrl: false,
    sent: { to: 0, mask: 0, bytes: /** @type {Uint8Array} */ (new Uint8Array()) },
    masks: { mask: /** @type {Uint8Array} */ (new Uint8Array()) },
    /** Which window asked to be told of which selection. @type {unknown[]} */
    selection: [],
    /** What happens right after a try. */
    afterTry: () => {},
  };
  /** Somebody touches something, whoever it is. @param {number} type */
  const happens = (type) => {
    (world.isHolding ? world.held : world.queue).push({ kind: 35, opcode: OPCODE, type });
  };
  const letGo = () => {
    world.isHolding = false;
    world.queue.push(...world.held.splice(0));
  };
  /** @param {number} kind */
  const focus = (kind) => {
    if (world.watched.length) world.queue.push({ kind, opcode: 0, type: 0 });
  };
  /** Something takes every key for itself, or gives them back. @param {boolean} isTaken */
  const take = (isTaken) => {
    world.isTaken = isTaken;
    focus(isTaken ? FOCUS_OUT : FOCUS_IN);
  };
  /** The windows that are listened to are gone, and nobody listens any more: the next to come may have the same numbers. */
  const close = () => {
    focus(FOCUS_OUT);
    focus(GONE);
    world.watched = [];
  };
  /** Somebody copies something. */
  const copy = () => {
    world.queue.push({ kind: NEW_CLIPBOARD, opcode: 0, type: 0 });
  };
  /** From the first to the last, those that are not there too. */
  const allKeys = () => {
    const [first, last] = [Math.min(...keys.keys()), Math.max(...keys.keys())];
    return [...Array(last - first + 1).keys()].flatMap((at) => keys.get(first + at) ?? placesOf(''));
  };
  /** @param {number} code */
  const pressed = (code) => {
    const places = keys.get(code) ?? [];
    const name = Object.keys(NAMED).find((each) => NAMED[each] === places[0]);
    return { name, letter: letterOf(places[((world.mask >> 13) & 1) * 2 + (world.isShifted ? 1 : 0)] ?? 0n) };
  };
  const { koffi, calls, atomsOf } = fakeX11(
    { root, windows, ...(focused === undefined ? {} : { focus: focused }) },
    {
      XSync: () => 1,
      XPending: () => world.queue.length,
      XNextEvent: (/** @type {string} */ _display, /** @type {Uint8Array} */ bytes) => {
        const { kind, opcode, type } = world.queue.shift() ?? { kind: 0, opcode: 0, type: 0 };
        const fields = new DataView(bytes.buffer);
        fields.setInt32(0, kind, true);
        fields.setInt32(32, opcode, true);
        fields.setInt32(36, type, true);
      },
      XSendEvent: (/** @type {SendArgs} */ ...[, to, , mask, bytes]) => {
        world.sent = { to, mask, bytes };
      },
      XQueryPointer: (/** @type {PointerArgs} */ ...[, , , , x, y, , , mask]) => {
        [x[0], y[0], mask[0]] = [world.pointer.x, world.pointer.y, world.mask];
        return 1;
      },
      XGetPointerMapping: (/** @type {string} */ _display, /** @type {Uint8Array} */ map) => {
        world.asks.push(world.log.length);
        map.set(world.buttons);
        return world.buttons.length;
      },
      XSelectInput: (/** @type {string} */ _display, /** @type {number} */ window, /** @type {number} */ mask) => {
        world.watched = [...world.watched.filter((each) => each !== window), ...(mask ? [window] : [])];
        return 1;
      },
      XGrabKeyboard: () => {
        world.tries += 1;
        if (world.isTaken) return 1;
        world.grabs += 1;
        focus(FOCUS_OUT);
        return 0;
      },
      XUngrabKeyboard: () => {
        world.grabs -= 1;
        focus(FOCUS_IN);
        world.afterTry();
        return 1;
      },
      XQueryExtension: (/** @type {string} */ _display, /** @type {string} */ name, /** @type {Out} */ opcode) => {
        opcode[0] = OPCODE;
        return hasInput && name === 'XInputExtension' ? 1 : 0;
      },
      XStringToKeysym: (/** @type {string} */ name) => NAMED[name],
      XTestFakeMotionEvent: (/** @type {string} */ _display, /** @type {number} */ _screen, /** @type {number} */ x, /** @type {number} */ y) => {
        world.pointer = { x, y };
        world.log.push(`to ${x},${y}`);
        happens(17);
      },
      XTestFakeButtonEvent: (/** @type {string} */ _display, /** @type {number} */ button, /** @type {number} */ down) => {
        world.log.push(`button ${button} ${down ? 'down' : 'up'}`);
        happens(down ? 15 : 16);
      },
      XTestFakeKeyEvent: (/** @type {string} */ _display, /** @type {number} */ code, /** @type {number} */ down) => {
        const { name, letter } = pressed(code);
        if (name || world.isCtrl) world.log.push(`${name ?? letter} ${down ? 'down' : 'up'}`);
        else if (down) world.typed += letter;
        if (name === 'Shift_L') world.isShifted = Boolean(down);
        if (name === 'Control_L') world.isCtrl = Boolean(down);
        happens(down ? 13 : 14);
      },
      XIQueryVersion: () => 0,
      XISelectEvents: (/** @type {string} */ _display, /** @type {number} */ _window, /** @type {{ mask: Uint8Array }} */ masks) => {
        world.masks = masks;
        return 0;
      },
      XFixesQueryExtension: (/** @type {string} */ _display, /** @type {Out} */ event) => {
        event[0] = NEW_CLIPBOARD;
        return hasFixes ? 1 : 0;
      },
      XFixesSelectSelectionInput: (/** @type {unknown[]} */ ...asked) => {
        world.selection = asked.slice(1);
      },
      XDisplayKeycodes: (/** @type {string} */ _display, /** @type {Out} */ first, /** @type {Out} */ last) => {
        [first[0], last[0]] = [Math.min(...keys.keys()), Math.max(...keys.keys())];
        return 1;
      },
      XGetKeyboardMapping: (/** @type {string} */ _display, /** @type {number} */ _first, /** @type {number} */ _count, /** @type {Out} */ each) => {
        each[0] = PLACES.length;
        return hasMapping ? { bytes: allKeys() } : null;
      },
      XChangeKeyboardMapping: (/** @type {string} */ _display, /** @type {number} */ code, /** @type {number} */ _each, /** @type {BigUint64Array} */ syms) => {
        const [alone = 0n, shifted = 0n] = syms;
        world.log.push(`key ${code} ${letterOf(alone) || 'free'}`);
        keys.set(code, [alone, shifted, alone, shifted]);
        return 1;
      },
    },
  );
  return { koffi, calls, world, happens, letGo, choose, copy, take, close, atomsOf };
}

module.exports = { fakeX11Hands, OPCODE };
