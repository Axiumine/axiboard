// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What of an X server the hands use besides its windows (testing/fake-x11.js):
// a keyboard of a few keys, a mouse, and the events that all who touch either
// of them make, which come to whoever asked for them.
const { fakeX11 } = require('./fake-x11');

const OPCODE = 131;
const WIDE = 4;
/** What X11 calls a letter: as in src/main/hands/x11-keyboard.ts. */
const keysym = letter => (letter.codePointAt(0) < 0x100 ? letter.codePointAt(0) : 0x01000000 | letter.codePointAt(0));
const letterOf = sym => (sym ? String.fromCodePoint(Number(sym) & 0xffffff) : '');
/** Keys 8 to 16: what each writes alone and with Shift, in the first layout and in the second. Those without anything are free. */
const KEYBOARD = { 8: '', 9: 'aAèÈ', 10: 'bB<>', 11: '1!1!', 12: '', 13: '', 14: '  ', 15: 'èéaA', 16: '' };
const NAMED = { Shift_L: 50, Control_L: 37, Alt_L: 64, Return: 36, s: 39 };

function fakeX11Hands({ root = {}, windows = {}, keyboard = KEYBOARD, hasInput = true, hasMapping = true } = {}) {
  const keys = new Map(Object.entries(keyboard).map(([code, letters]) => [Number(code), Array.from({ length: WIDE }, (_none, at) => (letters[at] ? BigInt(keysym(letters[at])) : 0n))]));
  const world = {
    log: [], queue: [], mask: 0,
    /** Events of ours that the server holds back. */
    isHolding: false, held: [], typed: '', sent: null, masks: null, isShifted: false,
  };
  const event = type => ({ kind: 35, opcode: OPCODE, type });
  /** Somebody touches something, whoever it is. */
  const happens = (type) => { (world.isHolding ? world.held : world.queue).push(event(type)); };
  const letGo = () => { world.isHolding = false; world.queue.push(...world.held.splice(0)); };
  const codes = [...keys.keys()];
  const { koffi, calls } = fakeX11({ root, windows }, {
    XSync: () => 1,
    XPending: () => world.queue.length,
    XNextEvent: (_display, bytes) => {
      const { kind, opcode, type } = world.queue.shift();
      const fields = new DataView(bytes.buffer);
      for (const [at, value] of [[0, kind], [32, opcode], [36, type]]) fields.setInt32(at, value, true);
    },
    XSendEvent: (...[, to, , mask, bytes]) => { world.sent = { to, mask, bytes }; },
    XQueryPointer: (...args) => { args.at(-1)[0] = world.mask; return 1; },
    XQueryExtension: (_display, name, opcode) => { opcode[0] = OPCODE; return hasInput && name === 'XInputExtension' ? 1 : 0; },
    XStringToKeysym: name => name,
    XKeysymToKeycode: (_display, name) => NAMED[name] ?? 0,
    XTestFakeMotionEvent: (_display, _screen, x, y) => { world.log.push(`to ${x},${y}`); happens(17); },
    XTestFakeButtonEvent: (_display, button, down) => { world.log.push(`button ${button} ${down ? 'down' : 'up'}`); happens(down ? 15 : 16); },
    XTestFakeKeyEvent: (_display, code, down) => {
      const name = Object.keys(NAMED).find(each => NAMED[each] === code);
      if (name) world.log.push(`${name} ${down ? 'down' : 'up'}`);
      if (name === 'Shift_L') world.isShifted = Boolean(down);
      else if (!name && down) world.typed += letterOf(keys.get(code)[(world.mask >> 13 & 1) * 2 + (world.isShifted ? 1 : 0)]);
      happens(down ? 13 : 14);
    },
    XIQueryVersion: () => 0,
    XISelectEvents: (_display, _window, masks) => { world.masks = masks; return 0; },
    XDisplayKeycodes: (_display, first, last) => { [first[0], last[0]] = [codes.at(0), codes.at(-1)]; return 1; },
    XGetKeyboardMapping: (_display, _first, _count, each) => { each[0] = WIDE; return hasMapping ? { bytes: [...keys.values()].flat() } : null; },
    XChangeKeyboardMapping: (_display, code, _each, syms) => { world.log.push(`key ${code} ${letterOf(syms[0]) || 'free'}`); keys.set(code, [syms[0], syms[1], syms[0], syms[1]]); return 1; },
  });
  /** The user chooses another keyboard, which has these keys. */
  const choose = (more) => { for (const [code, letters] of Object.entries(more)) keys.set(Number(code), Array.from({ length: WIDE }, (_none, at) => (letters[at] ? BigInt(keysym(letters[at])) : 0n))); };
  return { koffi, calls, world, happens, letGo, choose };
}

module.exports = { fakeX11Hands, OPCODE };
