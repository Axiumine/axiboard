// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on a Windows screen. It is for a process of its own
// (src/workers/window-list.ts), as on X11.

import type { KoffiFunc } from 'koffi';
import type { Area } from './coordinates';
import { CALL, HANDLE, Win32Programs, written, type Handle } from './win32-programs';
import type { NativeCalls, RawWindow, WindowReader } from './window-reader';

interface Rect { left: number; top: number; right: number; bottom: number }

// Of DwmGetWindowAttribute: the frame that is seen, without the invisible border around it, and whether it is hidden though "visible" (another desktop).
const EXTENDED_FRAME_BOUNDS = 9;
const CLOAKED = 14;

interface Win32 {
  enumWindows: KoffiFunc<(each: (window: Handle) => boolean, context: number) => boolean>;
  isVisible: KoffiFunc<(window: Handle) => boolean>;
  isMinimised: KoffiFunc<(window: Handle) => boolean>;
  rectOf: KoffiFunc<(window: Handle, rect: Partial<Rect>[]) => boolean>;
  frameOf: KoffiFunc<(window: Handle, what: number, rect: Partial<Rect>[], size: number) => number>;
  isCloaked: KoffiFunc<(window: Handle, what: number, cloaked: number[], size: number) => number>;
}

const RECT_BYTES = 16;
const NUMBER_BYTES = 4;

function win32Of(koffi: NativeCalls): Win32 {
  const user = koffi.load('user32.dll');
  const dwm = koffi.load('dwmapi.dll');
  const rect = koffi.out(koffi.pointer(koffi.struct('AxiboardRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })));
  const number = koffi.out(koffi.pointer('uint32'));
  const each = koffi.pointer(koffi.proto(`bool ${CALL} AxiboardEachWindow(intptr window, intptr context)`));
  return {
    enumWindows: user.func(CALL, 'EnumWindows', 'bool', [each, HANDLE]),
    isVisible: user.func(CALL, 'IsWindowVisible', 'bool', [HANDLE]),
    isMinimised: user.func(CALL, 'IsIconic', 'bool', [HANDLE]),
    rectOf: user.func(CALL, 'GetWindowRect', 'bool', [HANDLE, rect]),
    frameOf: dwm.func(CALL, 'DwmGetWindowAttribute', 'int32', [HANDLE, 'uint32', rect, 'uint32']),
    isCloaked: dwm.func(CALL, 'DwmGetWindowAttribute', 'int32', [HANDLE, 'uint32', number, 'uint32']),
  };
}

class Win32Screen {
  private readonly calls: Win32;
  private readonly programs: Win32Programs;

  constructor(koffi: NativeCalls) {
    this.calls = win32Of(koffi);
    this.programs = new Win32Programs(koffi);
  }

  windows(): RawWindow[] {
    const ids: Handle[] = [];
    this.calls.enumWindows((id) => { ids.push(id); return true; }, 0);
    return ids.filter(id => this.isShown(id)).flatMap((id) => {
      const area = this.areaOf(id);
      if (!area) return [];
      const pid = this.programs.ownerOf(id);
      return [{ id: String(id), app: this.programs.programOf(pid).app, title: this.programs.titleOf(id), pid, area }];
    });
  }

  private isShown(id: Handle): boolean {
    const cloaked = [0];
    this.calls.isCloaked(id, CLOAKED, cloaked, NUMBER_BYTES);
    return this.calls.isVisible(id) && !this.calls.isMinimised(id) && !written(cloaked);
  }

  /** In pixels of the screen. */
  private areaOf(id: Handle): Area | null {
    const rect: Partial<Rect>[] = [{}];
    const isRead = this.calls.frameOf(id, EXTENDED_FRAME_BOUNDS, rect, RECT_BYTES) === 0 || this.calls.rectOf(id, rect);
    const { left = 0, top = 0, right = 0, bottom = 0 } = rect[0] ?? {};
    return isRead && right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
  }
}

export function win32Windows(koffi: NativeCalls): WindowReader {
  const screen = new Win32Screen(koffi);
  return () => screen.windows();
}
