// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the process that reads the windows does (src/workers/window-list.ts): it
// answers each question with the windows there are now, or with why it cannot.

import { fieldOf, messageOf } from '../../common/unknown-values';
import { win32Windows } from './win32-windows';
import type { NativeCalls, RawWindow, WindowReader } from './window-reader';
import { x11Windows } from './x11-windows';

/** An answer, with the number of its question. */
export type FromWindowServer = { id: number; windows: RawWindow[] } | { id: number; error: string };

interface WindowPort {
  onMessage: (hear: (message: unknown) => void) => void;
  postMessage: (message: FromWindowServer) => void;
}

/** The reader of a system. The system's library is opened at the first question, so that what is wrong with it is an answer. */
export function readerFor(platform: string, open: () => NativeCalls): WindowReader {
  let reader: WindowReader | null = null;
  return () => {
    reader ??= (platform === 'win32' ? win32Windows : x11Windows)(open());
    return reader();
  };
}

export function serveWindows(port: WindowPort, read: WindowReader): void {
  port.onMessage((message) => {
    const id = Number(fieldOf(message, 'id'));
    try { port.postMessage({ id, windows: read() }); } catch (err) { port.postMessage({ id, error: messageOf(err) }); }
  });
}
