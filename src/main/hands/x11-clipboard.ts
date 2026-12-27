// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How often the clipboard changed, on X11: XFixes tells of each new owner,
// which is at each copy. What it holds is never asked for.

import type { KoffiFunc } from 'koffi';
import type { NativeCalls } from '../screen/window-reader';
import { written, type Id, type Pointer } from '../screen/x11-windows';

const POINTER = 'void *';
/** What XFixes is asked for: that another program, or the same once more, has the clipboard. */
const NEW_OWNER = 1;

interface Fixes {
  /** Kept for as long as the hands are: X11 calls into it at each of its events, and koffi unloads a library nobody refers to. */
  library: ReturnType<NativeCalls['load']>;
  /** The number of its event. */
  event: number;
}

interface Desktop {
  display: Pointer;
  root: Id;
  clipboard: Id;
}

function listen(koffi: NativeCalls, { display, root, clipboard }: Desktop): Fixes | null {
  try {
    const library = koffi.load('libXfixes.so.3');
    const out = koffi.out(koffi.pointer('int'));
    const query: KoffiFunc<(display: Pointer, event: Id[], error: Id[]) => number> = library.func('XFixesQueryExtension', 'int', [POINTER, out, out]);
    const [event, error] = [[0], [0]];
    if (!query(display, event, error)) return null;
    library.func('XFixesSelectSelectionInput', 'void', [POINTER, 'ulong', 'ulong', 'ulong'])(display, root, clipboard, NEW_OWNER);
    return { library, event: written(event) };
  } catch {
    return null;
  }
}

export class X11Clipboard {
  private readonly fixes: Fixes | null;
  /** From the time it is now, so that the number is never one that hands before these told. */
  private changes = Date.now();

  constructor(koffi: NativeCalls, desktop: Desktop) {
    this.fixes = listen(koffi, desktop);
  }

  /** An event of X11, whatever it is of. */
  happened(kind: number): void {
    if (kind === this.fixes?.event) this.changes += 1;
  }

  /** Null when nobody tells of it. */
  get count(): number | null {
    return this.fixes && this.changes;
  }
}
