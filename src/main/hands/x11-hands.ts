// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on X11: XTEST makes the events, XInput2 tells of every one there is.
// Nobody else is told apart by their device, as a remote control types through
// XTEST too: what was not made here is somebody else's. It is for a process of
// its own (src/workers/screen-hands.ts): Xlib ends the one it runs in when its
// server goes, and what is down stays down when the program that pressed it dies.

import type { KoffiFunc } from 'koffi';
import { keysOf } from '../../common/unknown-values';
import type { Point } from '../screen/coordinates';
import type { NativeCalls } from '../screen/window-reader';
import { written, X11Screen, type Id, type Pointer } from '../screen/x11-windows';
import type { Button, Lent, NativeHands, Target } from './native';
import { tryAll } from './try-all';
import { X11Clipboard } from './x11-clipboard';
import { X11Grab } from './x11-grab';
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

/** As the programs are told of them: which button of the mouse makes which, the user may have changed. */
const BUTTONS: Record<Button, number> = { left: 1, right: 3 };
const MOST_BUTTONS = 32;
const WHEEL = { up: 4, down: 5 };
/** Shift, Ctrl, Alt, the key with the logo, AltGr, and the buttons of the mouse; not Num Lock (Mod2). */
const HELD = 0x1 | 0x4 | 0x8 | 0x40 | 0x80 | 0x1f00;
const CAPS = 0x2;
/** Which of the user's layouts is in use, in the same number. */
const layoutIn = (mask: number): number => (mask >> 13) & 3;

const KEYSYMS: Readonly<Record<string, string>> = {
  main: 'Control_L',
  shift: 'Shift_L',
  alt: 'Alt_L',
  enter: 'Return',
  tab: 'Tab',
  escape: 'Escape',
  backspace: 'BackSpace',
  delete: 'Delete',
  space: 'space',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'Prior',
  pagedown: 'Next',
};
const MODIFIERS = ['shift', 'main', 'alt'];

const READY_MS = 120;

export interface X11HandsOptions {
  /** Told of the keys it lends to letters. */
  lends?: (lent: readonly Lent[]) => void;
  /** What a program says it is for (desktop-entries.ts). */
  categoriesOf?: (app: string) => readonly string[];
  /** Whether an input method would take what is typed (x11-composing.ts). */
  isComposing?: () => Promise<boolean>;
  /** The processes of Axiboard: what lies over all else and is of theirs is no menu. */
  ours?: readonly number[];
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
  buttons: KoffiFunc<(display: Pointer, buttons: Uint8Array, count: number) => number>;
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
  const mask = koffi.struct({ deviceid: 'int', mask_len: 'int', mask: 'uint8 *' });
  return {
    sync: x11.func('XSync', 'int', [POINTER, 'int']),
    pending: x11.func('XPending', 'int', [POINTER]),
    next: x11.func('XNextEvent', 'int', [POINTER, out('uint8')]),
    send: x11.func('XSendEvent', 'int', [POINTER, 'ulong', 'int', 'long', 'uint8 *']),
    atom: x11.func('XInternAtom', 'ulong', [POINTER, 'str', 'int']),
    queryPointer: x11.func('XQueryPointer', 'int', [POINTER, 'ulong', out('ulong'), out('ulong'), out('int'), out('int'), out('int'), out('int'), out('uint')]),
    queryExtension: x11.func('XQueryExtension', 'int', [POINTER, 'str', out('int'), out('int'), out('int')]),
    toKeysym: x11.func('XStringToKeysym', 'ulong', ['str']),
    buttons: x11.func('XGetPointerMapping', 'int', [POINTER, out('uint8'), 'int']),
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
  readonly isComposing: () => Promise<boolean>;
  private readonly keyboard: X11Keyboard;
  private readonly screen: X11Screen;
  private readonly calls: Calls;
  private readonly inputOpcode: number;
  private readonly categoriesOf: (app: string) => readonly string[];
  private readonly clipboard: X11Clipboard;
  private readonly grab: X11Grab;
  private readonly ours: readonly number[];
  /** How much somebody else did that nobody asked about yet. */
  private theirs = 0;
  /** What was made here and has not come back yet, with until when it may. */
  private made: { type: number; until: number }[] = [];
  /** The keys that are down, by the code they went down with: the user may change keyboard meanwhile. */
  private readonly down = new Map<string, number>();
  private readonly buttons = new Set<Button>();

  constructor(koffi: NativeCalls, { lends = () => {}, categoriesOf = () => [], isComposing = () => Promise.resolve(false), ours = [] }: X11HandsOptions = {}) {
    this.categoriesOf = categoriesOf;
    this.isComposing = isComposing;
    this.ours = ours;
    this.screen = new X11Screen(koffi);
    this.calls = callsOf(koffi);
    this.inputOpcode = this.listen();
    const { display, root } = this.screen;
    this.clipboard = new X11Clipboard(koffi, { display, root, clipboard: this.calls.atom(display, 'CLIPBOARD', 0) });
    this.grab = new X11Grab(koffi, { display, root });
    this.keyboard = new X11Keyboard(koffi, display, lends);
    this.lettersAtOnce = this.keyboard.size;
  }

  under(at: Point): Target | null {
    return this.told(this.screen.under(at));
  }

  /** While a menu is open it has every key, whichever window has the focus. */
  front(): Target | null {
    const { grab, ours, screen } = this;
    return this.told(
      grab.isTaken(screen.focused(), () => {
        this.read();
      })
        ? screen.menu(ours)
        : screen.front(),
    );
  }

  pointer(): Point {
    return this.look().at;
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
    this.read();
    const { theirs } = this;
    this.theirs = 0;
    return theirs;
  }

  copies(): number | null {
    this.read();
    return this.clipboard.count;
  }

  isLate(): boolean {
    this.made = this.made.filter(({ until }) => performance.now() < until);
    return this.made.length > 0;
  }

  isHolding(): boolean {
    return this.down.size > 0 || this.buttons.size > 0;
  }

  held(): 'nothing' | 'something' | 'caps' {
    const { mask } = this.look();
    if (mask & HELD) return 'something';
    return mask & CAPS ? 'caps' : 'nothing';
  }

  moveTo({ x, y }: Point): void {
    this.makes(RAW.motion);
    this.calls.fakeMotion(this.screen.display, -1, Math.round(x), Math.round(y), 0);
  }

  press(button: Button, down: boolean, at?: Point): void {
    this.button(BUTTONS[button], [down], at);
    this.buttons[down ? 'add' : 'delete'](button);
  }

  turn(down: boolean, at?: Point): void {
    this.button(down ? WHEEL.down : WHEEL.up, [true, false], at);
  }

  key(name: string, down: boolean): void {
    const code = (down ? undefined : this.down.get(name)) ?? this.keycodeOf(name);
    if (down) this.down.set(name, code);
    else this.down.delete(name);
    this.tap(code, down);
  }

  ready(letters: ReadonlySet<string>): boolean {
    const isNew = this.keyboard.ready(letters, layoutIn(this.look().mask));
    this.calls.sync(this.screen.display, 0);
    return isNew;
  }

  letter(letter: string): void {
    const { code, shift } = this.keyboard.keyOf(letter);
    if (shift) this.key('shift', true);
    for (const down of [true, false]) this.tap(code, down);
    if (shift) this.key('shift', false);
  }

  letGoOfAll(lent: readonly Lent[] = this.keyboard.lent): boolean {
    tryAll([
      ...keysOf(BUTTONS).map((button) => () => {
        this.press(button, false);
      }),
      ...[...this.down.keys(), ...MODIFIERS].map((name) => () => {
        this.key(name, false);
      }),
      ...lent.map(({ code }) => () => {
        this.tap(code, false);
      }),
      () => {
        this.keyboard.takeBack(lent);
      },
    ]);
    this.calls.sync(this.screen.display, 0);
    return true;
  }

  private told(target: Target | null): Target | null {
    if (!target) return null;
    const categories = this.categoriesOf(target.app);
    return categories.length ? { ...target, categories } : target;
  }

  /** All that has happened by now. */
  private read(): void {
    const {
      calls,
      screen: { display },
    } = this;
    const event = new Uint8Array(EVENT_BYTES);
    calls.sync(display, 0);
    while (calls.pending(display) > 0) {
      calls.next(display, event);
      const type = this.inputOf(event);
      if (type !== null && !this.isOurs(type)) this.theirs += 1;
      const kind = new DataView(event.buffer).getInt32(0, true);
      this.clipboard.happened(kind);
      this.grab.happened(kind);
    }
  }

  /** Where the mouse is, and what is held. */
  private look(): { at: Point; mask: number } {
    const [x, y, mask]: [Out, Out, Out] = [[0], [0], [0]];
    this.calls.queryPointer(this.screen.display, this.screen.root, [0], [0], x, y, [0], [0], mask);
    return { at: { x: written(x), y: written(y) }, mask: written(mask) };
  }

  private makes(type: number): void {
    this.made.push({ type, until: performance.now() + LATEST_MS });
  }

  /** Whether an event of this type is one that was made here, each counted once. */
  private isOurs(type: number): boolean {
    const at = this.isLate() ? this.made.findIndex((made) => made.type === type) : -1;
    if (at >= 0) this.made.splice(at, 1);
    return at >= 0;
  }

  /** The way there and what is pressed leave together, with nothing waited for in between: whoever moves the mouse has next to no time to come between them. */
  private button(meant: number, downs: readonly boolean[], at?: Point): void {
    const {
      calls,
      screen: { display },
    } = this;
    const buttons = new Uint8Array(MOST_BUTTONS);
    calls.buttons(display, buttons, MOST_BUTTONS);
    const button = buttons.indexOf(meant) + 1;
    if (!button) throw new Error('This mouse has no such button');
    if (at) this.moveTo(at);
    for (const down of downs) {
      this.makes(down ? RAW.buttonDown : RAW.buttonUp);
      calls.fakeButton(display, button, down ? 1 : 0, 0);
    }
    calls.sync(display, 0);
  }

  private tap(keycode: number, down: boolean): void {
    this.makes(down ? RAW.keyDown : RAW.keyUp);
    this.calls.fakeKey(this.screen.display, keycode, down ? 1 : 0, 0);
  }

  /** In the layout that is in use: in another one the same letter is another key, and this one might close the window. */
  private keycodeOf(name: string): number {
    const layout = layoutIn(this.look().mask);
    const known = KEYSYMS[name];
    const code = known ? this.keyboard.codeOf(BigInt(this.calls.toKeysym(known)), layout) : this.keyboard.codeOfLetter(name, layout);
    if (code === null) throw new Error(`This keyboard has no key for ${name}`);
    return code;
  }

  /** Asks for every raw event there is, also while a program holds the mouse or the keyboard (XInput 2.1 and later). */
  private listen(): number {
    const {
      calls,
      screen: { display, root },
    } = this;
    const opcode: Out = [0];
    if (!calls.queryExtension(display, 'XInputExtension', opcode, [0], [0])) throw new Error('X11 has no XInput here');
    calls.inputVersion(display, [2], [2]);
    const mask = new Uint8Array(Uint32Array.of(EVERY_RAW.reduce((bits, type) => bits | (1 << type), 0)).buffer);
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
