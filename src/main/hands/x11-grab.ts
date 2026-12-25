// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether something has every key for itself on X11, as a menu that is open, what
// opens programs and the lock of the screen do, whichever window has the focus.
// X11 does not tell it: the one way to know is to take the keys for a moment,
// which fails when somebody has them. The program that has the focus loses it
// meanwhile, and some then close the list under a field, so it is done once, and
// again only when X11 says that the keys went somewhere.

import type { KoffiFunc } from 'koffi';
import type { NativeCalls } from '../screen/window-reader';
import type { Id, Pointer } from '../screen/x11-windows';

const POINTER = 'void *';
const FOCUS_IN = 9;
const FOCUS_OUT = 10;
const GONE = 17;
/** That it has the focus or not, and that it is gone. */
const EVENTS = 0x200000 | 0x20000;
const TAKEN = 0;
/** Not the number of a window: no window has the focus, or whichever the mouse is over. */
const LAST_THAT_IS_NONE = 1;

interface Calls {
  select: KoffiFunc<(display: Pointer, window: Id, mask: number) => number>;
  grab: KoffiFunc<(...args: [display: Pointer, window: Id, ownerEvents: number, pointerMode: number, keyboardMode: number, time: number]) => number>;
  ungrab: KoffiFunc<(display: Pointer, time: number) => number>;
}

export class X11Grab {
  private readonly display: Pointer;
  private readonly root: Id;
  private readonly calls: Calls;
  /** The window that has the focus, which is told when the keys go elsewhere. */
  private watched = 0;
  private isFree = false;
  private isLost = false;

  constructor(koffi: NativeCalls, { display, root }: { display: Pointer; root: Id }) {
    const x11 = koffi.load('libX11.so.6');
    this.display = display;
    this.root = root;
    this.calls = {
      select: x11.func('XSelectInput', 'int', [POINTER, 'ulong', 'long']),
      grab: x11.func('XGrabKeyboard', 'int', [POINTER, 'ulong', 'int', 'int', 'int', 'ulong']),
      ungrab: x11.func('XUngrabKeyboard', 'int', [POINTER, 'ulong']),
    };
  }

  /** An event of X11, whatever it is of. */
  happened(kind: number): void {
    if (kind === FOCUS_OUT || kind === GONE) [this.isLost, this.isFree] = [true, false];
    if (kind === FOCUS_IN) this.isLost = false;
  }

  /** `read` goes through all that has happened by now. */
  isTaken(focused: number, read: () => void): boolean {
    read();
    if (this.isFree && focused === this.watched) return false;
    this.watch(focused);
    const { calls, display, root } = this;
    this.isFree = false;
    if (calls.grab(display, root, 1, 1, 1, 0) !== TAKEN) return true;
    calls.ungrab(display, 0);
    // It is told of this too: the keys go, and come back.
    read();
    const { isLost } = this;
    this.isFree = !isLost && focused > LAST_THAT_IS_NONE;
    return isLost;
  }

  /** Also when it was watched already: a window that is gone may have left its number to another. */
  private watch(focused: number): void {
    const { calls, display } = this;
    if (this.watched && this.watched !== focused) calls.select(display, this.watched, 0);
    this.watched = focused > LAST_THAT_IS_NONE ? focused : 0;
    this.isLost = false;
    if (this.watched) calls.select(display, this.watched, EVENTS);
  }
}
