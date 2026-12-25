// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on X11: XTEST makes the events, XInput2 tells of every one there is.
// Nobody else is told apart by their device, as a remote control types through
// XTEST too: what was not made here is somebody else's. It is for a process of
// its own (src/workers/screen-hands.ts): Xlib ends the one it runs in when its
// server goes, and what is down stays down when the program that pressed it dies.

import type { KoffiFunc } from 'koffi';
import type { Point } from '../screen/coordinates';
import type { NativeCalls } from '../screen/window-reader';
import { written, X11Screen, type Id, type Pointer } from '../screen/x11-windows';
import type { Button, NativeHands, Target } from './native';
import { X11Keyboard } from './x11-keyboard';

const POINTER = 'void *';
/** An event of Xlib's, on 64 bits: 24 longs. */
const EVENT_BYTES = 192;
const GENERIC_EVENT = 35;
const CLIENT_MESSAGE = 33;
const TO_THE_WINDOW_MANAGER = 0x180000;
/** What a pager asks is done; what a program asks for itself may only blink. */
const AS_A_PAGER = 2n;

/** The raw events of XInput2 that tell of somebody. */
const RAW = { keyDown: 13, keyUp: 14, buttonDown: 15, buttonUp: 16, motion: 17, touch: 22 } as const;
const EVERY_RAW: readonly number[] = Object.values(RAW);
/** One of ours that has not come by then never does. A window manager that holds a click back may take a while on a computer that is busy. */
const LATEST_MS = 8000;
const ALL_MASTERS = 1;

const BUTTONS: Record<Button, number> = { left: 1, right: 3 };
const WHEEL = { up: 4, down: 5 };
/** Shift, Ctrl, Alt, the key with the logo, AltGr, and the buttons of the mouse; not Num Lock (Mod2). */
const HELD = 0x1 | 0x4 | 0x8 | 0x40 | 0x80 | 0x1f00;
const CAPS = 0x2;
/** Which of the user's layouts is in use, in the same number. */
const layoutIn = (mask: number): number => mask >> 13 & 3;

const KEYSYMS: Readonly<Record<string, string>> = {
  main: 'Control_L', shift: 'Shift_L', alt: 'Alt_L', enter: 'Return', tab: 'Tab', escape: 'Escape', backspace: 'BackSpace', delete: 'Delete', space: 'space',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next',
};
const MODIFIERS = ['Shift_L', 'Control_L', 'Alt_L'];

const READY_MS = 120;

interface X11HandsOptions {
  /** The keys that hands which are gone had lent to letters. */
  lent?: readonly number[];
  /** What a program says it is for (desktop-entries.ts). */
  categoriesOf?: (app: string) => readonly string[];
}

type Out = number[];
interface Calls {
  sync: KoffiFunc<(display: Pointer, discard: number) => number>;
  pending: KoffiFunc<(display: Pointer) => number>;
  next: KoffiFunc<(display: Pointer, event: Uint8Array) => number>;
  send: KoffiFunc<(...args: [display: Pointer, window: Id, propagate: number, mask: number, event: Uint8Array]) => number>;
  atom: KoffiFunc<(display: Pointer, name: string, onlyIfExists: number) => Id>;
  queryPointer: KoffiFunc<(...args: [display: Pointer, window: Id, root: Id[], child: Id[], rootX: Out, rootY: Out, x: Out, y: Out, mask: Out]) => number>;
  queryExtension: KoffiFunc<(...args: [display: Pointer, name: string, opcode: Out, event: Out, error: Out]) => number>;
  toKeysym: KoffiFunc<(name: string) => Id>;
  toKeycode: KoffiFunc<(display: Pointer, keysym: Id) => number>;
  fakeMotion: KoffiFunc<(...args: [display: Pointer, screen: number, x: number, y: number, delay: number]) => number>;
  fakeButton: KoffiFunc<(...args: [display: Pointer, button: number, down: number, delay: number]) => number>;
  fakeKey: KoffiFunc<(...args: [display: Pointer, keycode: number, down: number, delay: number]) => number>;
  inputVersion: KoffiFunc<(display: Pointer, major: Out, minor: Out) => number>;
  selectEvents: KoffiFunc<(...args: [display: Pointer, window: Id, masks: { deviceid: number; mask_len: number; mask: Uint8Array }, count: number]) => number>;
}

function callsOf(koffi: NativeCalls): Calls {
  const [x11, test, input] = [koffi.load('libX11.so.6'), koffi.load('libXtst.so.6'), koffi.load('libXi.so.6')];
  const out = (type: string) => koffi.out(koffi.pointer(type));
  const inout = (type: string) => koffi.inout(koffi.pointer(type));
  const mask = koffi.struct('XIEventMask', { deviceid: 'int', mask_len: 'int', mask: 'uint8 *' });
  return {
    sync: x11.func('XSync', 'int', [POINTER, 'int']),
    pending: x11.func('XPending', 'int', [POINTER]),
    next: x11.func('XNextEvent', 'int', [POINTER, out('uint8')]),
    send: x11.func('XSendEvent', 'int', [POINTER, 'ulong', 'int', 'long', 'uint8 *']),
    atom: x11.func('XInternAtom', 'ulong', [POINTER, 'str', 'int']),
    queryPointer: x11.func('XQueryPointer', 'int', [POINTER, 'ulong', out('ulong'), out('ulong'), out('int'), out('int'), out('int'), out('int'), out('uint')]),
    queryExtension: x11.func('XQueryExtension', 'int', [POINTER, 'str', out('int'), out('int'), out('int')]),
    toKeysym: x11.func('XStringToKeysym', 'ulong', ['str']),
    toKeycode: x11.func('XKeysymToKeycode', 'uint8', [POINTER, 'ulong']),
    fakeMotion: test.func('XTestFakeMotionEvent', 'int', [POINTER, 'int', 'int', 'int', 'ulong']),
    fakeButton: test.func('XTestFakeButtonEvent', 'int', [POINTER, 'uint', 'int', 'ulong']),
    fakeKey: test.func('XTestFakeKeyEvent', 'int', [POINTER, 'uint', 'int', 'ulong']),
    inputVersion: input.func('XIQueryVersion', 'int', [POINTER, inout('int'), inout('int')]),
    selectEvents: input.func('XISelectEvents', 'int', [POINTER, 'ulong', koffi.pointer(mask), 'int']),
  };
}

export class X11Hands implements NativeHands {
  readonly lettersAtOnce: number;
  readonly readyMs = READY_MS;
  private readonly keyboard: X11Keyboard;
  private readonly screen: X11Screen;
  private readonly calls: Calls;
  private readonly inputOpcode: number;
  private readonly categoriesOf: (app: string) => readonly string[];
  /** What was made here and has not come back yet, with until when it may. */
  private made: { type: number; until: number }[] = [];

  constructor(koffi: NativeCalls, { lent = [], categoriesOf = () => [] }: X11HandsOptions = {}) {
    this.categoriesOf = categoriesOf;
    this.screen = new X11Screen(koffi);
    this.calls = callsOf(koffi);
    this.inputOpcode = this.listen();
    this.keyboard = new X11Keyboard(koffi, this.screen.display, lent);
    this.lettersAtOnce = this.keyboard.lends.length;
  }

  get lends(): readonly number[] {
    return this.keyboard.lends;
  }

  under(at: Point): Target | null {
    return this.told(this.screen.under(at));
  }

  front(): Target | null {
    return this.told(this.screen.front());
  }

  raise(id: string): void {
    const { display, root } = this.screen;
    const event = new Uint8Array(EVENT_BYTES);
    const fields = new DataView(event.buffer);
    fields.setInt32(0, CLIENT_MESSAGE, true);
    fields.setBigUint64(32, BigInt(id), true);
    fields.setBigUint64(40, BigInt(this.calls.atom(display, '_NET_ACTIVE_WINDOW', 0)), true);
    fields.setInt32(48, 32, true);
    fields.setBigUint64(56, AS_A_PAGER, true);
    this.calls.send(display, root, 0, TO_THE_WINDOW_MANAGER, event);
    this.calls.sync(display, 0);
  }

  touches(): number {
    const { calls, screen: { display } } = this;
    const event = new Uint8Array(EVENT_BYTES);
    let theirs = 0;
    calls.sync(display, 0);
    while (calls.pending(display) > 0) {
      calls.next(display, event);
      const type = this.inputOf(event);
      if (type !== null && !this.isOurs(type)) theirs += 1;
    }
    return theirs;
  }

  isLate(): boolean {
    this.made = this.made.filter(({ until }) => performance.now() < until);
    return this.made.length > 0;
  }

  held(): 'nothing' | 'something' | 'caps' {
    const mask = this.mask();
    if (mask & HELD) return 'something';
    return mask & CAPS ? 'caps' : 'nothing';
  }

  moveTo({ x, y }: Point): void {
    this.makes(RAW.motion);
    this.calls.fakeMotion(this.screen.display, -1, Math.round(x), Math.round(y), 0);
  }

  press(button: Button, down: boolean): void {
    this.button(BUTTONS[button], down);
  }

  turn(down: boolean): void {
    for (const isDown of [true, false]) this.button(down ? WHEEL.down : WHEEL.up, isDown);
  }

  key(name: string, down: boolean): void {
    this.tap(this.keycodeOf(KEYSYMS[name] ?? name), down);
  }

  ready(letters: ReadonlySet<string>): boolean {
    const isNew = this.keyboard.ready(letters, layoutIn(this.mask()));
    this.calls.sync(this.screen.display, 0);
    return isNew;
  }

  letter(letter: string): void {
    const { code, shift } = this.keyboard.keyOf(letter);
    if (shift) this.key('shift', true);
    for (const down of [true, false]) this.tap(code, down);
    if (shift) this.key('shift', false);
  }

  letGoOfAll(): void {
    for (const button of Object.values(BUTTONS)) this.button(button, false);
    for (const name of MODIFIERS) this.tap(this.keycodeOf(name), false);
    this.keyboard.giveBack();
    this.calls.sync(this.screen.display, 0);
  }

  private told(target: Target | null): Target | null {
    if (!target) return null;
    const categories = this.categoriesOf(target.app);
    return categories.length ? { ...target, categories } : target;
  }

  private mask(): number {
    const mask: Out = [0];
    this.calls.queryPointer(this.screen.display, this.screen.root, [0], [0], [0], [0], [0], [0], mask);
    return written(mask);
  }

  private makes(type: number): void {
    this.made.push({ type, until: performance.now() + LATEST_MS });
  }

  /** Whether an event of this type is one that was made here, each counted once. */
  private isOurs(type: number): boolean {
    const at = this.isLate() ? this.made.findIndex(made => made.type === type) : -1;
    if (at >= 0) this.made.splice(at, 1);
    return at >= 0;
  }

  private button(button: number, down: boolean): void {
    this.makes(down ? RAW.buttonDown : RAW.buttonUp);
    this.calls.fakeButton(this.screen.display, button, down ? 1 : 0, 0);
  }

  private tap(keycode: number, down: boolean): void {
    this.makes(down ? RAW.keyDown : RAW.keyUp);
    this.calls.fakeKey(this.screen.display, keycode, down ? 1 : 0, 0);
  }

  private keycodeOf(name: string): number {
    const { calls, screen: { display } } = this;
    const keycode = calls.toKeycode(display, calls.toKeysym(name));
    if (!keycode) throw new Error(`This keyboard has no key for ${name}`);
    return keycode;
  }

  /** Asks for every raw event there is, also while a program holds the mouse or the keyboard (XInput 2.1 and later). */
  private listen(): number {
    const { calls, screen: { display, root } } = this;
    const opcode: Out = [0];
    if (!calls.queryExtension(display, 'XInputExtension', opcode, [0], [0])) throw new Error('X11 has no XInput here');
    calls.inputVersion(display, [2], [2]);
    const mask = new Uint8Array(Uint32Array.of(EVERY_RAW.reduce((bits, type) => bits | 1 << type, 0)).buffer);
    calls.selectEvents(display, root, { deviceid: ALL_MASTERS, mask_len: mask.length, mask }, 1);
    calls.sync(display, 0);
    return written(opcode);
  }

  /** The type of a raw event; null for what is none. */
  private inputOf(event: Uint8Array): number | null {
    const fields = new DataView(event.buffer);
    const type = fields.getInt32(36, true);
    return fields.getInt32(0, true) === GENERIC_EVENT && fields.getInt32(32, true) === this.inputOpcode && EVERY_RAW.includes(type) ? type : null;
  }
}
