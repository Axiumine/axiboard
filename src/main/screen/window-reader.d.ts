// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the readers of the windows (x11-windows.ts, win32-windows.ts) give, and
// what they use of koffi, which calls the system's own libraries.

import type * as Koffi from 'koffi';
import type { Area } from './coordinates';

export type NativeCalls = Pick<typeof Koffi, 'load' | 'out' | 'inout' | 'pointer' | 'proto' | 'register' | 'struct' | 'decode'>;

/** A window as the system tells it; its place is in pixels. */
export interface RawWindow {
  /** The number desktopCapturer knows it by. */
  id: string;
  app: string;
  title: string;
  pid: number | null;
  /** On Windows, its class. */
  kind?: string;
  /** On Linux, what its program says it is for. */
  categories?: readonly string[];
  /** It is the one the user works in, where the system says so. */
  isActive?: true;
  area: Area;
}

/** The windows on the screen, from the front to the back. */
export type WindowReader = () => RawWindow[];
