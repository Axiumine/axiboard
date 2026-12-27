// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who touches the mouse, the keyboard, the screen or a pen on Windows, by its
// raw input, which comes to a window that nobody sees. A hook would have to
// answer before each move of the user's mouse goes on, and Windows takes away
// one that is slow without a word. What was sent here has a mark; all else is
// somebody else's, a remote control too. Which key it was is never read.

import type { KoffiFunc } from 'koffi';
import type { NativeCalls } from '../screen/window-reader';
import { CALL, HANDLE, isYes, type Handle } from '../screen/win32-programs';

/** Windows only takes messages, and is on no screen. */
const FOR_MESSAGES = -3;
/** By the numbers that such devices have (HID): the mouse, the keyboard, a pen, a touch screen, a touchpad. */
const DEVICES: readonly (readonly [page: number, usage: number])[] = [
  [1, 2],
  [1, 6],
  [13, 2],
  [13, 4],
  [13, 5],
];
const DEVICE_BYTES = 16;
/** Also while another program has the keys. */
const ALWAYS = 0x100;

const MESSAGE_BYTES = 48;
const MESSAGE_AT = 8;
const INPUT_AT = 24;
const RAW_INPUT = 0xff;
const REMOVE = 1;

const READ = 0x10000003;
const HEAD_BYTES = 24;
/** One of a mouse has 48 and one of a keyboard 40; what is longer is of neither. */
const MOST_BYTES = 48;
const UNREAD = 0xffffffff;
/** Where each has its mark, by its number: the mouse, the keyboard. */
const MARK_AT = [44, 36];

interface Calls {
  open: KoffiFunc<(...args: [more: number, kind: string, title: null, style: number, x: number, y: number, width: number, height: number, parent: Handle, menu: Handle, program: Handle, extra: Handle]) => Handle>;
  ask: KoffiFunc<(devices: Uint8Array, count: number, size: number) => number>;
  next: KoffiFunc<(...args: [message: Uint8Array, window: Handle, first: number, last: number, how: number]) => number>;
  read: KoffiFunc<(...args: [input: Handle, what: number, bytes: Uint8Array, size: number[], head: number]) => number>;
  pass: KoffiFunc<(message: Uint8Array) => Handle>;
}

function callsOf(koffi: NativeCalls): Calls {
  const user = koffi.load('user32.dll');
  const [bytes, out, inout] = ['uint8 *', koffi.out(koffi.pointer('uint8')), koffi.inout(koffi.pointer('uint32'))];
  return {
    open: user.func(CALL, 'CreateWindowExW', HANDLE, ['uint32', 'str16', 'str16', 'uint32', 'int', 'int', 'int', 'int', HANDLE, HANDLE, HANDLE, HANDLE]),
    ask: user.func(CALL, 'RegisterRawInputDevices', 'int', [bytes, 'uint32', 'uint32']),
    next: user.func(CALL, 'PeekMessageW', 'int', [out, HANDLE, 'uint32', 'uint32', 'uint32']),
    read: user.func(CALL, 'GetRawInputData', 'uint32', [HANDLE, 'uint32', out, inout, 'uint32']),
    pass: user.func(CALL, 'DispatchMessageW', HANDLE, [bytes]),
  };
}

export class Win32Touches {
  private readonly calls: Calls;
  private readonly mark: number;

  /** `mark`: what is sent here says so with this number. */
  constructor(koffi: NativeCalls, mark: number) {
    this.calls = callsOf(koffi);
    this.mark = mark;
    this.listen();
  }

  /** How much others did since the last call. */
  count(): number {
    const { calls } = this;
    const message = new Uint8Array(MESSAGE_BYTES);
    const fields = new DataView(message.buffer);
    let theirs = 0;
    while (isYes(calls.next(message, 0, 0, 0, REMOVE))) {
      if (fields.getUint32(MESSAGE_AT, true) === RAW_INPUT && !this.isOurs(fields.getBigInt64(INPUT_AT, true))) theirs += 1;
      calls.pass(message);
    }
    return theirs;
  }

  /** What cannot be read is somebody else's. */
  private isOurs(input: bigint): boolean {
    const bytes = new Uint8Array(MOST_BYTES);
    if (this.calls.read(input, READ, bytes, [MOST_BYTES], HEAD_BYTES) === UNREAD) return false;
    const fields = new DataView(bytes.buffer);
    const at = MARK_AT.at(fields.getUint32(0, true));
    return at !== undefined && fields.getUint32(at, true) === this.mark;
  }

  private listen(): void {
    const { calls } = this;
    const window = calls.open(0, 'STATIC', null, 0, 0, 0, 0, 0, FOR_MESSAGES, 0, 0, 0);
    if (!window) throw new Error('Windows gives no window for what is touched');
    const devices = new Uint8Array(DEVICES.length * DEVICE_BYTES);
    const fields = new DataView(devices.buffer);
    for (const [index, [page, usage]] of DEVICES.entries()) {
      const at = index * DEVICE_BYTES;
      fields.setUint16(at, page, true);
      fields.setUint16(at + 2, usage, true);
      fields.setUint32(at + 4, ALWAYS, true);
      fields.setBigInt64(at + 8, BigInt(window), true);
    }
    if (!isYes(calls.ask(devices, DEVICES.length, DEVICE_BYTES))) throw new Error('Windows does not tell who touches the mouse');
  }
}
