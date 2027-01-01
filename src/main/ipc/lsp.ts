// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's language servers (lsp/): a file opened, a message to its server,
// a server closed, restarted, switched on or off, the servers a project has,
// a rename's edits to files no editor has open; and the editor's Format
// Document (formatter.js) and Go to Definition through the code graph. One
// process per window, folder and server (lsp/manager.js). Moved from main.js
// unchanged; register() is called where main.js registered the handlers, and
// main.js's state is read through `get` when an editor asks.

import type { BrowserWindow, MessageBoxOptions, WebContents } from 'electron';
import type { Dialogs, IpcMainLike, Wrappers } from './handler-types';
import { messageIn } from '../../common/unknown-values';
import type { GraphDefinitionDeps } from '../lsp/graph-definition';
import { registerNavigation } from './editor-navigation';

/** The window that asks. A client in this process with no window (Axiboard Server's interface) says which one it is. */
type IpcEvent = { sender: WebContents; owner?: undefined } | { sender?: undefined; owner: number };

const ownerOf = (event: IpcEvent): number => (event.sender ? event.sender.id : event.owner);

type FolderOf = GraphDefinitionDeps['folderOf'];

export interface LspDeps {
  lspManager: {
    open(request: { ownerId: number; filePath: unknown }): Promise<unknown>;
    fromClient(ownerId: number, sessionId: unknown, message: unknown): unknown;
    close(ownerId: number, sessionId: unknown): Promise<unknown>;
    restart(ownerId: number, sessionId: unknown): unknown;
  };
  lspProjects: {
    summary(projectId: unknown, options?: { detect: boolean }): unknown;
    setEnabled(projectId: unknown, serverId: unknown, on: unknown): unknown;
    redetect(projectId: unknown): Promise<unknown>;
    folderOf: FolderOf;
  };
  watchLspOwner: (sender: WebContents) => void;
  languageServersOn(): boolean;
  settingsPatcher: { patch(scope: string, patch: object): Promise<{ ok?: boolean }> };
  lspEdits: {
    textsOf(fileEdits: unknown): ReadonlyMap<string, string>;
    writeFileEdits(fileEdits: unknown, options: { folderOf: FolderOf; asRead: ReadonlyMap<string, string> }): unknown;
  };
  formatter: { format(request: unknown): unknown };
  findDefinitionInGraph(
    context: {
      folderOf: FolderOf;
      query(projectId: unknown, folder: unknown, tool: unknown, args: unknown): unknown;
      readText?(filePath: string): Promise<string | null>;
    },
    filePath: unknown,
    word: unknown,
  ): unknown;
  knowledge: { query(projectId: unknown, folder: unknown, tool: unknown, args: unknown): unknown };
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  mainWindow: BrowserWindow | null;
  dialog: Pick<Dialogs, 'showMessageBox'>;
  log: { error(...args: unknown[]): void };
}

export function register(ipcMain: IpcMainLike, { guarded, guardedEvent }: Wrappers, get: () => LspDeps): void {
  ipcMain.handle('lsp-open', async (event: IpcEvent, filePath: unknown) => {
    const { watchLspOwner, lspManager, log } = get();
    try {
      if (event.sender) watchLspOwner(event.sender);
      return await lspManager.open({ ownerId: ownerOf(event), filePath });
    } catch (err) {
      log.error('[lsp] open', err);
      return { unavailable: 'error', error: messageIn(err) };
    }
  });
  ipcMain.on('lsp-send', (event: IpcEvent, sessionId: unknown, message: unknown) => get().lspManager.fromClient(ownerOf(event), sessionId, message));
  ipcMain.handle('lsp-close', async (event: IpcEvent, sessionId: unknown) => {
    await get().lspManager.close(ownerOf(event), sessionId);
    return { ok: true };
  });
  ipcMain.handle('lsp-restart', (event: IpcEvent, sessionId: unknown) => get().lspManager.restart(ownerOf(event), sessionId));
  registerProjectServers(ipcMain, guarded, get);
  registerFileChanges(ipcMain, { guarded, guardedEvent }, get);
  // Definitions, usages and implementations through the code graph (editor-navigation.ts).
  registerNavigation(ipcMain, guarded, get);
}

/** Which language servers there are, and which a project has on. */
function registerProjectServers(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => LspDeps): void {
  ipcMain.handle(
    'lsp-project-servers',
    guarded((projectId: unknown) => get().lspProjects.summary(projectId, { detect: get().languageServersOn() })),
  );
  ipcMain.handle('get-language-servers', () => get().languageServersOn());
  ipcMain.handle(
    'set-language-servers',
    guarded(async (on: unknown) => {
      const result = await get().settingsPatcher.patch('global', { languageServers: !!on });
      return result.ok ? { ok: true, on: !!on } : result;
    }),
  );
  ipcMain.handle(
    'set-project-lsp-server',
    guarded((projectId: unknown, serverId: unknown, on: unknown) => get().lspProjects.setEnabled(projectId, serverId, on)),
  );
  ipcMain.handle(
    'lsp-detect',
    guarded(async (projectId: unknown) => {
      await get().lspProjects.redetect(projectId);
      return get().lspProjects.summary(projectId);
    }),
  );
}

/** The question before a rename changes files no editor has open: eight of them named, the others counted. */
function applyQuestion(title: string, files: string[]): MessageBoxOptions {
  const shown = files.slice(0, 8).map((f) => `• ${f}`);
  if (files.length > shown.length) shown.push(`+ ${files.length - shown.length} more`);
  const one = files.length === 1;
  return {
    type: 'question',
    message: `${title} also in ${files.length} file${one ? '' : 's'} that ${one ? 'is' : 'are'} not open?`,
    detail: `${shown.join('\n')}\n\nThe files are changed on disk.`,
    buttons: ['Change Them', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

/** The window a question is asked over: the one that asked, else the main one. */
function askingWindow({ BrowserWindow, mainWindow }: LspDeps, event: IpcEvent | null | undefined): ReturnType<LspDeps['BrowserWindow']['fromWebContents']> {
  const sender = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
  return sender && !sender.isDestroyed() ? sender : mainWindow;
}

/** What changes files: a rename's edits to files no editor has open, and Format Document. */
function registerFileChanges(ipcMain: IpcMainLike, { guarded, guardedEvent }: Wrappers, get: () => LspDeps): void {
  // A rename's edits to files no editor has open, written here (only inside a project's folders).
  ipcMain.handle(
    'lsp-apply-edits',
    guardedEvent(async (event: IpcEvent | null | undefined, fileEdits: Record<string, unknown> | null | undefined, { title = 'Rename' }: { title?: string } = {}) => {
      const deps = get();
      const { dialog, lspEdits, lspProjects } = deps;
      const files = Object.keys(fileEdits || {});
      if (!files.length) return { ok: true, files: 0 };
      const win = askingWindow(deps, event);
      const options = applyQuestion(title, files);
      // Read before the question, which may stand for long while agents write.
      const asRead = lspEdits.textsOf(fileEdits);
      const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
      if (response !== 0) return { cancelled: true };
      return lspEdits.writeFileEdits(fileEdits, { folderOf: (f) => lspProjects.folderOf(f), asRead });
    }),
  );
  // Format Document and Format Selection (formatter.js): the project's Prettier, else the app's.
  ipcMain.handle(
    'editor-format',
    guarded((request: unknown) => get().formatter.format(request || {})),
  );
}
