// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on Windows. Places are in the pixels of all the displays, each with
// a scale of its own, which Windows tells only to who asks for them so. It is for
// a process of its own (src/workers/screen-hands.ts), as on X11: what is down
// stays down when the program that pressed it dies.

import { randomInt } from 'node:crypto';
import type { KoffiFunc } from 'koffi';
import type { Area, Point } from '../screen/coordinates';
import type { NativeCalls } from '../screen/window-reader';
import { CALL, HANDLE, written, type Handle } from '../screen/win32-programs';
import type { Button, NativeHands, Target } from './native';
import { tryAll } from './try-all';
import { button, key, letter, move, nothing, NOTCH, wheel, Win32Input, type Input, type KeyOf } from './win32-input';
import { Win32Targets } from './win32-targets';
import { Win32Touches } from './win32-touches';

/** Each display by its own scale. */
const PER_DISPLAY = -4;
const ALL_DISPLAYS = { x: 76, y: 77, width: 78, height: 79 };
const IS_SWAPPED = 23;
/** Where the wheel goes: to the window under the mouse, unless the user has it go to the one that has the keys. */
const WHEEL_GOES = 0x201c;
const UNDER_THE_MOUSE = 2;
const RESTORED = 9;
const TO_A_SCAN_CODE = 0;

/** By the hand that has them: how they are sent, and the number by which they are asked about. */
const BUTTONS: Record<Button, { down: number; up: number; key: number }> = { left: { down: 0x2, up: 0x4, key: 1 }, right: { down: 0x8, up: 0x10, key: 2 } };
const OTHER: Record<Button, Button> = { left: 'right', right: 'left' };

const KEYS = new Map(Object.entries({ main: 0xa2, shift: 0xa0, alt: 0xa4, enter: 0x0d, tab: 0x09, escape: 0x1b, backspace: 0x08, space: 0x20 }));
/** Those a keyboard has twice: without a word more they are the ones of the numbers. */
const EXTENDED = new Map(Object.entries({ pageup: 0x21, pagedown: 0x22, end: 0x23, home: 0x24, left: 0x25, up: 0x26, right: 0x27, down: 0x28, delete: 0x2e }));
const LETTER = /^[a-z]$/;
const MODIFIERS = ['shift', 'main', 'alt'];
/** Shift, Ctrl, Alt, the keys with the logo, and the buttons of the mouse. */
const HELD = [0x10, 0x11, 0x12, 0x5b, 0x5c, 0x01, 0x02, 0x04, 0x05, 0x06];
const IS_DOWN = 0x8000;

interface Calls {
  scale: KoffiFunc<(context: Handle) => Handle>;
  metric: KoffiFunc<(what: number) => number>;
  setting: KoffiFunc<(...args: [what: number, size: number, value: number[], how: number]) => boolean>;
  pointer: KoffiFunc<(at: Int32Array) => boolean>;
  stateOf: KoffiFunc<(key: number) => number>;
  copies: KoffiFunc<() => number>;
  layoutOf: KoffiFunc<(thread: number) => Handle>;
  scanOf: KoffiFunc<(key: number, to: number, layout: Handle) => number>;
  isMinimised: KoffiFunc<(window: Handle) => boolean>;
  show: KoffiFunc<(window: Handle, how: number) => boolean>;
  toFront: KoffiFunc<(window: Handle) => boolean>;
}

function callsOf(koffi: NativeCalls): Calls {
  const user = koffi.load('user32.dll');
  const out = (type: string) => koffi.out(koffi.pointer(type));
  return {
    scale: user.func(CALL, 'SetThreadDpiAwarenessContext', HANDLE, [HANDLE]),
    metric: user.func(CALL, 'GetSystemMetrics', 'int', ['int']),
    setting: user.func(CALL, 'SystemParametersInfoW', 'bool', ['uint32', 'uint32', out('uint32'), 'uint32']),
    pointer: user.func(CALL, 'GetCursorPos', 'bool', [out('int32')]),
    stateOf: user.func(CALL, 'GetAsyncKeyState', 'int16', ['int']),
    copies: user.func(CALL, 'GetClipboardSequenceNumber', 'uint32', []),
    layoutOf: user.func(CALL, 'GetKeyboardLayout', HANDLE, ['uint32']),
    scanOf: user.func(CALL, 'MapVirtualKeyExW', 'uint32', ['uint32', 'uint32', HANDLE]),
    isMinimised: user.func(CALL, 'IsIconic', 'bool', [HANDLE]),
    show: user.func(CALL, 'ShowWindowAsync', 'bool', [HANDLE, 'int']),
    toFront: user.func(CALL, 'SetForegroundWindow', 'bool', [HANDLE]),
  };
}

export class Win32Hands implements NativeHands {
  /** A letter needs no key here. */
  readonly lettersAtOnce = Number.POSITIVE_INFINITY;
  readonly readyMs = 0;
  private readonly calls: Calls;
  private readonly input: Win32Input;
  private readonly targets: Win32Targets;
  private readonly others: Win32Touches;
  /** The keys that are down, as they went down: the user may change keyboard meanwhile. */
  private readonly down = new Map<string, KeyOf>();
  /** What Windows did not let go up, by its key: the user was asked something as an administrator, or locked the screen. */
  private readonly stuck = new Map<number, readonly Input[]>();

  constructor(koffi: NativeCalls) {
    this.calls = callsOf(koffi);
    this.calls.scale(PER_DISPLAY);
    const mark = randomInt(1, 2 ** 31);
    this.input = new Win32Input(koffi, mark);
    this.targets = new Win32Targets(koffi);
    this.others = new Win32Touches(koffi, mark);
  }

  under(at: Point): Target | null {
    return this.targets.under(at);
  }

  front(): Target | null {
    return this.targets.front();
  }

  pointer(): Point {
    const at = new Int32Array(2);
    this.calls.pointer(at);
    const [x = 0, y = 0] = at;
    return { x, y };
  }

  /** Windows lets only the program that had the last input choose who is in front, so there is one, which does nothing. */
  raise(id: string): void {
    const window = BigInt(id);
    if (this.calls.isMinimised(window)) this.calls.show(window, RESTORED);
    this.input.make(nothing());
    this.calls.toFront(window);
  }

  touches(): number {
    this.letGoOfStuck();
    return this.others.count();
  }

  copies(): number | null {
    return this.calls.copies() || null;
  }

  /** What is sent has come through when the call is over. */
  isLate(): boolean {
    return false;
  }

  /** Caps Lock changes nothing of a letter that is sent as such. */
  held(): 'nothing' | 'something' {
    return HELD.some(each => this.isDown(each)) ? 'something' : 'nothing';
  }

  moveTo(at: Point): void {
    this.input.make(this.to(at));
  }

  press(which: Button, down: boolean, at?: Point): void {
    const { [down ? 'down' : 'up']: flag, key: number } = BUTTONS[this.calls.metric(IS_SWAPPED) ? OTHER[which] : which];
    const events = [...(at ? [this.to(at)] : []), button(flag)];
    if (down) this.input.make(...events);
    else this.up(number, events);
  }

  turn(down: boolean, at: Point = this.pointer()): void {
    if (!this.isWheelFor(at)) throw new Error('The wheel would turn in another window');
    this.input.make(this.to(at), wheel(down ? -NOTCH : NOTCH));
  }

  key(name: string, down: boolean): void {
    const of = (down ? undefined : this.down.get(name)) ?? this.keyOf(name);
    if (down) {
      this.input.make(key(of, true));
      this.down.set(name, of);
    } else {
      this.down.delete(name);
      this.up(of.key, [key(of, false)]);
    }
  }

  ready(): boolean {
    return false;
  }

  letter(text: string): void {
    this.input.make(...letter(text));
  }

  /** Only what is down: the right button going up opens a menu, also when it was not. */
  letGoOfAll(): void {
    tryAll([
      ...Object.values(BUTTONS).map(({ key: number, up }) => () => { if (this.isDown(number)) this.up(number, [button(up)]); }),
      ...[...this.down.keys(), ...MODIFIERS].map(name => () => { if (this.isDown((this.down.get(name) ?? this.keyOf(name)).key)) this.key(name, false); }),
      () => { this.letGoOfStuck(); },
    ]);
  }

  private isDown(number: number): boolean {
    return (this.calls.stateOf(number) & IS_DOWN) !== 0;
  }

  /** What stays down all the same is let go of as soon as Windows takes it, where it would have been. */
  private up(number: number, events: readonly Input[]): void {
    this.stuck.set(number, events);
    this.input.make(...events);
    if (!this.isDown(number)) this.stuck.delete(number);
  }

  private letGoOfStuck(): void {
    tryAll([...this.stuck].map(([number, events]) => () => { this.up(number, events); }));
  }

  private to(at: Point): Input {
    const { metric } = this.calls;
    const all: Area = { x: metric(ALL_DISPLAYS.x), y: metric(ALL_DISPLAYS.y), width: metric(ALL_DISPLAYS.width), height: metric(ALL_DISPLAYS.height) };
    return move(at, all);
  }

  private isWheelFor(at: Point): boolean {
    const goes = [0];
    if (this.calls.setting(WHEEL_GOES, 0, goes, 0) && written(goes) === UNDER_THE_MOUSE) return true;
    return this.front()?.id === this.under(at)?.id;
  }

  /** By the letter it has on the user's keyboard, as every program of Windows goes by. */
  private keyOf(name: string): KeyOf {
    const extended = EXTENDED.get(name);
    const number = extended ?? KEYS.get(name) ?? (LETTER.test(name) ? name.toUpperCase().charCodeAt(0) : 0);
    const scan = number && this.calls.scanOf(number, TO_A_SCAN_CODE, this.calls.layoutOf(this.targets.frontThread()));
    if (!scan) throw new Error(`This keyboard has no key for ${name}`);
    return { key: number, scan, isExtended: extended !== undefined };
  }
}
