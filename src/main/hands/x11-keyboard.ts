// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The letters on X11, where a program is only told of keys. Most are on the
// user's keyboard, under a key or with Shift. For the others a key that means
// nothing on it is lent to each, and given back at the end: at each change
// every program reads the keyboard again and a window manager binds its keys
// anew, so there are as few as can be, and one that was lent stays so meanwhile.

import type { KoffiFunc } from 'koffi';
import { narrowed } from '../../common/narrow';
import { present } from '../../common/present';
import type { NativeCalls } from '../screen/window-reader';
import { written, type Pointer } from '../screen/x11-windows';
import type { Lent } from './native';

type Out = number[];
interface Calls {
  keycodes: KoffiFunc<(display: Pointer, first: Out, last: Out) => number>;
  mapping: KoffiFunc<(...args: [display: Pointer, first: number, count: number, each: Out]) => Pointer | null>;
  changeMapping: KoffiFunc<(...args: [display: Pointer, first: number, each: number, keysyms: BigUint64Array, count: number]) => number>;
  free: KoffiFunc<(data: Pointer) => number>;
}

/** A key of the keyboard as it is now, and what it writes: alone and with Shift, in each of two layouts. */
interface Key {
  code: number;
  keysyms: readonly bigint[];
}
export interface LetterKey {
  code: number;
  shift: boolean;
}

/** Enough for the different letters of most texts that the keyboard has not. */
const MOST_SPARE = 24;
const LAYOUTS = 2;

/** Where the letters are on a keyboard of the United States, by the number of the first key of each row. */
const ROWS: readonly (readonly [first: number, letters: string])[] = [
  [24, 'qwertyuiop'],
  [38, 'asdfghjkl'],
  [52, 'zxcvbnm'],
];
const AMERICAN = new Map(ROWS.flatMap(([first, letters]) => Array.from(letters, (letter, at) => [letter, first + at] as const)));

const POINTER = 'void *';
const areNumbers = (value: unknown): value is BigUint64Array => value instanceof BigUint64Array;

/** What a letter is to X11: Latin-1 as it is, the rest of Unicode with a mark. */
function keysymOf(letter: string): bigint {
  const code = present(letter.codePointAt(0), 'a letter');
  return BigInt(code < 0x100 ? code : 0x01000000 | code);
}

const isFree = ({ keysyms }: Key): boolean => keysyms.every((keysym) => keysym === 0n);
/** Whether a key still has the letter it was lent to, which it has with Shift too: no key of a real keyboard is so. */
const isLentTo = ({ keysyms }: Key, letter: string): boolean => [0, 1].every((level) => keysyms.at(level) === keysymOf(letter));

export class X11Keyboard {
  private readonly koffi: NativeCalls;
  private readonly display: Pointer;
  private readonly calls: Calls;
  /** The keys that can be lent, with the letter each has now; the one lent longest ago is the first. */
  private readonly spare: Map<number, string | null>;
  private own = new Map<string, LetterKey>();
  private readonly lends: (lent: readonly Lent[]) => void;

  /** `lends` is told of the keys it has lent, and of those it is about to: whoever comes after it takes them back. */
  constructor(koffi: NativeCalls, display: Pointer, lends: (lent: readonly Lent[]) => void) {
    const x11 = koffi.load('libX11.so.6');
    const out = koffi.out(koffi.pointer('int'));
    this.koffi = koffi;
    this.display = display;
    this.lends = lends;
    this.calls = {
      keycodes: x11.func('XDisplayKeycodes', 'int', [POINTER, out, out]),
      mapping: x11.func('XGetKeyboardMapping', POINTER, [POINTER, 'uint8', 'int', out]),
      changeMapping: x11.func('XChangeKeyboardMapping', 'int', [POINTER, 'int', 'int', koffi.pointer('ulong'), 'int']),
      free: x11.func('XFree', 'int', [POINTER]),
    };
    this.spare = new Map(
      this.keys()
        .filter(isFree)
        .slice(0, MOST_SPARE)
        .map(({ code }) => [code, null]),
    );
  }

  /** How many keys it may lend. */
  get size(): number {
    return this.spare.size;
  }

  /** The keys it has lent. */
  get lent(): Lent[] {
    return [...this.spare].flatMap(([code, letter]) => (letter === null ? [] : [{ code, letter }]));
  }

  /** Has a key for each of these, in the layout that is in use now; whether it had to change any. */
  ready(letters: ReadonlySet<string>, layout: number): boolean {
    const keys = this.keys();
    this.lookAtSpare(keys);
    this.own = this.written(keys, letters, layout);
    const lent = new Set(this.spare.values());
    const missing = [...letters].filter((letter) => !this.own.has(letter) && !lent.has(letter));
    const free = [...this.spare].filter(([, letter]) => letter === null || !letters.has(letter)).map(([code]) => code);
    this.lend(missing.map((letter, at) => ({ code: free.at(at) ?? this.noKey(), letter })));
    return missing.length > 0;
  }

  /**
   * The key of the user's own that writes this letter by itself; null when there is none. One that is lent to it is no key of a shortcut: some
   * programs know those by their place. While a layout without Latin letters is in use, such as the Russian one, some programs take the letter
   * of the first that has them, and others that of a keyboard of the United States: it is only a key that is the same in both.
   */
  codeOfLetter(letter: string, layout: number): number | null {
    if (layout >= LAYOUTS) return null;
    if (this.hasLatin(layout)) return this.codeOf(keysymOf(letter), layout);
    const other = Array.from({ length: LAYOUTS }, (_none, at) => at).find((each) => this.hasLatin(each));
    const code = AMERICAN.get(letter) ?? null;
    return other !== undefined && this.codeOf(keysymOf(letter), other) === code ? code : null;
  }

  private hasLatin(layout: number): boolean {
    return [...AMERICAN.keys()].some((letter) => this.codeOf(keysymOf(letter), layout) !== null);
  }

  /** The key that means this by itself in the layout that is in use now. One that all layouts share may be written in the first alone. */
  codeOf(keysym: bigint, layout: number): number | null {
    const column = layout < LAYOUTS ? layout * 2 : 0;
    const found = this.keys().find(({ code, keysyms }) => !this.spare.has(code) && (keysyms.slice(column, column + 2).some((each) => each !== 0n) ? keysyms.at(column) : keysyms.at(0)) === keysym);
    return found?.code ?? null;
  }

  keyOf(letter: string): LetterKey {
    const own = this.own.get(letter);
    if (own) return own;
    const [code] = [...this.spare].find(([, lent]) => lent === letter) ?? this.noKey();
    return { code, shift: false };
  }

  /** Of keys that were lent, here or by hands that are gone. One that means something else by now is of the keyboard that the user chose meanwhile. */
  takeBack(lent: readonly Lent[]): void {
    const keys = this.keys();
    for (const { code, letter } of lent) {
      if (!keys.some((key) => key.code === code && isLentTo(key, letter))) continue;
      this.write(code, 0n);
      if (this.spare.has(code)) this.spare.set(code, null);
    }
  }

  /** Another keyboard may have been chosen meanwhile: what was lent is gone, and a key that was free may be one of it. */
  private lookAtSpare(keys: readonly Key[]): void {
    for (const { code, keysyms } of keys) {
      const letter = this.spare.get(code);
      if (letter === undefined || (letter !== null && isLentTo({ code, keysyms }, letter))) continue;
      if (isFree({ code, keysyms })) this.spare.set(code, null);
      else this.spare.delete(code);
    }
  }

  /** Those of these letters that the user's own keys write, alone where one does. */
  private written(all: readonly Key[], letters: ReadonlySet<string>, layout: number): Map<string, LetterKey> {
    const own = new Map<string, LetterKey>();
    if (layout >= LAYOUTS) return own;
    const keys = all.filter(({ code }) => !this.spare.has(code));
    for (const letter of letters) {
      const keysym = keysymOf(letter);
      const [alone, shifted] = [0, 1].map((level) => keys.find(({ keysyms }) => keysyms.at(layout * 2 + level) === keysym));
      const key = alone ?? shifted;
      if (key) own.set(letter, { code: key.code, shift: !alone });
    }
    return own;
  }

  private lend(lending: readonly Lent[]): void {
    if (!lending.length) return;
    this.lends([...this.lent, ...lending]);
    for (const { code, letter } of lending) {
      this.spare.delete(code);
      this.spare.set(code, letter);
      this.write(code, keysymOf(letter));
    }
  }

  private write(code: number, keysym: bigint): void {
    // The same with and without Shift.
    this.calls.changeMapping(this.display, code, 2, BigUint64Array.of(keysym, keysym), 1);
  }

  private noKey(): never {
    throw new Error('This keyboard has no key to lend to a letter');
  }

  private keys(): Key[] {
    const { calls, display, koffi } = this;
    const [first, last, each]: [Out, Out, Out] = [[0], [0], [0]];
    calls.keycodes(display, first, last);
    const count = written(last) - written(first) + 1;
    const found = calls.mapping(display, written(first), count, each);
    if (!found) throw new Error('X11 does not tell what the keys are');
    const wide = written(each);
    const keysyms = Array.from(narrowed(koffi.decode(found, 'ulong', count * wide), areNumbers, 'keys of X11'));
    calls.free(found);
    return Array.from({ length: count }, (_none, at) => ({ code: written(first) + at, keysyms: keysyms.slice(at * wide, (at + 1) * wide) }));
  }
}
