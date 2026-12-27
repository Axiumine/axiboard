// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose a window of Windows is: the program by the name of its file, and
// whether it runs above the others, as one that was started as an administrator
// does. What is sent to such a one is lost, and Windows does not say so.

import path from 'node:path';
import type { KoffiFunc } from 'koffi';
import type { NativeCalls } from './window-reader';

/** A handle: koffi gives a large one as a bigint. */
export type Handle = number | bigint;

export const CALL = '__stdcall';
/** What Windows calls a BOOL is a whole number: any but zero is a yes. */
export const isYes = (said: number): boolean => said !== 0;
export const HANDLE = 'intptr';
const QUERY_LIMITED_INFORMATION = 0x1000;
const LONGEST_PATH = 1024;
const MOST_LETTERS = 300;
const TOKEN_QUERY = 0x8;
const INTEGRITY_LEVEL = 25;
/** What the program of a user has, unless it was let do more. */
const MEDIUM = 0x2000;
/** The label of a program: a pointer and its flags, then what it points to, an id with one number after its head. */
const LABEL_BYTES = 28;
const LABEL_HEAD = [1, 1, 0, 0, 0, 0, 0, 16];
const [HEAD_AT, LEVEL_AT] = [16, 24];

/** The window that Windows puts around an app of its Store, and the part of it that is the app's own. */
const FRAME = 'ApplicationFrameWindow';
const APP_IN_FRAME = 'Windows.UI.Core.CoreWindow';

/** What a function of the system wrote in the place it was given. */
export const written = ([value = 0]: number[]): number => value;
export const textOf = (letters: Uint16Array, length: number): string => String.fromCharCode(...letters.subarray(0, length));

/** `isAbove`: also when nobody may know. */
export interface Program {
  app: string;
  isAbove: boolean;
}

interface Calls {
  processOf: KoffiFunc<(window: Handle, pid: number[]) => number>;
  classOf: KoffiFunc<(window: Handle, text: Uint16Array, most: number) => number>;
  titleOf: KoffiFunc<(window: Handle, text: Uint16Array, most: number) => number>;
  partOf: KoffiFunc<(parent: Handle, after: Handle, kind: string, title: null) => Handle>;
  openProcess: KoffiFunc<(access: number, inherit: number, pid: number) => Handle>;
  fileOf: KoffiFunc<(process: Handle, flags: number, text: Uint16Array, length: number[]) => number>;
  openToken: KoffiFunc<(process: Handle, access: number, token: number[]) => number>;
  tellOf: KoffiFunc<(...args: [token: Handle, what: number, bytes: Uint8Array, most: number, length: number[]]) => number>;
  close: KoffiFunc<(handle: Handle) => number>;
}

function callsOf(koffi: NativeCalls): Calls {
  const [user, kernel, security] = [koffi.load('user32.dll'), koffi.load('kernel32.dll'), koffi.load('advapi32.dll')];
  const out = (type: string) => koffi.out(koffi.pointer(type));
  return {
    processOf: user.func(CALL, 'GetWindowThreadProcessId', 'uint32', [HANDLE, out('uint32')]),
    classOf: user.func(CALL, 'GetClassNameW', 'int', [HANDLE, out('uint16'), 'int']),
    titleOf: user.func(CALL, 'GetWindowTextW', 'int', [HANDLE, out('uint16'), 'int']),
    partOf: user.func(CALL, 'FindWindowExW', HANDLE, [HANDLE, HANDLE, 'str16', 'str16']),
    openProcess: kernel.func(CALL, 'OpenProcess', HANDLE, ['uint32', 'int', 'uint32']),
    fileOf: kernel.func(CALL, 'QueryFullProcessImageNameW', 'int', [HANDLE, 'uint32', out('uint16'), koffi.inout(koffi.pointer('uint32'))]),
    openToken: security.func(CALL, 'OpenProcessToken', 'int', [HANDLE, 'uint32', out(HANDLE)]),
    tellOf: security.func(CALL, 'GetTokenInformation', 'int', [HANDLE, 'uint32', out('uint8'), 'uint32', out('uint32')]),
    close: kernel.func(CALL, 'CloseHandle', 'int', [HANDLE]),
  };
}

export class Win32Programs {
  private readonly calls: Calls;

  constructor(koffi: NativeCalls) {
    this.calls = callsOf(koffi);
  }

  processOf(window: Handle): number {
    const pid = [0];
    this.calls.processOf(window, pid);
    return written(pid);
  }

  titleOf(window: Handle): string {
    const letters = new Uint16Array(MOST_LETTERS);
    return textOf(letters, this.calls.titleOf(window, letters, MOST_LETTERS));
  }

  classOf(window: Handle): string {
    const letters = new Uint16Array(MOST_LETTERS);
    return textOf(letters, this.calls.classOf(window, letters, MOST_LETTERS));
  }

  /** The process whose window it is to the user: of an app of the Store, that of the app and not of what is around it. */
  ownerOf(window: Handle): number {
    const inside = this.classOf(window) === FRAME ? this.calls.partOf(window, 0, APP_IN_FRAME, null) : 0;
    return this.processOf(inside || window);
  }

  /** Whether one of this class is right in the window, and not in a part of it. */
  hasPart(window: Handle, kind: string): boolean {
    return Boolean(this.calls.partOf(window, 0, kind, null));
  }

  /** Without a name when the system does not let it be read. */
  programOf(pid: number): Program {
    const { calls } = this;
    const process = calls.openProcess(QUERY_LIMITED_INFORMATION, 0, pid);
    if (!process) return { app: '', isAbove: true };
    try {
      return { app: this.nameOf(process), isAbove: !this.isAsOthers(process) };
    } finally {
      calls.close(process);
    }
  }

  private nameOf(process: Handle): string {
    const letters = new Uint16Array(LONGEST_PATH);
    const length = [LONGEST_PATH];
    return isYes(this.calls.fileOf(process, 0, letters, length)) ? path.win32.basename(textOf(letters, written(length))).replace(/\.exe$/i, '') : '';
  }

  private isAsOthers(process: Handle): boolean {
    const { calls } = this;
    const token = [0];
    if (!isYes(calls.openToken(process, TOKEN_QUERY, token))) return false;
    const handle = written(token);
    const label = new Uint8Array(LABEL_BYTES);
    const isTold = isYes(calls.tellOf(handle, INTEGRITY_LEVEL, label, LABEL_BYTES, [0]));
    calls.close(handle);
    return isTold && LABEL_HEAD.every((each, at) => label[HEAD_AT + at] === each) && new DataView(label.buffer).getUint32(LEVEL_AT, true) <= MEDIUM;
  }
}
