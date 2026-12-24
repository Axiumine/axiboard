// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of untitled-window.ts and unsaved-close.ts, which stay CommonJS for
// main.ts to require (an export there would make esbuild treat them as ES modules).
import type { App, BrowserWindow, Dialog, WebContents } from 'electron';
import type { Press } from '../../common/shortcuts/keys';
import type { IpcMainLike } from '../ipc/handler-types';
import type { FileWindows } from './file-window';
import type { PlaceAsker } from './place-asker';

export interface UntitledDeps {
  files: FileWindows;
  mainWindow: () => BrowserWindow | null;
  /** Whether a page is a session's or a project's window: one that knows where the user is. */
  isPlace: (page: WebContents) => boolean;
  isFor: (id: 'new-untitled-file', press: Press, page: WebContents) => boolean;
  projectsRoot: () => string;
  places: Pick<PlaceAsker, 'ask'>;
  dialog: Pick<Dialog, 'showSaveDialog' | 'showMessageBox'>;
  /** How long a page has to say it got the question about its unsaved text. */
  ackMs?: number;
}

/** The untitled files' windows (untitled-window.ts says what each does). */
export interface UntitledWindowsLike {
  hear(page: WebContents): void;
  anyUnsaved(): boolean;
  settle(): Promise<boolean>;
}

export interface UntitledWindowsModule {
  UntitledWindows: new (ipcMain: IpcMainLike, deps: UntitledDeps) => UntitledWindowsLike;
}

/** An event that can be stopped, and says whether it was. */
export interface Stoppable {
  readonly defaultPrevented: boolean;
  preventDefault(): void;
}

export interface UnsavedCloseDeps {
  app: Pick<App, 'on' | 'quit'>;
  dialog: Pick<Dialog, 'showMessageBoxSync'>;
  windowOf: (page: WebContents) => BrowserWindow | null;
  drafts: { failed(): string[] };
  untitled: UntitledWindowsLike;
  /** What the pages say of an Overview that is not saved comes through it (unsaved-overviews.ts). */
  ipcMain: Pick<IpcMainLike, 'on'>;
  mainWindow: () => BrowserWindow | null;
  /** The app is not quitting after all. */
  stay: () => void;
}

/** What is asked before text would be lost (unsaved-close.ts says what each does). */
export interface UnsavedCloseLike {
  mayQuit(event: Stoppable): boolean;
  hold(win: BrowserWindow): void;
  thenInstall(install: () => void): Promise<void>;
}

export interface UnsavedCloseModule {
  UnsavedClose: new (deps: UnsavedCloseDeps) => UnsavedCloseLike;
}
