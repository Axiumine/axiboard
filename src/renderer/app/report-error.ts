// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's errors that nobody caught, in the app's log: a view that failed to
// draw, a script error, a rejected promise, a start step that threw. The page
// sends them to the main process with no answer awaited (reportPageError, which
// cuts and counts them); the console gets them too, where the page's own tools
// show them.

import type { WindowApi } from '../../common/ipc/types';

/** What an entry is about: the log line names it. */
export type PageErrorKind = 'render' | 'script' | 'promise' | 'step';

const text = (value: unknown): string => {
  if (value instanceof Error) return value.message || value.name;
  return typeof value === 'string' ? value : String(value);
};

/** The preload's api as far as the log goes: a page loaded without it (a test, a bundle on its own) has none. */
const logChannel = (): Partial<Pick<WindowApi, 'reportPageError'>> | undefined => window.api;

/** Reports an error with `where` it happened (a step's name, a file and line). Never throws: it runs where nothing else could report. */
export function reportError(kind: PageErrorKind, error: unknown, where = ''): void {
  console.error(where ? `[page] ${kind} (${where})` : `[page] ${kind}`, error);
  try {
    logChannel()?.reportPageError?.({ kind, where, message: text(error), stack: error instanceof Error ? error.stack : undefined });
  } catch (sendError) {
    console.error('[page] the error could not be sent to the log', sendError);
  }
}

/** The browser reports this one when a ResizeObserver defers a change to the next frame: nothing failed. */
const BENIGN = /^ResizeObserver loop/;

let installed = false;

/** Reports the page's uncaught script errors and unhandled rejections, once however many islands ask. */
export function installErrorReports(): void {
  // A world with no window events (a test's stand-in for the window) has nothing to listen to.
  if (installed || typeof window.addEventListener !== 'function') return;
  installed = true;
  window.addEventListener('error', (event: Omit<ErrorEvent, 'error'> & { error?: unknown }) => {
    if (BENIGN.test(event.message)) return;
    const file = event.filename.split('/').pop();
    reportError('script', event.error ?? event.message, file ? `${file}:${event.lineno}:${event.colno}` : '');
  });
  window.addEventListener('unhandledrejection', (event: { reason?: unknown }) => reportError('promise', event.reason));
}
