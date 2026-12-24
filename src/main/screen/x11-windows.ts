// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on an X11 screen, as its window manager tells them (EWMH). It is
// for a process of its own (src/workers/window-list.ts): Xlib ends the process
// it runs in when its server goes.

import type { KoffiFunc } from 'koffi';
import { narrowed } from '../../common/narrow';
import type { Area } from './coordinates';
import type { NativeCalls, RawWindow, WindowReader } from './window-reader';

/** A pointer of the library's: only given back to it. */
type Pointer = object | string | bigint;
/** The number of a window or of a name: koffi gives a large one as a bigint. */
type Id = number | bigint;

// XGetWindowProperty counts in four bytes: 1024 windows, or 4096 letters.
const MOST_READ = 1024;
const MOST_LETTERS = 300;
const EVERY_DESKTOP = 0xffffffff;
const NOT_WINDOWS = ['_NET_WM_WINDOW_TYPE_DOCK', '_NET_WM_WINDOW_TYPE_DESKTOP'];

type GetProperty = (...args: [display: Pointer, window: Id, name: Id, from: number, most: number, remove: number, wanted: number,
  type: Id[], format: number[], count: Id[], left: Id[], data: (Pointer | null)[]]) => number;
type GetGeometry = (...args: [display: Pointer, window: Id, root: Id[], x: number[], y: number[], width: number[], height: number[], border: number[], depth: number[]]) => number;
type Translate = (...args: [display: Pointer, window: Id, to: Id, fromX: number, fromY: number, x: number[], y: number[], child: Id[]]) => number;

interface Xlib {
  openDisplay: KoffiFunc<(name: null) => Pointer | null>;
  defaultRoot: KoffiFunc<(display: Pointer) => Id>;
  internAtom: KoffiFunc<(display: Pointer, name: string, onlyIfExists: number) => Id>;
  getProperty: KoffiFunc<GetProperty>;
  getGeometry: KoffiFunc<GetGeometry>;
  translate: KoffiFunc<Translate>;
  free: KoffiFunc<(data: Pointer) => number>;
}

const POINTER = 'void *';

const areNumbers = (value: unknown): value is BigUint64Array => value instanceof BigUint64Array;
const areBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array;
/** What a function of the library wrote in the place it was given. */
const written = ([value = 0]: Id[]): number => Number(value);

function xlibOf(koffi: NativeCalls): Xlib {
  const lib = koffi.load('libX11.so.6');
  const out = (type: string) => koffi.out(koffi.pointer(type));
  // Without a handler, Xlib ends the process at the first error: a window that closed while it was read is one.
  const handler = koffi.pointer(koffi.proto('int XErrorHandler(void *display, void *event)'));
  lib.func('XSetErrorHandler', POINTER, [handler])(koffi.register(() => 0, handler));
  return {
    openDisplay: lib.func('XOpenDisplay', POINTER, ['str']),
    defaultRoot: lib.func('XDefaultRootWindow', 'ulong', [POINTER]),
    internAtom: lib.func('XInternAtom', 'ulong', [POINTER, 'str', 'int']),
    getProperty: lib.func('XGetWindowProperty', 'int', [POINTER, 'ulong', 'ulong', 'long', 'long', 'int', 'ulong', out('ulong'), out('int'), out('ulong'), out('ulong'), out(POINTER)]),
    getGeometry: lib.func('XGetGeometry', 'int', [POINTER, 'ulong', out('ulong'), out('int'), out('int'), out('uint'), out('uint'), out('uint'), out('uint')]),
    translate: lib.func('XTranslateCoordinates', 'int', [POINTER, 'ulong', 'ulong', 'int', 'int', out('int'), out('int'), out('ulong')]),
    free: lib.func('XFree', 'int', [POINTER]),
  };
}

class X11Screen {
  private readonly koffi: NativeCalls;
  private readonly xlib: Xlib;
  private readonly display: Pointer;
  private readonly root: Id;

  constructor(koffi: NativeCalls) {
    this.koffi = koffi;
    this.xlib = xlibOf(koffi);
    const display = this.xlib.openDisplay(null);
    if (!display) throw new Error('There is no X11 display');
    this.display = display;
    this.root = this.xlib.defaultRoot(display);
  }

  windows(): RawWindow[] {
    const ids = this.numbers(this.root, '_NET_CLIENT_LIST_STACKING');
    if (!ids) throw new Error('The window manager does not tell which windows there are');
    const desktop = this.numbers(this.root, '_NET_CURRENT_DESKTOP')?.at(0);
    return ids.toReversed().filter(id => this.isShown(id, desktop)).flatMap((id) => {
      const area = this.areaOf(id);
      return area ? [{ id: String(id), app: this.appOf(id), title: this.titleOf(id), pid: this.numbers(id, '_NET_WM_PID')?.at(0) ?? null, area }] : [];
    });
  }

  private isShown(id: number, desktop: number | undefined): boolean {
    if (this.lists(id, '_NET_WM_STATE', ['_NET_WM_STATE_HIDDEN']) || this.lists(id, '_NET_WM_WINDOW_TYPE', NOT_WINDOWS)) return false;
    const own = this.numbers(id, '_NET_WM_DESKTOP')?.at(0);
    return own === undefined || desktop === undefined || own === desktop || own === EVERY_DESKTOP;
  }

  /** Whether a property that is a list of names has one of these. */
  private lists(id: number, property: string, names: readonly string[]): boolean {
    const given = this.numbers(id, property) ?? [];
    return names.some(name => given.includes(this.atom(name)));
  }

  /** The class of the program: the second of the two names of WM_CLASS. */
  private appOf(id: number): string {
    return this.text(id, 'WM_CLASS')?.split('\0')[1] ?? '';
  }

  private titleOf(id: number): string {
    return (this.text(id, '_NET_WM_NAME') ?? this.text(id, 'WM_NAME') ?? '').slice(0, MOST_LETTERS);
  }

  /** Where it is on the whole screen, in pixels, without the frame the window manager draws around it. */
  private areaOf(id: number): Area | null {
    const [x, y, width, height] = [[0], [0], [0], [0]];
    const { display, root, xlib } = this;
    if (!xlib.getGeometry(display, id, [0], [0], [0], width, height, [0], [0])) return null;
    if (!xlib.translate(display, id, root, 0, 0, x, y, [0])) return null;
    return { x: written(x), y: written(y), width: written(width), height: written(height) };
  }

  private numbers(id: Id, property: string): number[] | null {
    return this.property(id, property, (data, count) => Array.from(narrowed(this.koffi.decode(data, 'ulong', count), areNumbers, 'numbers of X11'), Number), []);
  }

  private text(id: number, property: string): string | null {
    return this.property(id, property, (data, count) => {
      const read = Buffer.from(narrowed(this.koffi.decode(data, 'uint8', count), areBytes, 'a text of X11'));
      const text = read.toString('utf8');
      // An old title is in Latin-1, and its accents are no letters in UTF-8.
      return text.includes('\ufffd') ? read.toString('latin1') : text;
    }, '');
  }

  /** What a property holds, or null when the window has none of this name, or is gone. */
  private property<T>(id: Id, name: string, read: (data: Pointer, count: number) => T, empty: T): T | null {
    const type: Id[] = [0];
    const count: Id[] = [0];
    const data: (Pointer | null)[] = [null];
    const { display, xlib } = this;
    const status = xlib.getProperty(display, id, this.atom(name), 0, MOST_READ, 0, 0, type, [0], count, [0], data);
    if (status !== 0 || !written(type)) return null;
    const found = data[0];
    if (!found) return empty;
    const value = written(count) ? read(found, written(count)) : empty;
    xlib.free(found);
    return value;
  }

  private atom(name: string): number {
    return Number(this.xlib.internAtom(this.display, name, 0));
  }
}

export function x11Windows(koffi: NativeCalls): WindowReader {
  const screen = new X11Screen(koffi);
  return () => screen.windows();
}
