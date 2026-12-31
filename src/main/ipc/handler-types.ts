// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the tool domains' ipc/<domain>.ts modules share: Electron's
// ipcMain as they use it, and the wrappers main.js puts around a handler
// (guarded, guardedEvent), which stay main.js's and are handed in when the
// module registers its handlers.

import type { BrowserWindow, MessageBoxOptions, MessageBoxReturnValue, OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue } from 'electron';

/** A method of another module as a handler calls it: with what a page sent, which that module checks itself. */
export type Method<R = unknown> = { call(...args: unknown[]): R }['call'];

/**
 * `F` of another module, held by a handler's deps and taken out of them on its own: what the page sent goes to it
 * unchecked, so the module's own parameters may be narrower than `F`'s, as they may be for a method.
 */
export type Checked<F extends (...args: never[]) => unknown> = { call(...args: Parameters<F>): ReturnType<F> }['call'];

/** A dialog's parent: the window that asks (a BrowserWindow, by the id it has), or none. */
type Parent = Pick<BrowserWindow, 'id'> | null | undefined;

/** Electron's dialogs, with the window that asks; with none (null or undefined) a dialog has no parent, which Electron's own types do not say. */
export interface Dialogs {
  showMessageBox(window: Parent, options: MessageBoxOptions): Promise<MessageBoxReturnValue>;
  showMessageBox(options: MessageBoxOptions): Promise<MessageBoxReturnValue>;
  showOpenDialog(window: Parent, options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
  showSaveDialog(window: Parent, options: SaveDialogOptions): Promise<SaveDialogReturnValue>;
}

/** How a save answers the page. */
export type Saved = { ok: true } | { ok: false; error: string | undefined };

/** A listener as ipcMain takes it; the event comes first. */
export type Listener = (...args: never[]) => unknown;

/** Electron's ipcMain, as the modules use it (wrapped by ipc-registry.install). */
export interface IpcMainLike {
  handle(channel: string, listener: Listener): unknown;
  on(channel: string, listener: Listener): unknown;
}

/** main.js's guarded(): the event dropped, an error logged and answered as { error }. */
export type Guarded = <A extends unknown[]>(fn: (...args: A) => unknown) => (event: unknown, ...args: A) => Promise<unknown>;

/** main.js's guardedEvent(): guarded, for a handler that needs the window that asked. */
export type GuardedEvent = <E, A extends unknown[]>(fn: (event: E, ...args: A) => unknown) => (event: E, ...args: A) => Promise<unknown>;

/** The wrappers main.js hands to a module when it registers its handlers. */
export interface Wrappers {
  guarded: Guarded;
  guardedEvent: GuardedEvent;
}
