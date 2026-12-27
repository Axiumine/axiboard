// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a mouse and a keyboard send on Windows, made here (SendInput). Several go
// in one call: nothing of anybody else's comes between them. Each has a mark, by
// which it is known again. On 64 bits: 40 bytes each.

import type { KoffiFunc } from 'koffi';
import type { Area, Point } from '../screen/coordinates';
import type { NativeCalls } from '../screen/window-reader';
import { CALL } from '../screen/win32-programs';

const BYTES = 40;
const OF_KEYBOARD = 1;
const MOVED = { x: 8, y: 12, wheel: 16, flags: 20, mark: 32 };
const TYPED = { key: 8, scan: 10, flags: 12, mark: 24 };

/** A place counts from the left and the top of all the displays, each of their sides being this long. */
const SIDE = 65536;
/** A bit before the middle of a pixel, so that it is that one whichever way Windows rounds. */
const INSIDE = 0.375;
const MOVE = 0x1 | 0x4000 | 0x8000;
const WHEEL = 0x800;
export const NOTCH = 120;
const [EXTENDED, UP, LETTER] = [0x1, 0x2, 0x4];

export interface KeyOf {
  key: number;
  scan: number;
  isExtended: boolean;
}

function mouse(flags: number, { x = 0, y = 0, wheel = 0 }: { x?: number; y?: number; wheel?: number }): (mark: number) => Uint8Array {
  return (mark) => {
    const event = new Uint8Array(BYTES);
    const fields = new DataView(event.buffer);
    fields.setInt32(MOVED.x, x, true);
    fields.setInt32(MOVED.y, y, true);
    fields.setInt32(MOVED.wheel, wheel, true);
    fields.setUint32(MOVED.flags, flags, true);
    fields.setUint32(MOVED.mark, mark, true);
    return event;
  };
}

function typed({ key, scan }: Pick<KeyOf, 'key' | 'scan'>, flags: number): (mark: number) => Uint8Array {
  return (mark) => {
    const event = new Uint8Array(BYTES);
    const fields = new DataView(event.buffer);
    fields.setUint32(0, OF_KEYBOARD, true);
    fields.setUint16(TYPED.key, key, true);
    fields.setUint16(TYPED.scan, scan, true);
    fields.setUint32(TYPED.flags, flags, true);
    fields.setUint32(TYPED.mark, mark, true);
    return event;
  };
}

export type Input = ReturnType<typeof mouse>;

const partOf = (at: number, from: number, side: number): number => Math.floor(((at - from + INSIDE) * SIDE) / side);

/** To a pixel, of all the displays. */
export const move = ({ x, y }: Point, all: Area): Input => mouse(MOVE, { x: partOf(Math.round(x), all.x, all.width), y: partOf(Math.round(y), all.y, all.height) });
export const button = (flag: number): Input => mouse(flag, {});
export const wheel = (by: number): Input => mouse(WHEEL, { wheel: by });
export const nothing = (): Input => mouse(0, {});
export const key = (of: KeyOf, down: boolean): Input => typed(of, (of.isExtended ? EXTENDED : 0) | (down ? 0 : UP));
/** As a letter and not as a key, whatever the layout: each half of one that takes two by itself. */
export const letter = (text: string): Input[] => Array.from({ length: text.length }, (_, at) => ({ key: 0, scan: text.charCodeAt(at) })).flatMap((of) => [typed(of, LETTER), typed(of, LETTER | UP)]);

export class Win32Input {
  private readonly send: KoffiFunc<(count: number, events: Uint8Array, size: number) => number>;
  private readonly mark: number;

  constructor(koffi: NativeCalls, mark: number) {
    this.send = koffi.load('user32.dll').func(CALL, 'SendInput', 'uint32', ['uint32', 'uint8 *', 'int']);
    this.mark = mark;
  }

  /** All of them or, where the user is not at their desktop, an error. */
  make(...events: readonly Input[]): void {
    if (this.send(events.length, Buffer.concat(events.map((event) => event(this.mark))), BYTES) !== events.length) throw new Error('Windows did not take it');
  }
}
