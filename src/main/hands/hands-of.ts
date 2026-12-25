// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands of the system the process of the hands runs on. A Mac has a program
// of its own for them (mac/screen).

import type { NativeCalls } from '../screen/window-reader';
import type { NativeHands } from './native';
import { Win32Hands } from './win32-hands';
import { X11Hands, type X11HandsOptions } from './x11-hands';

/** What X11 has to be told Windows knows by itself. */
export const handsOf = (platform: NodeJS.Platform, koffi: NativeCalls, ofX11: X11HandsOptions): NativeHands =>
  platform === 'win32' ? new Win32Hands(koffi) : new X11Hands(koffi, ofX11);
