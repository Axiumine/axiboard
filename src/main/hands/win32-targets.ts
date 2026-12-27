// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which window of Windows a click or a key goes to, and whose it is. A window
// may have parts of other programs in it, and what is under the mouse is a part:
// one of a program that is never touched makes all of it one.

import type { KoffiFunc } from 'koffi';
import type { Point } from '../screen/coordinates';
import type { NativeCalls } from '../screen/window-reader';
import { CALL, HANDLE, isYes, textOf, Win32Programs, type Handle } from '../screen/win32-programs';
import type { Target } from './native';
import { whyNever } from './never';
import { filesOf, SUGGESTIONS } from './win32-files';

const PARENT = 1;
const ROOT = 2;
const OWNER = 4;
/** How many windows may be in one another, or belong to one another; a program has a few. */
const DEEPEST = 32;

const STYLE = -16;
const MORE_STYLE = -20;
const WITH_A_TITLE = 0xc00000;
/** What stays out of the bar of Windows, or never takes the keys. */
const PASSING = 0x80 | 0x8000000;
/** The menus and the lists of Windows itself, whatever their style says. */
const MENU = '#32768';
const MENUS = [MENU, 'ComboLBox', 'Xaml_WindowedPopupClass', 'Microsoft.UI.Content.PopupWindowSiteBridge'];

/** What a thread tells of its windows (GUITHREADINFO), on 64 bits. */
const THREAD_BYTES = 72;
const ACTIVE_AT = 8;
const FOCUS_AT = 16;
const MENU_OWNER_AT = 32;

const READ_OBJECTS = 1;
const NAME = 2;
const MOST_LETTERS = 64;

interface Calls {
  at: KoffiFunc<(at: Point) => Handle>;
  front: KoffiFunc<() => Handle>;
  relative: KoffiFunc<(window: Handle, which: number) => Handle>;
  other: KoffiFunc<(window: Handle, which: number) => Handle>;
  style: KoffiFunc<(window: Handle, which: number) => number>;
  threadOf: KoffiFunc<(window: Handle, pid: number[]) => number>;
  tellOf: KoffiFunc<(thread: number, told: Uint8Array) => number>;
  thread: KoffiFunc<() => number>;
  desktopOf: KoffiFunc<(thread: number) => Handle>;
  openDesktop: KoffiFunc<(flags: number, inherit: number, access: number) => Handle>;
  nameOf: KoffiFunc<(...args: [desktop: Handle, what: number, text: Uint16Array, bytes: number, needed: number[]]) => number>;
  closeDesktop: KoffiFunc<(desktop: Handle) => number>;
}

function callsOf(koffi: NativeCalls): Calls {
  const user = koffi.load('user32.dll');
  const out = (type: string) => koffi.out(koffi.pointer(type));
  return {
    at: user.func(CALL, 'WindowFromPoint', HANDLE, [koffi.struct({ x: 'int32', y: 'int32' })]),
    front: user.func(CALL, 'GetForegroundWindow', HANDLE, []),
    relative: user.func(CALL, 'GetAncestor', HANDLE, [HANDLE, 'uint32']),
    other: user.func(CALL, 'GetWindow', HANDLE, [HANDLE, 'uint32']),
    style: user.func(CALL, 'GetWindowLongW', 'int32', [HANDLE, 'int']),
    threadOf: user.func(CALL, 'GetWindowThreadProcessId', 'uint32', [HANDLE, out('uint32')]),
    tellOf: user.func(CALL, 'GetGUIThreadInfo', 'int', ['uint32', koffi.inout(koffi.pointer('uint8'))]),
    thread: koffi.load('kernel32.dll').func(CALL, 'GetCurrentThreadId', 'uint32', []),
    desktopOf: user.func(CALL, 'GetThreadDesktop', HANDLE, ['uint32']),
    openDesktop: user.func(CALL, 'OpenInputDesktop', HANDLE, ['uint32', 'int', 'uint32']),
    nameOf: user.func(CALL, 'GetUserObjectInformationW', 'int', [HANDLE, 'int', out('uint16'), 'uint32', out('uint32')]),
    closeDesktop: user.func(CALL, 'CloseDesktop', 'int', [HANDLE]),
  };
}

interface OfThread {
  active: number;
  focus: number;
  menuOwner: number;
}
type Whose = Pick<Target, 'app' | 'kind' | 'pid' | 'isAbove'>;

const isSame = (one: Handle, other: Handle): boolean => String(one) === String(other);

export class Win32Targets {
  private readonly calls: Calls;
  private readonly programs: Win32Programs;
  /** The desktop of the user's windows. A question for the administrator, and the lock of the screen, are on another. */
  private readonly desktop: string;

  constructor(koffi: NativeCalls) {
    this.calls = callsOf(koffi);
    this.programs = new Win32Programs(koffi);
    this.desktop = this.nameOf(this.calls.desktopOf(this.calls.thread()));
  }

  under({ x, y }: Point): Target | null {
    return this.isHere() ? this.told(this.calls.at({ x: Math.round(x), y: Math.round(y) })) : null;
  }

  /** A menu of Windows itself has the keys though the window it belongs to keeps the focus: it is told as that window's. */
  front(): Target | null {
    if (!this.isHere()) return null;
    const { window, isMenu } = this.focused();
    const target = this.told(window, true);
    return target && isMenu ? { ...target, isMenu, of: target.id } : target;
  }

  /** The thread of what has the keys: each has a keyboard layout of its own. */
  frontThread(): number {
    return this.calls.threadOf(this.focused().window, [0]);
  }

  /** Whether what is sent comes through, and what Windows says of the keys is so. Neither is while it asks for the administrator, while the screen is locked, nor with a window in front that runs above the others. */
  isOpen(): boolean {
    if (!this.isHere()) return false;
    const front = this.calls.front();
    return !front || !this.programs.programOf(this.programs.processOf(front)).isAbove;
  }

  private isHere(): boolean {
    const input = this.calls.openDesktop(0, 0, READ_OBJECTS);
    if (!input) return false;
    const name = this.nameOf(input);
    this.calls.closeDesktop(input);
    return name !== '' && name === this.desktop;
  }

  private nameOf(desktop: Handle): string {
    const letters = new Uint16Array(MOST_LETTERS);
    return isYes(this.calls.nameOf(desktop, NAME, letters, letters.byteLength, [0])) ? textOf(letters, letters.indexOf(0)) : '';
  }

  /** What has the keys may be a part of the window in front, of another program too. With no window in front nobody has them. */
  private focused(): { window: Handle; isMenu: boolean } {
    const front = this.calls.front();
    if (!front) return { window: 0, isMenu: false };
    const { focus, active, menuOwner } = this.threadOf(front);
    return { window: menuOwner || focus || active || front, isMenu: menuOwner !== 0 };
  }

  /** Zeros for a thread that does not tell. */
  private threadOf(window: Handle): OfThread {
    const told = new Uint8Array(THREAD_BYTES);
    const fields = new DataView(told.buffer);
    fields.setUint32(0, THREAD_BYTES, true);
    this.calls.tellOf(this.calls.threadOf(window, [0]), told);
    const windowAt = (at: number): number => Number(fields.getBigInt64(at, true));
    return { active: windowAt(ACTIVE_AT), focus: windowAt(FOCUS_AT), menuOwner: windowAt(MENU_OWNER_AT) };
  }

  /** Null for none, and for one that is gone by now. `hasKeys`: it is what the keys go to. */
  private told(window: Handle, hasKeys = false): Target | null {
    const { programs } = this;
    const root = this.calls.relative(window, ROOT);
    if (!root) return null;
    const parts = this.partsOf(window, root);
    const menu = this.menuOf(root);
    // What a menu may do depends on what it is the menu of.
    const whole = menu.of === undefined ? root : BigInt(menu.of);
    const kind = programs.classOf(whole);
    const kinds = (menu.isMenu ? [root] : parts).map((part) => programs.classOf(part));
    const files = menu.isMenu && !kinds.includes(SUGGESTIONS) ? undefined : filesOf(kind, { kinds, hasKeys, has: (each) => programs.hasPart(whole, each) });
    const whose = this.partNeverTouched(parts, root) ?? { ...this.whoseIs(programs.ownerOf(root)), kind };
    return { id: String(root), title: programs.titleOf(root), ...whose, ...(files && { files }), ...menu };
  }

  /** From the one that is there up to the window, without it. */
  private partsOf(window: Handle, root: Handle): Handle[] {
    const parts: Handle[] = [];
    for (let part = window; part && !isSame(part, root) && parts.length < DEEPEST; part = this.calls.relative(part, PARENT)) parts.push(part);
    return parts;
  }

  private whoseIs(pid: number): Whose {
    const { app, isAbove } = this.programs.programOf(pid);
    return { app, pid, ...(isAbove && { isAbove }) };
  }

  /** Of those of other programs. */
  private partNeverTouched(parts: readonly Handle[], root: Handle): Whose | undefined {
    const { programs } = this;
    const own = [programs.processOf(root), programs.ownerOf(root)];
    return parts
      .map((part) => ({ part, pid: programs.processOf(part) }))
      .filter(({ pid }) => !own.includes(pid))
      .map(({ part, pid }) => ({ ...this.whoseIs(pid), kind: programs.classOf(part) }))
      .find((each) => whyNever({ ...each, title: '', isOurs: false }));
  }

  private isMenu(root: Handle): boolean {
    const { calls } = this;
    if (MENUS.includes(this.programs.classOf(root))) return true;
    return (calls.style(root, STYLE) & WITH_A_TITLE) !== WITH_A_TITLE && (calls.style(root, MORE_STYLE) & PASSING) !== 0;
  }

  private menuOf(root: Handle): Pick<Target, 'isMenu' | 'of'> {
    if (!this.isMenu(root)) return {};
    const of = this.ownerOf(root);
    return { isMenu: true, ...(of !== null && { of }) };
  }

  /** The window a menu belongs to, also through other menus; null when Windows does not say. */
  private ownerOf(menu: Handle): string | null {
    const { calls } = this;
    let at = menu;
    for (let far = 0; far < DEEPEST; far += 1) {
      at = calls.relative(this.programs.classOf(at) === MENU ? this.threadOf(at).menuOwner : calls.other(at, OWNER), ROOT);
      if (!at) return null;
      if (!this.isMenu(at)) return String(at);
    }
    return null;
  }
}
