// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on an X11 screen, as its window manager tells them (EWMH). It is
// for a process of its own (src/workers/window-list.ts): Xlib ends the process
// it runs in when its server goes.

import type { KoffiFunc } from 'koffi';
import { narrowed } from '../../common/narrow';
import type { Area, Point } from './coordinates';
import type { NativeCalls, RawWindow, WindowReader } from './window-reader';

/** A pointer of the library's: only given back to it. */
export type Pointer = object | string | bigint;
/** The number of a window or of a name: koffi gives a large one as a bigint. */
export type Id = number | bigint;

// XGetWindowProperty counts in four bytes: 1024 windows, or 4096 letters.
const MOST_READ = 1024;
const MOST_LETTERS = 300;
const EVERY_DESKTOP = 0xffffffff;
/** How many windows may be in one another; a program has a few. */
const MOST_DEEP = 20;
const NOT_WINDOWS = ['_NET_WM_WINDOW_TYPE_DOCK', '_NET_WM_WINDOW_TYPE_DESKTOP'];
/** What is dragged from one program to another, which goes along under the mouse. */
const DRAGGED = ['_NET_WM_WINDOW_TYPE_DND'];
/** What lies over the windows and never has the keys. */
const NOT_MENUS = ['_NET_WM_WINDOW_TYPE_TOOLTIP', '_NET_WM_WINDOW_TYPE_NOTIFICATION'];
/** What Xlib tells of a window, on 64 bits, and where in it is whether it is shown. */
const ATTRIBUTES = { bytes: 136, shown: 92 };
const IS_SHOWN = 2;

type GetProperty = (...args: [display: Pointer, window: Id, name: Id, from: number, most: number, remove: number, wanted: number, type: Id[], format: number[], count: Id[], left: Id[], data: (Pointer | null)[]]) => number;
type GetGeometry = (...args: [display: Pointer, window: Id, root: Id[], x: number[], y: number[], width: number[], height: number[], border: number[], depth: number[]]) => number;
type GetTree = (...args: [display: Pointer, window: Id, root: Id[], parent: Id[], children: (Pointer | null)[], count: number[]]) => number;
type Translate = (...args: [display: Pointer, window: Id, to: Id, fromX: number, fromY: number, x: number[], y: number[], child: Id[]]) => number;

interface Xlib {
  openDisplay: KoffiFunc<(name: null) => Pointer | null>;
  defaultRoot: KoffiFunc<(display: Pointer) => Id>;
  internAtom: KoffiFunc<(display: Pointer, name: string, onlyIfExists: number) => Id>;
  getProperty: KoffiFunc<GetProperty>;
  getGeometry: KoffiFunc<GetGeometry>;
  translate: KoffiFunc<Translate>;
  getTree: KoffiFunc<GetTree>;
  getAttributes: KoffiFunc<(display: Pointer, window: Id, told: Uint8Array) => number>;
  getFocus: KoffiFunc<(display: Pointer, window: Id[], revert: number[]) => number>;
  free: KoffiFunc<(data: Pointer) => number>;
}

const POINTER = 'void *';

const areNumbers = (value: unknown): value is BigUint64Array => value instanceof BigUint64Array;
const areBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array;
/** What a function of the library wrote in the place it was given. */
export const written = ([value = 0]: Id[]): number => Number(value);

function xlibOf(koffi: NativeCalls): Xlib {
  const lib = koffi.load('libX11.so.6');
  const out = (type: string) => koffi.out(koffi.pointer(type));
  // Without a handler, Xlib ends the process at the first error: a window that closed while it was read is one.
  // It has no name: koffi takes a name once, and this may be asked for again after a first time that failed.
  const handler = koffi.pointer(koffi.proto('int', [POINTER, POINTER]));
  lib.func('XSetErrorHandler', POINTER, [handler])(koffi.register(() => 0, handler));
  return {
    openDisplay: lib.func('XOpenDisplay', POINTER, ['str']),
    defaultRoot: lib.func('XDefaultRootWindow', 'ulong', [POINTER]),
    internAtom: lib.func('XInternAtom', 'ulong', [POINTER, 'str', 'int']),
    getProperty: lib.func('XGetWindowProperty', 'int', [POINTER, 'ulong', 'ulong', 'long', 'long', 'int', 'ulong', out('ulong'), out('int'), out('ulong'), out('ulong'), out(POINTER)]),
    getGeometry: lib.func('XGetGeometry', 'int', [POINTER, 'ulong', out('ulong'), out('int'), out('int'), out('uint'), out('uint'), out('uint'), out('uint')]),
    translate: lib.func('XTranslateCoordinates', 'int', [POINTER, 'ulong', 'ulong', 'int', 'int', out('int'), out('int'), out('ulong')]),
    getTree: lib.func('XQueryTree', 'int', [POINTER, 'ulong', out('ulong'), out('ulong'), out(POINTER), out('uint')]),
    getAttributes: lib.func('XGetWindowAttributes', 'int', [POINTER, 'ulong', out('uint8')]),
    getFocus: lib.func('XGetInputFocus', 'int', [POINTER, out('ulong'), out('int')]),
    free: lib.func('XFree', 'int', [POINTER]),
  };
}

const middleOf = ({ x, y, width, height }: Area): Point => ({ x: x + Math.floor(width / 2), y: y + Math.floor(height / 2) });

const holds = ({ x, y, width, height }: Area, at: Point): boolean => at.x >= x && at.y >= y && at.x < x + width && at.y < y + height;

/** A window, and whose it is. */
type Owned = Omit<RawWindow, 'area'> & { isMenu?: true; of?: string };

export class X11Screen {
  readonly display: Pointer;
  readonly root: Id;
  private readonly koffi: NativeCalls;
  private readonly xlib: Xlib;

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
    const active = this.numbers(this.root, '_NET_ACTIVE_WINDOW')?.at(0);
    return ids
      .toReversed()
      .filter((id) => this.isShown(id, desktop))
      .flatMap((id) => {
        const area = this.areaOf(id);
        return area ? [{ ...this.owned(id), ...(id === active ? { isActive: true as const } : {}), area }] : [];
      });
  }

  /** The window that a click at this point goes to: not one that lets clicks through. A menu, which the window manager does not list, is its program's. */
  under(point: Point): Owned | null {
    const path = this.pathTo(point);
    const clients = this.clients();
    const client = path.find((id) => clients.includes(id));
    if (client !== undefined) return this.owned(client);
    return this.outside(path, clients);
  }

  /**
   * The window that the keys go to: the one that has them, which the window manager must also say is the one in front. What lies over it and
   * is no window of the window manager's, such as the lock of the screen, may take them first.
   */
  front(): Owned | null {
    const path = this.pathFrom(this.focused());
    const clients = this.clients();
    const client = path.find((id) => clients.includes(id));
    if (client === undefined) return this.outside(path, clients);
    const active = this.numbers(this.root, '_NET_ACTIVE_WINDOW')?.at(0);
    if (active !== undefined && active !== client) return null;
    const area = this.areaOf(client);
    const over = area ? this.pathTo(middleOf(area)) : [];
    return over.some((id) => clients.includes(id)) ? this.owned(client) : (this.outside(over, clients) ?? this.owned(client));
  }

  /** The menu that lies over all others, of whichever program but those of these processes, or what is dragged, for which some programs take the keys; null when there is none. */
  menu(but: readonly number[]): Owned | null {
    const clients = this.clients();
    const screen = this.areaOf(Number(this.root));
    for (const id of this.childrenOf(this.root).toReversed()) {
      const area = this.areaOf(id);
      // One that is not shown, is under another or is kept off the screen, as some programs do, is not what is there.
      if (!area || !screen || !holds(screen, middleOf(area)) || this.childAt(this.root, middleOf(area)) !== id) continue;
      const path = this.inside(id, middleOf(area));
      // The window of a program is in one of the window manager's.
      if (path.some((each) => clients.includes(each)) || this.lists(id, '_NET_WM_WINDOW_TYPE', NOT_MENUS)) continue;
      const menu = this.ownedMenu(id, path, clients);
      if (menu.pid === null || !but.includes(menu.pid)) return menu;
    }
    return null;
  }

  /** What is there and is no window of the window manager's; null for the desktop itself. */
  private outside(path: readonly number[], clients: readonly number[]): Owned | null {
    const top = path.at(0);
    return top === undefined ? null : this.ownedMenu(top, path, clients);
  }

  /** Zero for no window, and one for whichever the mouse is over: neither says who gets the keys. */
  focused(): number {
    const focused: Id[] = [0];
    this.xlib.getFocus(this.display, focused, [0]);
    return written(focused);
  }

  /** A window and those it is in, the outermost first. */
  private pathFrom(inner: number): number[] {
    const path: number[] = [];
    let at = inner;
    while (at > 1 && at !== Number(this.root) && path.length < MOST_DEEP) {
      path.unshift(at);
      at = this.parentOf(at);
    }
    return path;
  }

  private parentOf(id: number): number {
    return this.treeOf(id).parent;
  }

  /** From the back to the front. */
  private childrenOf(id: Id): number[] {
    return this.treeOf(id).children;
  }

  private treeOf(id: Id): { parent: number; children: number[] } {
    const { display, koffi, xlib } = this;
    const [parent, count]: [Id[], number[]] = [[0], [0]];
    const data: (Pointer | null)[] = [null];
    if (!xlib.getTree(display, id, [0], parent, data, count)) return { parent: 0, children: [] };
    const [found = null] = data;
    const children = found && written(count) ? Array.from(narrowed(koffi.decode(found, 'ulong', written(count)), areNumbers, 'windows of X11'), Number) : [];
    if (found) xlib.free(found);
    return { parent: written(parent), children };
  }

  private clients(): number[] {
    return this.numbers(this.root, '_NET_CLIENT_LIST_STACKING') ?? [];
  }

  /** The windows at a point, each in the one before. Of what is dragged, those under it. */
  private pathTo(point: Point): number[] {
    const top = this.childAt(this.root, point);
    return this.inside(top && this.lists(top, '_NET_WM_WINDOW_TYPE', DRAGGED) ? this.below(top, point) : top, point);
  }

  /** A window, unless it is zero, and those at a point in it. */
  private inside(outer: number, point: Point): number[] {
    const path: number[] = [];
    let next = outer;
    while (next && path.length < MOST_DEEP) {
      path.push(next);
      next = this.childAt(next, point);
    }
    return path;
  }

  /** Zero for none. */
  private childAt(within: Id, { x, y }: Point): number {
    const child: Id[] = [0];
    return this.xlib.translate(this.display, this.root, within, Math.round(x), Math.round(y), [0], [0], child) ? written(child) : 0;
  }

  private below(top: number, point: Point): number {
    const all = this.childrenOf(this.root);
    const isThere = (id: number): boolean => {
      const area = this.areaOf(id);
      return area !== null && holds(area, point) && this.isMapped(id) && !this.lists(id, '_NET_WM_WINDOW_TYPE', DRAGGED);
    };
    return all.slice(0, all.indexOf(top)).toReversed().find(isThere) ?? 0;
  }

  private isMapped(id: number): boolean {
    const told = new Uint8Array(ATTRIBUTES.bytes);
    return this.xlib.getAttributes(this.display, id, told) !== 0 && new DataView(told.buffer).getInt32(ATTRIBUTES.shown, true) === IS_SHOWN;
  }

  private owned(id: number): Owned {
    return { id: String(id), app: this.appOf(id), title: this.titleOf(id), pid: this.pidOf(id) };
  }

  /** One that tells its process but not its program has that of the windows of the same process. */
  private ownedMenu(top: number, path: readonly number[], clients: readonly number[]): Owned {
    const app = path.map((id) => this.appOf(id)).find(Boolean);
    const pid = path.map((id) => this.pidOf(id)).find((own) => own !== null) ?? null;
    const relative = pid === null ? undefined : clients.find((id) => this.pidOf(id) === pid);
    const of = this.ownerOf(top, clients);
    return { id: String(top), app: app ?? (relative === undefined ? '' : this.appOf(relative)), title: '', pid, isMenu: true, ...(of === undefined ? {} : { of: String(of) }) };
  }

  /** The window a menu says it lies over, through the menus between them. */
  private ownerOf(menu: number, clients: readonly number[]): number | undefined {
    let at: number | undefined = menu;
    for (let deep = 0; deep < MOST_DEEP && at !== undefined; deep += 1) {
      at = this.numbers(at, 'WM_TRANSIENT_FOR')?.at(0);
      if (at !== undefined && clients.includes(at)) return at;
    }
    return undefined;
  }

  private pidOf(id: number): number | null {
    return this.numbers(id, '_NET_WM_PID')?.at(0) ?? null;
  }

  private isShown(id: number, desktop: number | undefined): boolean {
    if (this.lists(id, '_NET_WM_STATE', ['_NET_WM_STATE_HIDDEN']) || this.lists(id, '_NET_WM_WINDOW_TYPE', NOT_WINDOWS)) return false;
    const own = this.numbers(id, '_NET_WM_DESKTOP')?.at(0);
    return own === undefined || desktop === undefined || own === desktop || own === EVERY_DESKTOP;
  }

  /** Whether a property that is a list of names has one of these. */
  private lists(id: number, property: string, names: readonly string[]): boolean {
    const given = this.numbers(id, property) ?? [];
    return names.some((name) => given.includes(this.atom(name)));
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
    return this.property(
      id,
      property,
      (data, count) => {
        const read = Buffer.from(narrowed(this.koffi.decode(data, 'uint8', count), areBytes, 'a text of X11'));
        const text = read.toString('utf8');
        // An old title is in Latin-1, and its accents are no letters in UTF-8.
        return text.includes('\ufffd') ? read.toString('latin1') : text;
      },
      '',
    );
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
