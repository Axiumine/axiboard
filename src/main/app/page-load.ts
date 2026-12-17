// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A window loads its page without waiting for it. A load that fails (the page
// file is missing, the window went away first) rejects its promise, and nobody
// is there to catch it: it is logged with the name of the window instead.

/** Logs the failure of `load`, the promise of a window's loadFile, under the window's name. */
export function logLoad(load: PromiseLike<unknown>, name: string): void {
  Promise.resolve(load).catch((err: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the logger main passes everywhere (electron-log), read when it is needed
    (require('electron-log') as typeof import('electron-log')).warn(`[window] ${name} did not load`, err);
  });
}
