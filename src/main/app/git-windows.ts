// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git History's Compare and one file of it, each in a window of its own:
// what a page may ask to open, checked and trimmed. Moved from main.js
// unchanged; createGitWindows is made where main.js had them and registers
// their handlers there, and they read main.js's state through `get` when a
// page asks.

import type { BrowserWindow } from 'electron';
import { logLoad } from './page-load';
import type { PageWindowSpec } from './page-windows';
import { isList, textOr } from '../../common/unknown-values';
import { splitVcsId } from '../../../shared/src/vcs-id';

interface GitFile {
  kind?: unknown;
  path?: unknown;
  oldPath?: unknown;
  fromRev?: unknown;
  toRev?: unknown;
  status?: unknown;
  label?: unknown;
  subject?: unknown;
}

export interface GitWindowsDeps {
  createPageWindow: (kind: string, spec: PageWindowSpec, options: { offset: number }) => BrowserWindow;
  appPaths: { page(name: string): string };
  bringForward?: (win: BrowserWindow) => void;
  /** Keep git-graph-repo-changed coming for a repository (git-graph-service ensureRepoWatch). */
  watchRepo?: (dir: string) => unknown;
}

/** What a window that lives on events adds to the main process's send (main.js addSink). */
type AddSink = (sink: (channel: string, args: unknown[]) => void) => unknown;

// The events the Changes window lives on: a change in its repository, the
// progress of a pull or a commit there, and a file saved in the app.
export const GIT_CHANGES_WINDOW_EVENTS = new Set(['git-graph-repo-changed', 'git-graph-action-progress', 'projects-changed', 'file-changed']);
// A repository's watch stops after 15 idle minutes: an open window keeps it.
const GIT_CHANGES_WATCH_MS = 4 * 60 * 1000;

/** The project a window shows, on its Git or its Mercurial tab. */
function windowOf(id: string): { projectWindow: string; tab: string } {
  const { vcs, projectId } = splitVcsId(id);
  return { projectWindow: projectId, tab: vcs };
}

/** The i-th entry of what a page sent as a list, or '' for none. */
const textAt = (list: unknown, i: number): unknown => (isList(list) && list[i]) || '';

type Get = () => GitWindowsDeps;

/** A text a page sent, not empty and at most `max` long. */
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && value.length <= max;

/** What a page sent to be shown, as text ('' for nothing) and cut to `max`. */
const shownText = (value: unknown, max: number): string => textOr(value).slice(0, max);

// --- The Git History's Compare in a window of its own ---
// From the toolbar of the History or the Compare popup (git-graph-compare.js):
// index.html again, as a project window that shows only the comparison of
// 2 to 4 commits, oldest first. Not opened again at the next start, and
// without the events of a project's page: the commits it compares fix what
// it shows. They close with the main window.
const GIT_COMPARE_WINDOW_SPEC = { title: 'Compare', width: 1280, height: 820, minWidth: 640, minHeight: 420, onTop: false };
const GIT_COMPARE_HASH = /^(#uncommitted|[0-9a-f]{4,64})$/i;

const isCompareHash = (hash: unknown): hash is string => typeof hash === 'string' && GIT_COMPARE_HASH.test(hash);

/** The 2 to 4 commits a page asked to compare; null when that is not what it sent. */
function comparedHashes(hashes: unknown): string[] | null {
  if (!isList(hashes) || hashes.length < 2 || hashes.length > 4) return null;
  return hashes.every(isCompareHash) ? hashes : null;
}

function compareWindowsOf(get: Get) {
  const compareWindows = new Set<BrowserWindow>();

  function openGitCompareWindow(projectId: unknown, repoPath: unknown, ...shown: unknown[]): boolean {
    const [compared, labels, subjects] = shown;
    const { createPageWindow, appPaths } = get();
    if (!isText(projectId, 200) || !isText(repoPath, 4096)) return false;
    const hashes = comparedHashes(compared);
    if (!hashes) return false;
    const names = hashes.map((_, i) => String(textAt(labels, i)).slice(0, 60));
    const titles = hashes.map((_, i) => String(textAt(subjects, i)).slice(0, 200));
    const win = createPageWindow('git-compare', GIT_COMPARE_WINDOW_SPEC, { offset: 24 * compareWindows.size });
    compareWindows.add(win);
    logLoad(
      win.loadFile(appPaths.page('index.html'), {
        query: { ...windowOf(projectId), compare: JSON.stringify({ repo: repoPath, hashes, labels: names, subjects: titles }) },
      }),
      'the compare window',
    );
    win.on('closed', () => compareWindows.delete(win));
    return true;
  }

  return { compareWindows, openGitCompareWindow };
}

// --- A file of the Git History in a window of its own ---
// From the file open in a record of the History (project-git-graph-view.js
// gitGraphOpenFileWindow): index.html again, as a project window that shows
// only that file's diff (or the file at a revision), which can stay above the
// others with its pin. A new window at each click, a little lower and to the
// right of the one before. Not opened again at the next start; they close
// with the main window.
const GIT_FILE_WINDOW_SPEC = { title: 'Diff', width: 1100, height: 780, minWidth: 520, minHeight: 360, onTop: false };
const GIT_FILE_FROM_REV = /^([0-9a-f]{4,64}\^?|HEAD)$/i;
const GIT_FILE_TO_REV = /^[0-9a-f]{4,64}$/i;
const GIT_FILE_KINDS = new Set(['diff', 'working', 'revision']);

/** The file's path, and the one it had before a rename; null when either is no path. */
function pathsOf(file: GitFile): { path: string; oldPath: string | null } | null {
  if (!isText(file.path, 4096)) return null;
  const before = file.oldPath ?? null;
  if (before !== null && (typeof before !== 'string' || before.length > 4096)) return null;
  return { path: file.path, oldPath: before || null };
}

/** A revision a page named: null for none, undefined for what is not one. */
function revisionOf(value: unknown, form: RegExp): string | null | undefined {
  if (value === null || value === undefined) return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one of the two forms of a revision above: anchored, 64 characters at most
  return typeof value === 'string' && form.test(value) ? value : undefined;
}

/** The revisions a file is shown at, when both are sound and the one its kind needs is there. */
function revisionsOf(file: GitFile, kind: string): { fromRev: string | null; toRev: string | null } | null {
  const fromRev = revisionOf(file.fromRev, GIT_FILE_FROM_REV);
  const toRev = revisionOf(file.toRev, GIT_FILE_TO_REV);
  if (fromRev === undefined || toRev === undefined) return null;
  const needed = kind === 'revision' ? toRev : fromRev;
  return needed ? { fromRev, toRev } : null;
}

const statusOf = (status: unknown): string | null => (typeof status === 'string' && /^[a-z]{1,20}$/.test(status) ? status : null);

/** The file a window shows, checked and trimmed; null when it is not one. */
function gitFileWindowSpec(file: GitFile | null | undefined) {
  if (!file || typeof file !== 'object') return null;
  const kind = typeof file.kind === 'string' && GIT_FILE_KINDS.has(file.kind) ? file.kind : null;
  if (!kind) return null;
  const paths = pathsOf(file);
  const revisions = paths && revisionsOf(file, kind);
  if (!paths || !revisions) return null;
  return {
    kind,
    ...paths,
    status: statusOf(file.status),
    ...revisions,
    label: shownText(file.label, 60),
    subject: shownText(file.subject, 200),
  };
}

function fileWindowsOf(get: Get) {
  const fileWindows = new Set<BrowserWindow>();

  function openGitFileWindow(projectId: unknown, repoPath: unknown, file: GitFile | null | undefined): boolean {
    const { createPageWindow, appPaths } = get();
    if (!isText(projectId, 200) || !isText(repoPath, 4096)) return false;
    const spec = gitFileWindowSpec(file);
    if (!spec) return false;
    const win = createPageWindow('git-file', GIT_FILE_WINDOW_SPEC, { offset: 24 * fileWindows.size });
    fileWindows.add(win);
    logLoad(
      win.loadFile(appPaths.page('index.html'), {
        query: { ...windowOf(projectId), file: JSON.stringify({ repo: repoPath, ...spec }) },
      }),
      'the git file window',
    );
    win.on('closed', () => fileWindows.delete(win));
    return true;
  }

  return { fileWindows, openGitFileWindow, gitFileWindowSpec };
}

// --- The Uncommitted Changes of a repository in a window of their own ---
// From the head of the History's Uncommitted Changes: index.html again, as a
// project window that shows only the Changes of that repository (staging,
// the diff by hunk and by line, Commit), read again at each change git
// reports there. One window per project and repository: asked again, it
// comes forward. Not opened again at the next start; they close with the
// main window.
const GIT_CHANGES_WINDOW_SPEC = { title: 'Changes', width: 1200, height: 820, minWidth: 560, minHeight: 380, onTop: false };

function changesWindowsOf(get: Get, addSink: AddSink | null) {
  const changesWindows = new Map<string, BrowserWindow>(); // `${projectId}\n${repoPath}` → its window

  if (addSink) {
    addSink((channel: string, args: unknown[]) => {
      if (!GIT_CHANGES_WINDOW_EVENTS.has(channel)) return;
      for (const win of changesWindows.values()) if (!win.isDestroyed()) win.webContents.send(channel, ...args);
    });
  }

  function openGitChangesWindow(projectId: unknown, repoPath: unknown): boolean {
    const { createPageWindow, appPaths, bringForward, watchRepo } = get();
    if (!isText(projectId, 200) || !isText(repoPath, 4096)) return false;
    const key = `${projectId}\n${repoPath}`;
    const open = changesWindows.get(key);
    if (open && !open.isDestroyed()) {
      if (bringForward) bringForward(open);
      else open.focus();
      return true;
    }
    const win = createPageWindow('git-changes', GIT_CHANGES_WINDOW_SPEC, { offset: 24 * changesWindows.size });
    changesWindows.set(key, win);
    logLoad(
      win.loadFile(appPaths.page('index.html'), {
        query: { ...windowOf(projectId), changes: JSON.stringify({ repo: repoPath }) },
      }),
      'the changes window',
    );
    const watch = (): void => {
      try {
        Promise.resolve(watchRepo?.(repoPath)).catch(() => {});
      } catch {
        /* no watch: Refresh still reads */
      }
    };
    watch();
    const keepWatching = setInterval(watch, GIT_CHANGES_WATCH_MS);
    win.on('closed', () => {
      clearInterval(keepWatching);
      if (changesWindows.get(key) === win) changesWindows.delete(key);
    });
    return true;
  }

  return { changesWindows, openGitChangesWindow };
}

export function createGitWindows(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: Get, addSink: AddSink | null = null) {
  const compare = compareWindowsOf(get);
  const files = fileWindowsOf(get);
  const changes = changesWindowsOf(get, addSink);
  ipcMain.handle('open-git-compare-window', (_event: unknown, projectId: unknown, repoPath: unknown, ...shown: unknown[]) => compare.openGitCompareWindow(projectId, repoPath, ...shown));
  ipcMain.handle('open-git-file-window', (_event: unknown, projectId: unknown, repoPath: unknown, file: GitFile | null | undefined) => files.openGitFileWindow(projectId, repoPath, file));
  ipcMain.handle('open-git-changes-window', (_event: unknown, projectId: unknown, repoPath: unknown) => changes.openGitChangesWindow(projectId, repoPath));
  return { ...compare, ...files, ...changes };
}
