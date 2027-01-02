// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows offer beside their own pages: the keyboard shortcuts (shortcuts-store.ts), the
// new untitled file and what is asked before unsaved text is lost (app/untitled-window.ts,
// app/unsaved-close.ts), Markdown files opened from the system (app/open-with.ts), a pull
// request's page (app/web-window.ts), the terminal's Commands palette (app/commands-window.ts)
// and the Improve prompt window (app/prompt-improver-window.ts). Made in that order; main.ts's
// state is read when a page asks. Moved from main.ts unchanged.

import { app, BrowserWindow } from 'electron';
import type { BrowserWindow as BrowserWindowType, WebContents } from 'electron';
import * as appPaths from '../app-paths';
import { createPromptImproverWindows } from '../prompt-improver-windows';
import { createOpenWith, filesFromArgv } from './open-with';
import type { OpenWithDeps } from './open-with';
import { PlaceAsker } from './place-asker';
import { createPromptImproverWindow } from './prompt-improver-window';
import type { PromptImproverWindowDeps } from './prompt-improver-window';
import { createWebWindow } from './web-window';
import type { WebWindowDeps } from './web-window';
import type { CommandsWindowModule, ElectronMain } from '../main-types';
import { offerShortcuts } from '../remote-shortcuts';
import type { ShortcutsModule } from '../shortcuts-store-types';
import type { UnsavedCloseDeps, UnsavedCloseModule, UntitledDeps, UntitledWindowsModule } from './untitled-types';

type Windows = ReturnType<typeof import('./own-windows').createOwnWindows>;
type AddSink = Parameters<CommandsWindowModule['createCommandsWindow']>[1];

export interface PageToolsDeps {
  ipcMain: ElectronMain['ipcMain'];
  dialog: ElectronMain['dialog'];
  addSink: AddSink;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  drafts: UnsavedCloseDeps['drafts'];
  webPage: WebWindowDeps['webPage'];
  windows: Windows;
  /** main.ts's modules that stay CommonJS, so it requires them. */
  createShortcuts: ShortcutsModule['createShortcuts'];
  UntitledWindows: UntitledWindowsModule['UntitledWindows'];
  UnsavedClose: UnsavedCloseModule['UnsavedClose'];
  createCommandsWindow: CommandsWindowModule['createCommandsWindow'];
  mainWindow: () => BrowserWindowType | null;
  /** The app is not quitting after all. */
  stay: () => void;
  projectsRoot: () => string;
  /** The kind of the window a page is in (app/window-pin.ts, made after these). */
  toolWindowKindOf: (page: WebContents) => string | null;
  openedFiles: OpenWithDeps['openedFiles'];
  readOpenedFilesState: OpenWithDeps['readOpenedFilesState'];
  saveOpenedFilesState: OpenWithDeps['saveOpenedFilesState'];
  emit: (channel: string, ...args: unknown[]) => void;
  log: OpenWithDeps['log'];
  sessionWindows: () => PromptImproverWindowDeps['sessionWindows'];
}

/** The window a page is shown in. */
const windowOfPage = (page: WebContents) => BrowserWindow.fromWebContents(page);

// The keyboard shortcuts, told to every window and paired device as they change, and a new untitled file by its shortcut in any page.
function createClosing(deps: PageToolsDeps) {
  const { ipcMain, dialog, getSetting, setSetting, drafts, mainWindow, projectsRoot, toolWindowKindOf } = deps;
  const isMac = process.platform === 'darwin';
  const shortcuts = deps.createShortcuts({
    getSetting,
    setSetting,
    mac: isMac,
    emit: (channel, ...args) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, ...args);
      deps.emit('computer-shortcuts-changed');
    },
  });
  shortcuts.register(ipcMain);
  offerShortcuts({ shortcuts, isMac });
  const places = new PlaceAsker(ipcMain);
  const isPlace: UntitledDeps['isPlace'] = (page) => /^(session$|project-)/.test(String(toolWindowKindOf(page)));
  const untitled = new deps.UntitledWindows(ipcMain, {
    files: deps.windows.viewerWindows,
    dialog,
    places,
    mainWindow,
    isFor: shortcuts.isFor,
    projectsRoot,
    isPlace,
  });
  const unsavedClose = new deps.UnsavedClose({ app, dialog, drafts, mainWindow, windowOf: windowOfPage, stay: deps.stay, ipcMain, untitled });
  return { places, isPlace, unsavedClose };
}

// Markdown files opened with Axiboard from the system. Each one goes at the top of the Files tab's opened files
// and opens in a file window; the main window stays as it is. macOS hands a file over as an event, also before
// the app is ready (the files wait for ready); Windows and Linux on the command line, read at ready and at a
// second launch.
function createFilesOpening(deps: PageToolsDeps) {
  const { openedFiles, readOpenedFilesState, saveOpenedFilesState, emit, log, dialog, mainWindow } = deps;
  const { openFileWindow } = deps.windows.viewerWindows;
  const openWith = createOpenWith(() => ({ openedFiles, readOpenedFilesState, saveOpenedFilesState, openFileWindow, emit, log, dialog, mainWindow: mainWindow() }));
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    openWith.open([filePath]);
  });
  /** At ready, once the main window is made: the files that came before, and those of the first launch's command line. */
  const openLaunchFiles = () => {
    openWith.ready();
    openWith.open(filesFromArgv(process.argv, { defaultApp: process.defaultApp, cwd: process.cwd() }));
  };
  /** A second launch: the files it names open here (Open with on Windows and Linux). Whether it named any. */
  const openSecondLaunch = (argv: string[], workingDirectory: string): boolean => {
    const files = filesFromArgv(argv, { defaultApp: process.defaultApp, cwd: workingDirectory });
    if (files.length) openWith.open(files);
    return files.length > 0;
  };
  return { openLaunchFiles, openSecondLaunch };
}

export function createPageTools(deps: PageToolsDeps) {
  const { ipcMain, addSink, webPage, mainWindow, sessionWindows } = deps;
  const { bringForward, createPageWindow } = deps.windows;
  const closing = createClosing(deps);
  const opening = createFilesOpening(deps);
  // A pull request's page on GitHub in a window of its own.
  const { webWindows } = createWebWindow(ipcMain, () => ({ webPage, bringForward, createPageWindow, appPaths }));
  // The terminal's Commands palette in a window of its own.
  const { commandsWindows, insertInChat } = deps.createCommandsWindow(ipcMain, addSink, () => ({ bringForward, createPageWindow, appPaths, mainWindow: mainWindow() }));
  // The Improve prompt window, for the session it was opened for (prompt-improver-windows.ts).
  const { promptImproverWindows } = createPromptImproverWindow(ipcMain, { createPromptImproverWindows, bringForward }, () => ({
    createPageWindow,
    appPaths,
    sessionWindows: sessionWindows(),
    mainWindow: mainWindow(),
  }));
  return { ...closing, ...opening, windowOfPage, webWindows, commandsWindows, insertInChat, promptImproverWindows };
}
