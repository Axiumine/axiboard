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
import { CALL, HANDLE, isYes, written, type Handle } from '../screen/win32-programs';
import type { Button, Held, NativeHands, Target } from './native';
import { Cut } from './performer';
import { Win32Held } from './win32-held';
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
/** Shift, Ctrl, Alt, the keys with the logo, and the buttons of the mouse. */
const HELD = [0x10, 0x11, 0x12, 0x5b, 0x5c, 0x01, 0x02, 0x04, 0x05, 0x06];
const IS_DOWN = 0x8000;

interface Calls {
  scale: KoffiFunc<(context: Handle) => Handle>;
  metric: KoffiFunc<(what: number) => number>;
  setting: KoffiFunc<(...args: [what: number, size: number, value: number[], how: number]) => number>;
  pointer: KoffiFunc<(at: Int32Array) => number>;
  stateOf: KoffiFunc<(key: number) => number>;
  copies: KoffiFunc<() => number>;
  layoutOf: KoffiFunc<(thread: number) => Handle>;
  scanOf: KoffiFunc<(key: number, to: number, layout: Handle) => number>;
  isMinimised: KoffiFunc<(window: Handle) => number>;
  show: KoffiFunc<(window: Handle, how: number) => number>;
  toFront: KoffiFunc<(window: Handle) => number>;
}

function callsOf(koffi: NativeCalls): Calls {
  const user = koffi.load('user32.dll');
  const out = (type: string) => koffi.out(koffi.pointer(type));
  return {
    scale: user.func(CALL, 'SetThreadDpiAwarenessContext', HANDLE, [HANDLE]),
    metric: user.func(CALL, 'GetSystemMetrics', 'int', ['int']),
    setting: user.func(CALL, 'SystemParametersInfoW', 'int', ['uint32', 'uint32', out('uint32'), 'uint32']),
    pointer: user.func(CALL, 'GetCursorPos', 'int', [out('int32')]),
    stateOf: user.func(CALL, 'GetAsyncKeyState', 'int16', ['int']),
    copies: user.func(CALL, 'GetClipboardSequenceNumber', 'uint32', []),
    layoutOf: user.func(CALL, 'GetKeyboardLayout', HANDLE, ['uint32']),
    scanOf: user.func(CALL, 'MapVirtualKeyExW', 'uint32', ['uint32', 'uint32', HANDLE]),
    isMinimised: user.func(CALL, 'IsIconic', 'int', [HANDLE]),
    show: user.func(CALL, 'ShowWindowAsync', 'int', [HANDLE, 'int']),
    toFront: user.func(CALL, 'SetForegroundWindow', 'int', [HANDLE]),
  };
}

export interface Win32HandsOptions {
  /** Told of all these hands hold down, before a thing goes down. */
  holds?: (held: readonly Held[]) => void;
}

export class Win32Hands implements NativeHands {
  /** A letter needs no key here. */
  readonly lettersAtOnce = Number.POSITIVE_INFINITY;
  readonly readyMs = 0;
  private readonly calls: Calls;
  private readonly input: Win32Input;
  private readonly targets: Win32Targets;
  private readonly others: Win32Touches;
  private readonly mine: Win32Held;

  constructor(koffi: NativeCalls, { holds = () => {} }: Win32HandsOptions = {}) {
    this.calls = callsOf(koffi);
    this.calls.scale(PER_DISPLAY);
    const mark = randomInt(1, 2 ** 31);
    this.input = new Win32Input(koffi, mark);
    this.targets = new Win32Targets(koffi);
    this.others = new Win32Touches(koffi, mark);
    this.mine = new Win32Held({ input: this.input, targets: this.targets, pointer: () => this.pointer(), isDown: (number) => this.isDown(number), upOf: (held) => this.upOf(held), holds });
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
    if (isYes(this.calls.isMinimised(window))) this.calls.show(window, RESTORED);
    this.input.make(nothing());
    this.calls.toFront(window);
  }

  touches(): number {
    this.mine.letGoOfLate();
    return this.others.count();
  }

  copies(): number | null {
    return this.calls.copies() || null;
  }

  /** What is sent has come through when the call is over. */
  isLate(): boolean {
    return false;
  }

  isHolding(): boolean {
    return this.mine.isHolding;
  }

  /** Caps Lock changes nothing of a letter that is sent as such. */
  held(): 'nothing' | 'something' {
    return HELD.some((each) => this.isDown(each)) ? 'something' : 'nothing';
  }

  moveTo(at: Point): void {
    this.mine.moves();
    this.input.make(this.to(at));
  }

  press(which: Button, down: boolean, at?: Point): void {
    const before = at ? [this.to(at)] : [];
    const held: Held = { button: which, window: this.under(at ?? this.pointer())?.id ?? null, isDrag: false };
    if (down) this.mine.press(held, [...before, button(this.buttonOf(which).down)]);
    else this.mine.letGo(held, before);
  }

  turn(down: boolean, at: Point = this.pointer()): void {
    if (!this.isWheelFor(at)) throw new Cut({ why: 'other' });
    this.input.make(this.to(at), wheel(down ? -NOTCH : NOTCH));
  }

  key(name: string, down: boolean): void {
    const held: Held = { key: name };
    if (down) this.mine.press(held, [key(this.keyOf(name), true)]);
    else this.mine.letGo(held);
  }

  ready(): boolean {
    return false;
  }

  letter(text: string): void {
    this.input.make(...letter(text));
  }

  letGoOfAll(_lent?: unknown, held: readonly Held[] = []): boolean {
    return this.mine.letGoOfAll(held);
  }

  private isDown(number: number): boolean {
    return (this.calls.stateOf(number) & IS_DOWN) !== 0;
  }

  private buttonOf(which: Button): { down: number; up: number; key: number } {
    return BUTTONS[this.calls.metric(IS_SWAPPED) ? OTHER[which] : which];
  }

  private upOf(held: Held): { number: number; up: Input } {
    if ('key' in held) {
      const of = this.look(held.key);
      return { number: of.key, up: key(of, false) };
    }
    const { key: number, up } = this.buttonOf(held.button);
    return { number, up: button(up) };
  }

  private to(at: Point): Input {
    const { metric } = this.calls;
    const all: Area = { x: metric(ALL_DISPLAYS.x), y: metric(ALL_DISPLAYS.y), width: metric(ALL_DISPLAYS.width), height: metric(ALL_DISPLAYS.height) };
    return move(at, all);
  }

  private isWheelFor(at: Point): boolean {
    const goes = [0];
    if (isYes(this.calls.setting(WHEEL_GOES, 0, goes, 0)) && written(goes) === UNDER_THE_MOUSE) return true;
    return this.front()?.id === this.under(at)?.id;
  }

  private keyOf(name: string): KeyOf {
    const of = this.look(name);
    if (!of.scan) throw new Error(`This keyboard has no key for ${name}`);
    return of;
  }

  /** By the letter it has on the user's keyboard, as every program of Windows goes by; with a zero where that has none. */
  private look(name: string): KeyOf {
    const extended = EXTENDED.get(name);
    const number = extended ?? KEYS.get(name) ?? (LETTER.test(name) ? name.toUpperCase().charCodeAt(0) : 0);
    return { key: number, scan: number && this.calls.scanOf(number, TO_A_SCAN_CODE, this.calls.layoutOf(this.targets.frontThread())), isExtended: extended !== undefined };
  }
}
