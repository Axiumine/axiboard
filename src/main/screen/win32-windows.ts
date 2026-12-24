// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows on a Windows screen. It is for a process of its own
// (src/workers/window-list.ts), as on X11.

import path from 'node:path';
import type { KoffiFunc } from 'koffi';
import type { Area } from './coordinates';
import type { NativeCalls, RawWindow, WindowReader } from './window-reader';

/** A handle: koffi gives a large one as a bigint. */
type Handle = number | bigint;
interface Rect { left: number; top: number; right: number; bottom: number }

// Of DwmGetWindowAttribute: the frame that is seen, without the invisible border around it, and whether it is hidden though "visible" (another desktop).
const EXTENDED_FRAME_BOUNDS = 9;
const CLOAKED = 14;
const QUERY_LIMITED_INFORMATION = 0x1000;
const MOST_LETTERS = 300;
const LONGEST_PATH = 1024;

interface Win32 {
  enumWindows: KoffiFunc<(each: (window: Handle) => boolean, context: number) => boolean>;
  isVisible: KoffiFunc<(window: Handle) => boolean>;
  isMinimised: KoffiFunc<(window: Handle) => boolean>;
  titleOf: KoffiFunc<(window: Handle, text: Uint16Array, most: number) => number>;
  processOf: KoffiFunc<(window: Handle, pid: number[]) => number>;
  rectOf: KoffiFunc<(window: Handle, rect: Partial<Rect>[]) => boolean>;
  frameOf: KoffiFunc<(window: Handle, what: number, rect: Partial<Rect>[], size: number) => number>;
  isCloaked: KoffiFunc<(window: Handle, what: number, cloaked: number[], size: number) => number>;
  openProcess: KoffiFunc<(access: number, inherit: boolean, pid: number) => Handle>;
  programOf: KoffiFunc<(process: Handle, flags: number, text: Uint16Array, length: number[]) => boolean>;
  close: KoffiFunc<(handle: Handle) => boolean>;
}

const CALL = '__stdcall';
const HANDLE = 'intptr';
const RECT_BYTES = 16;
const NUMBER_BYTES = 4;

function win32Of(koffi: NativeCalls): Win32 {
  const user = koffi.load('user32.dll');
  const kernel = koffi.load('kernel32.dll');
  const dwm = koffi.load('dwmapi.dll');
  const rect = koffi.out(koffi.pointer(koffi.struct('AxiboardRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })));
  const number = koffi.out(koffi.pointer('uint32'));
  const text = koffi.out('uint16 *');
  const each = koffi.pointer(koffi.proto(`bool ${CALL} AxiboardEachWindow(intptr window, intptr context)`));
  return {
    enumWindows: user.func(CALL, 'EnumWindows', 'bool', [each, HANDLE]),
    isVisible: user.func(CALL, 'IsWindowVisible', 'bool', [HANDLE]),
    isMinimised: user.func(CALL, 'IsIconic', 'bool', [HANDLE]),
    titleOf: user.func(CALL, 'GetWindowTextW', 'int', [HANDLE, text, 'int']),
    processOf: user.func(CALL, 'GetWindowThreadProcessId', 'uint32', [HANDLE, number]),
    rectOf: user.func(CALL, 'GetWindowRect', 'bool', [HANDLE, rect]),
    frameOf: dwm.func(CALL, 'DwmGetWindowAttribute', 'int32', [HANDLE, 'uint32', rect, 'uint32']),
    isCloaked: dwm.func(CALL, 'DwmGetWindowAttribute', 'int32', [HANDLE, 'uint32', number, 'uint32']),
    openProcess: kernel.func(CALL, 'OpenProcess', HANDLE, ['uint32', 'bool', 'uint32']),
    programOf: kernel.func(CALL, 'QueryFullProcessImageNameW', 'bool', [HANDLE, 'uint32', text, koffi.inout(koffi.pointer('uint32'))]),
    close: kernel.func(CALL, 'CloseHandle', 'bool', [HANDLE]),
  };
}

/** What a function of the system wrote in the place it was given. */
const written = ([value = 0]: number[]): number => value;
const textOf = (letters: Uint16Array, length: number): string => String.fromCharCode(...letters.subarray(0, length));

class Win32Screen {
  private readonly calls: Win32;

  constructor(koffi: NativeCalls) {
    this.calls = win32Of(koffi);
  }

  windows(): RawWindow[] {
    const ids: Handle[] = [];
    this.calls.enumWindows((id) => { ids.push(id); return true; }, 0);
    return ids.filter(id => this.isShown(id)).flatMap((id) => {
      const area = this.areaOf(id);
      if (!area) return [];
      const pid = this.processOf(id);
      return [{ id: String(id), app: this.programOf(pid), title: this.titleOf(id), pid, area }];
    });
  }

  private isShown(id: Handle): boolean {
    const cloaked = [0];
    this.calls.isCloaked(id, CLOAKED, cloaked, NUMBER_BYTES);
    return this.calls.isVisible(id) && !this.calls.isMinimised(id) && !written(cloaked);
  }

  private processOf(id: Handle): number {
    const pid = [0];
    this.calls.processOf(id, pid);
    return written(pid);
  }

  private titleOf(id: Handle): string {
    const letters = new Uint16Array(MOST_LETTERS);
    return textOf(letters, this.calls.titleOf(id, letters, MOST_LETTERS));
  }

  /** In pixels of the screen. */
  private areaOf(id: Handle): Area | null {
    const rect: Partial<Rect>[] = [{}];
    const isRead = this.calls.frameOf(id, EXTENDED_FRAME_BOUNDS, rect, RECT_BYTES) === 0 || this.calls.rectOf(id, rect);
    const { left = 0, top = 0, right = 0, bottom = 0 } = rect[0] ?? {};
    return isRead && right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
  }

  /** The name of the program's file; none when the system does not let it be read. */
  private programOf(pid: number): string {
    const handle = this.calls.openProcess(QUERY_LIMITED_INFORMATION, false, pid);
    if (!handle) return '';
    const letters = new Uint16Array(LONGEST_PATH);
    const length = [LONGEST_PATH];
    const isRead = this.calls.programOf(handle, 0, letters, length);
    this.calls.close(handle);
    return isRead ? path.win32.basename(textOf(letters, written(length))).replace(/\.exe$/i, '') : '';
  }
}

export function win32Windows(koffi: NativeCalls): WindowReader {
  const screen = new Win32Screen(koffi);
  return () => screen.windows();
}
