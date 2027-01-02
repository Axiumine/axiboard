// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files as the viewer panels, the editor and the Files tab use them: an MCP
// diff answered, the file references of a terminal and a document resolved, a
// file opened in its app, shared (macOS) or read for a panel, git's staged copy
// to mark changes against, a project folder listed, an entry renamed, trashed,
// made, duplicated or pasted, a file's timeline, "Open With…", search and
// replace across a folder, and a file read or saved. Moved from main.js
// unchanged, with explorerAction, which only these handlers used; register()
// is called where main.js registered the handlers, and main.js's state is read
// through `get` when a page asks.

import type { BrowserWindow, Shell, WebContents } from 'electron';
import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import type { Checked, Dialogs, IpcMainLike } from './handler-types';
import { fieldOf, fieldsOf, messageIn, textOr } from '../../common/unknown-values';
import type { TimelineNames } from '../file-timeline';
import { savePanelFile } from '../panel-save';
import type { PanelSaveOptions } from '../panel-save';
import { savingChosen } from '../text-line-ends';
import { listFileNames } from '../quick-open';

interface IpcEvent {
  sender: WebContents;
}

/** What a file operation answers: spread into the handler's answer, then followed by the drafts. */
type Done = object;

interface TrashQuestion {
  title: string;
  detail: string;
  confirm: string;
}

export interface FilesDeps {
  resolvePendingDiff(sessionId: unknown, diffId: unknown, action: unknown, editedContent: unknown): unknown;
  resolveTerminalFiles(references: unknown, context: unknown): unknown;
  resolveDocumentLink(reference: unknown, fromFile: unknown): unknown;
  openFileExternally: Checked<(filePath: unknown, projectRoot: unknown, shell: Shell) => Promise<Done & { unconfirmed?: true }>>;
  shell: Shell;
  log: { warn(...args: unknown[]): void };
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  ShareMenu: new (options: { filePaths: string[] }) => { popup(options: object): void };
  shareFile: Checked<(filePath: unknown, options: { share(file: string): void }) => Done>;
  readPreviewFile: Checked<(filePath: unknown, projectRoot?: unknown, options?: { withVersion?: boolean }) => Done>;
  stagedVersion(filePath: unknown): Promise<unknown>;
  listProjectDirectory: Checked<(projectPath: unknown, relativePath: unknown) => unknown>;
  manageProjectEntry: Checked<
    (
      projectPath: unknown,
      relativePath: unknown,
      request: { action: unknown; newName?: unknown },
      options: {
        shell: Shell;
        confirmTrash(filePath: string, isDirectory: boolean): Promise<boolean>;
      },
    ) => Promise<Done>
  >;
  dialog: Pick<Dialogs, 'showMessageBox' | 'showOpenDialog'>;
  mainWindow: BrowserWindow | null;
  path: Pick<typeof PathModule, 'basename' | 'isAbsolute' | 'relative' | 'resolve' | 'dirname'>;
  drafts: { follow(result: unknown): void };
  trashProjectEntries: Checked<
    (
      projectPath: unknown,
      relativePaths: unknown,
      options: {
        shell: Shell;
        confirm(entries: unknown): Promise<boolean>;
      },
    ) => Promise<Done>
  >;
  FileSelection: { trashQuestion(entries: unknown, options: { platform: string }): TrashQuestion };
  createProjectEntry(projectPath: unknown, folderRelative: unknown, name: unknown, kind: unknown): Done;
  duplicateProjectEntry(projectPath: unknown, relativePath: unknown): Promise<Done>;
  pasteProjectEntry: Checked<(source: { projectPath: unknown; relativePath: unknown }, target: { projectPath: unknown; folderRelative: unknown }, mode: unknown) => Promise<Done>>;
  fileTimeline: {
    getFileTimeline(projectPath: unknown, relativePath: unknown): Done;
    getFileTimelineDiff(projectPath: unknown, relativePath: unknown, hash: unknown, names: TimelineNames): Done;
    getFileAtCommit(projectPath: unknown, relativePath: unknown, hash: unknown, repoPath: unknown): Done;
  };
  resolveProjectEntry: Checked<(root: unknown, relativePath?: string) => { root: string; resolved: string }>;
  fs: Pick<typeof FsModule, 'readFileSync' | 'realpathSync' | 'statSync' | 'existsSync' | 'writeFileSync'>;
  execFile: Checked<(file: string, args: string[], callback: (err: Error | null, stdout: string, stderr: string) => void) => unknown>;
  projectSearch: { search(root: string, options: unknown): unknown; replace(root: string, options: unknown): unknown };
  /** read-project-file asks for the file's version too, as read-file-for-panel has it: the editor of a project's file is told when it changed before a save. */
  readProjectFile: Checked<(projectPath: unknown, relativePath: unknown, options?: { withVersion?: boolean }) => Done>;
}

/** `answer` as an async handler gives it: run at once, and what it throws is a rejection. */
const answered = <T>(answer: () => T): Promise<T> =>
  new Promise<T>((resolve) => {
    const given = answer();
    resolve(given);
  });

/** What reading a file for a panel or the editor answers: what was read, or why it could not be and the system's code. */
function fileAnswer(read: () => Done): object {
  try {
    return { ok: true, ...read() };
  } catch (err) {
    return { ok: false, error: messageIn(err), code: fieldOf(err, 'code') };
  }
}

/** Opens a file in its default application. The log names the file when the system does not answer or refuses. */
function openFileExternallyHandler(get: () => FilesDeps) {
  return async (_event: unknown, filePath: unknown, projectRoot: unknown) => {
    const { openFileExternally, shell, log } = get();
    try {
      const opened = await openFileExternally(filePath, projectRoot, shell);
      if (opened.unconfirmed) log.warn('[open-file-externally] the system did not say whether it opened the file in time:', filePath);
      return { ok: true, ...opened };
    } catch (err) {
      log.warn('[open-file-externally] could not open', filePath, messageIn(err));
      return { ok: false, error: messageIn(err) };
    }
  };
}

/** Finding files: Go to File's names, and search and replace across a folder's files, as VS Code's Search view does. */
function registerSearch(ipcMain: IpcMainLike, get: () => FilesDeps): void {
  ipcMain.handle('list-project-file-names', (_event: unknown, folders: unknown) => listFileNames(folders));
  ipcMain.handle('search-project-files', (_event: unknown, root: unknown, options: unknown) => get().projectSearch.search(textOr(root), options || {}));
  ipcMain.handle('replace-in-project-files', (_event: unknown, root: unknown, options: unknown) => get().projectSearch.replace(textOr(root), options || {}));
}

/** Moves one entry of a project to the Trash after a question, renames it, or does the other `action` to it. */
async function manageEntry(get: () => FilesDeps, ...[projectPath, relativePath, action, newName]: [projectPath: unknown, relativePath: unknown, action: unknown, newName: unknown]): Promise<object> {
  const { manageProjectEntry, shell, dialog, mainWindow, path, drafts } = get();
  try {
    const result = await manageProjectEntry(
      projectPath,
      relativePath,
      { action, newName },
      {
        shell,
        confirmTrash: async (filePath, isDirectory) => {
          const destination = process.platform === 'win32' ? 'Recycle Bin' : 'Trash';
          const choice = await dialog.showMessageBox(mainWindow, {
            type: 'question',
            message: `Move "${path.basename(filePath)}" to the ${destination}?`,
            detail: `${isDirectory ? 'The folder and its contents' : 'The file'} can be restored from the ${destination}. Open previews of this item will close; unsaved edits will be discarded.`,
            buttons: ['Cancel', `Move to ${destination}`],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          return choice.response === 1;
        },
      },
    );
    drafts.follow(result);
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: messageIn(err) };
  }
}

/** Several ticked entries of the Files tab to the Trash, after one question asked over the window that asked (a project window too). */
async function trashEntries(get: () => FilesDeps, event: IpcEvent | null | undefined, projectPath: unknown, relativePaths: unknown): Promise<object> {
  const { BrowserWindow, mainWindow, trashProjectEntries, shell, FileSelection, dialog, drafts } = get();
  try {
    const sender = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
    const win = sender && !sender.isDestroyed() ? sender : mainWindow;
    const result = await trashProjectEntries(projectPath, relativePaths, {
      shell,
      confirm: async (entries) => {
        const question = FileSelection.trashQuestion(entries, { platform: process.platform });
        const choice = await dialog.showMessageBox(win, {
          type: 'question',
          message: question.title,
          detail: question.detail,
          buttons: ['Cancel', question.confirm],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        });
        return choice.response === 1;
      },
    });
    drafts.follow(result);
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: messageIn(err) };
  }
}

/** A handler of the explorer: what `fn` answers with ok, or why it could not. */
const explorerAction =
  <A extends unknown[]>(fn: (...args: A) => Done | Promise<Done>) =>
  async (_event: unknown, ...args: A) => {
    try {
      return { ok: true, ...(await fn(...args)) };
    } catch (err) {
      return { ok: false, error: messageIn(err) };
    }
  };

/** The Files tab's explorer: new file or folder, duplicate, paste a copied or cut entry, and a file's timeline. */
function registerExplorer(ipcMain: IpcMainLike, get: () => FilesDeps): void {
  ipcMain.handle(
    'create-project-entry',
    explorerAction((projectPath: unknown, folderRelative: unknown, name: unknown, kind: unknown) => get().createProjectEntry(projectPath, folderRelative, name, kind)),
  );
  ipcMain.handle(
    'duplicate-project-entry',
    explorerAction((projectPath: unknown, relativePath: unknown) => get().duplicateProjectEntry(projectPath, relativePath)),
  );
  ipcMain.handle(
    'paste-project-entry',
    explorerAction(async (...[sourcePath, sourceRelative, targetPath, targetRelative, mode]: [sourcePath: unknown, sourceRelative: unknown, targetPath: unknown, targetRelative: unknown, mode: unknown]) => {
      const { pasteProjectEntry, drafts } = get();
      const result = await pasteProjectEntry({ projectPath: sourcePath, relativePath: sourceRelative }, { projectPath: targetPath, folderRelative: targetRelative }, mode);
      drafts.follow(result);
      return result;
    }),
  );
  ipcMain.handle(
    'get-file-timeline',
    explorerAction((projectPath: unknown, relativePath: unknown) => get().fileTimeline.getFileTimeline(projectPath, relativePath)),
  );
  ipcMain.handle(
    'get-file-timeline-diff',
    explorerAction((...[projectPath, relativePath, hash, repoPath, oldPath]: [projectPath: unknown, relativePath: unknown, hash: unknown, repoPath: string | undefined, oldPath: string | undefined]) => get().fileTimeline.getFileTimelineDiff(projectPath, relativePath, hash, { repoPath, oldPath })),
  );
  ipcMain.handle(
    'get-file-at-commit',
    explorerAction((projectPath: unknown, relativePath: unknown, hash: unknown, repoPath: unknown) => get().fileTimeline.getFileAtCommit(projectPath, relativePath, hash, repoPath)),
  );
}

/** The file of a project to open: only an existing file, inside the project's folder. */
function fileToOpen({ path, resolveProjectEntry, fs }: FilesDeps, filePath: unknown, projectRoot: unknown): string {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('File path must be absolute');
  const root = resolveProjectEntry(projectRoot).root;
  const { resolved } = resolveProjectEntry(root, path.relative(root, fs.realpathSync(filePath)));
  if (!fs.statSync(resolved).isFile()) throw new Error('Not a file');
  return resolved;
}

/** The application the user picks, or null when they cancel. */
async function pickApplication({ path, dialog, mainWindow }: FilesDeps, resolved: string): Promise<string | null> {
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: `Open ${path.basename(resolved)} with`,
    defaultPath: '/Applications',
    buttonLabel: 'Open',
    properties: ['openFile'],
    filters: [{ name: 'Applications', extensions: ['app'] }],
  });
  if (picked.canceled) return null;
  return picked.filePaths[0] || null;
}

const isApplication = ({ path, fs }: FilesDeps, app: unknown): app is string => typeof app === 'string' && path.isAbsolute(app) && /\.app$/i.test(app) && fs.existsSync(app);

function openIn({ execFile }: FilesDeps, app: string, resolved: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    execFile('open', ['-a', app, resolved], (err, _stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve()));
  });
}

/**
 * "Open With…": a file of a project in an application the user picks (macOS),
 * or in the one given (a recent pick). Only an existing file, only an .app.
 */
async function openWithApp(get: () => FilesDeps, filePath: unknown, projectRoot: unknown, appPath: unknown): Promise<Done> {
  const deps = get();
  if (process.platform !== 'darwin') throw new Error('Open With is only available on macOS');
  const resolved = fileToOpen(deps, filePath, projectRoot);
  let app = appPath;
  if (!app) {
    app = await pickApplication(deps, resolved);
    if (!app) return { cancelled: true };
  }
  if (!isApplication(deps, app)) throw new Error('Not an application');
  await openIn(deps, app, resolved);
  return { appPath: app, appName: deps.path.basename(app, '.app') };
}

/** What the viewer panels and the terminals use: a diff answered, references resolved, a file opened, shared or read. */
function registerViewers(ipcMain: IpcMainLike, get: () => FilesDeps): void {
  ipcMain.handle('mcp-diff-response', (_event: unknown, ...[sessionId, diffId, action, editedContent, eolChosen]: [sessionId: unknown, diffId: unknown, action: unknown, editedContent: unknown, eolChosen?: unknown]) => savingChosen(eolChosen, () => get().resolvePendingDiff(sessionId, diffId, action, editedContent)));

  ipcMain.handle('resolve-terminal-files', (_event: unknown, references: unknown, context: unknown) => get().resolveTerminalFiles(references, context));
  ipcMain.handle('resolve-document-link', (_event: unknown, reference: unknown, fromFile: unknown) => get().resolveDocumentLink(reference, fromFile));

  ipcMain.handle('open-file-externally', openFileExternallyHandler(get));

  // Share a viewer panel's file through the macOS share menu (AirDrop, Mail,
  // Messages and any app with a share extension). Other systems have no such menu.
  ipcMain.handle('share-file', (event: IpcEvent, filePath: unknown) => {
    const { BrowserWindow, shareFile, ShareMenu } = get();
    if (process.platform !== 'darwin') return { ok: false, error: 'Sharing files is only available on macOS' };
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      return { ok: true, ...shareFile(filePath, { share: (file) => new ShareMenu({ filePaths: [file] }).popup({ window }) }) };
    } catch (err) {
      return { ok: false, error: messageIn(err) };
    }
  });

  // With the file's version, which a save sends back to write only over the file that was read.
  ipcMain.handle('read-file-for-panel', (_event: unknown, filePath: unknown) =>
    answered(() => {
      const { readPreviewFile } = get();
      return fileAnswer(() => readPreviewFile(filePath, undefined, { withVersion: true }));
    }),
  );

  // What the file editor marks changed lines against: git's staged copy, or null.
  ipcMain.handle('get-file-change-base', async (_event: unknown, filePath: unknown) => ({ base: await get().stagedVersion(filePath) }));
}

export function register(ipcMain: IpcMainLike, get: () => FilesDeps): void {
  registerViewers(ipcMain, get);

  ipcMain.handle('list-project-directory', async (_event: unknown, projectPath: unknown, relativePath: unknown) => {
    const { listProjectDirectory } = get();
    try {
      return { ok: true, entries: await listProjectDirectory(projectPath, relativePath) };
    } catch (err) {
      return { ok: false, error: messageIn(err) };
    }
  });

  ipcMain.handle('manage-project-entry', (_event: unknown, ...[projectPath, relativePath, action, newName]: [projectPath: unknown, relativePath: unknown, action: unknown, newName: unknown]) => manageEntry(get, projectPath, relativePath, action, newName));

  ipcMain.handle('trash-project-entries', (event: IpcEvent | null | undefined, projectPath: unknown, relativePaths: unknown) => trashEntries(get, event, projectPath, relativePaths));

  registerExplorer(ipcMain, get);
  ipcMain.handle(
    'open-file-with-app',
    explorerAction((filePath: unknown, projectRoot: unknown, appPath: unknown) => openWithApp(get, filePath, projectRoot, appPath)),
  );

  registerSearch(ipcMain, get);

  ipcMain.handle('read-project-file', (_event: unknown, projectPath: unknown, relativePath: unknown) =>
    answered(() => {
      const { readProjectFile } = get();
      return fileAnswer(() => readProjectFile(projectPath, relativePath, { withVersion: true }));
    }),
  );

  ipcMain.handle('save-file-for-panel', (_event: unknown, filePath: string, content: string, options: PanelSaveOptions | null | undefined) => answered(() => savingChosen(fieldsOf(options)['eolChosen'], () => savePanelFile(get(), filePath, content, options))));
}
