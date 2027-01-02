// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's editor in the main area: a tab for each file opened in it
// (editor-tabs.ts), or a window of its own (main.js openFileWindow). The view
// (files-view.tsx) gives what it needs of the page and of the list.
import { alertOnTarget } from '../../ui/overlay-target';
import { hideAgentViewer } from '../../app/shell/agent-viewer';
import { fileBaseName } from './not-answering';
import { present } from '../../../common/present';
import type { FileReadAnswer } from '../../../common/ipc/types';
import type { FileActionChange } from '../viewer/file-actions';
import type { EditorTab, EditorTabsHandle, page } from './page';

/** What the editor needs of the Files tab. */
export interface EditorEnv {
  page: typeof page;
  /** Where the tabs that are open are remembered. */
  storageKey: string;
  /** Draws the list again, with the file in the editor marked. */
  paint: () => void;
  isAgentFile: (filePath: string) => boolean;
}

export interface Location {
  line?: number | undefined;
  column?: number | undefined;
}

let currentFile: string | null = null;
let openRequest = 0;
let editorTabs: EditorTabsHandle | null = null;

/** The file in the editor, or null. */
export const activeFile = (): string | null => currentFile;

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : '');

/** Mark every row of the file; returns the one to scroll to: one in sight, else the first. */
function markActiveFile(env: EditorEnv, filePath: string): HTMLElement | null {
  currentFile = filePath;
  env.paint();
  const memoryContent = env.page.el('memory-content');
  const rows = [...memoryContent.querySelectorAll<HTMLElement>(`.memory-item[data-filepath="${CSS.escape(filePath)}"]`)];
  const view = memoryContent.getBoundingClientRect();
  const inSight = rows.find((row) => {
    const rect = row.getBoundingClientRect();
    return rect.height > 0 && rect.top >= view.top && rect.bottom <= view.bottom;
  });
  return inSight ?? rows.at(0) ?? null;
}

/** The editor's pop-out: what it shows, saved first, in a window of its own. */
async function popOutCurrentFile(panel: EditorTab['panel'] | undefined): Promise<void> {
  const filePath = panel?.filePath;
  if (!panel || !filePath) return;
  if (panel.isDirty()) await panel.flush();
  await openInWindow(filePath);
}

/**
 * The editor's Save: as the file panel does, over the version that was read. save-memory holds to none, so an agent
 * file goes to it only when no version was read: an agent writes those files while they are open here. It says nothing
 * of a line end the user picked either: that save goes as the panel's.
 */
function saveFile(env: EditorEnv, filePath: string, text: string, options?: { create?: boolean; expectedVersion?: string; eolChosen?: boolean }): Promise<unknown> {
  const unread = !options?.create && options?.expectedVersion === undefined && !options?.eolChosen;
  return unread && env.isAgentFile(filePath) && /\.md$/i.test(filePath) ? window.api.saveMemory(filePath, text) : window.api.saveFileForPanel(filePath, text, options);
}

/** The last file closed: nothing left to show here. */
function hideEmptyViewer(env: EditorEnv): void {
  const viewer = env.page.el('memory-viewer');
  if (viewer.style.display === 'none') return;
  viewer.style.display = 'none';
  env.page.el('placeholder').style.display = '';
}

function ensureEditor(env: EditorEnv): EditorTabsHandle {
  if (editorTabs) return editorTabs;
  const open = (filePath: string, at?: Location): Promise<unknown> => openInEditor(env, filePath, at);
  editorTabs = env.page.newEditorTabs(env.page.el('memory-viewer'), {
    storageKey: env.storageKey,
    createPanel: (element, tab, shared) =>
      env.page.newViewerPanel(element, {
        ...shared,
        copyPath: true,
        copyContent: true,
        language: 'auto',
        storageKey: 'markdownPreviewMode',
        previewByDefault: true,
        onSave: (filePath, text, options) => saveFile(env, filePath, text, options),
        onPopOut: () => {
          void popOutCurrentFile(tab.panel);
        },
        // Go to Definition into another file: in a tab of its own.
        openFile: (filePath, at) => open(filePath, at),
      }),
    onSelect: (tab) => open(tab.path),
    projectName: (tab) => env.page.editorProjectName(tab.path),
    onActivate: (tab) => {
      currentFile = tab?.path || null;
      env.paint();
    },
    onEmpty: () => {
      hideEmptyViewer(env);
    },
  });
  return editorTabs;
}

/** The files open when the app last closed, back in the main area when nothing else is in it. */
export function restoreEditor(env: EditorEnv): void {
  if (env.page.el('placeholder').style.display === 'none' || !localStorage.getItem(env.storageKey)) return;
  const tab = ensureEditor(env).lastUsed();
  if (tab) void openInEditor(env, tab.path);
}

/** The main area's editor in sight. */
function showViewer(env: EditorEnv): void {
  const el = (id: string): HTMLElement => env.page.el(id);
  env.page.hideProjectChrome();
  el('placeholder').style.display = 'none';
  el('terminal-area').style.display = 'none';
  el('plan-viewer').style.display = 'none';
  el('stats-viewer').style.display = 'none';
  el('settings-viewer').style.display = 'none';
  el('process-viewer').style.display = 'none';
  // The message history sits over this viewer when it stays shown (and takes its Cmd+F).
  el('jsonl-viewer').style.display = 'none';
  hideAgentViewer();
  el('memory-viewer').style.display = 'flex';
}

async function readFile(filePath: string): Promise<FileReadAnswer | null | undefined> {
  try {
    return await window.api.readFileForPanel(filePath);
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** A file that cannot be read: its empty tab goes, and it opens as what it is, else the user is told. */
async function refuse(env: EditorEnv, tabs: EditorTabsHandle, filePath: string, result: FileReadAnswer | null | undefined): Promise<void> {
  const tab = tabs.find(filePath);
  if (tab && !tab.loaded) tabs.remove(tab);
  if (await env.page.openUnsupportedFile(result, filePath)) return;
  alertOnTarget(result?.error || 'Unable to open the file.');
}

/** The file's tab, filled with what was read, or with the unsaved text of a file that is gone. */
function fillTab(tabs: EditorTabsHandle, filePath: string, result: FileReadAnswer | null | undefined, draft: { base?: unknown } | null | undefined): EditorTab {
  const tab = tabs.add(filePath);
  if (tab.loaded) return tab;
  if (draft) tabs.fill(tab, draft.base, { missing: true });
  else tabs.fill(tab, typeof result?.content === 'string' ? result.content : '', present(result, 'file read'));
  return tab;
}

/** Reads the file into a tab of its own; null when another file was asked for meanwhile, or it cannot be shown. */
async function loadTab(env: EditorEnv, tabs: EditorTabsHandle, filePath: string, request: number): Promise<EditorTab | null> {
  const result = await readFile(filePath);
  if (request !== openRequest) return null;
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const drafts: Partial<Pick<typeof window.api, 'getDraft'>> = window.api;
  const draft = result?.ok ? null : drafts.getDraft?.(filePath);
  if (!result?.ok && !draft) {
    await refuse(env, tabs, filePath, result);
    return null;
  }
  return fillTab(tabs, filePath, result, draft);
}

/**
 * Show the file in the main area's editor, whatever its kind (text, image,
 * PDF…), in its own tab, at { line, column } when given. Resolves to the tab's
 * viewer, or null when the file cannot be shown.
 */
export async function openInEditor(env: EditorEnv, filePath: string, { line, column }: Location = {}): Promise<unknown> {
  const tabs = ensureEditor(env);
  const request = ++openRequest;
  let tab: EditorTab | null | undefined = tabs.find(filePath);
  // A file already open keeps its tab, with whatever is typed in it.
  if (!tab?.loaded) tab = await loadTab(env, tabs, filePath, request);
  if (!tab) return null;

  showViewer(env);
  tabs.activate(tab);
  markActiveFile(env, filePath)?.scrollIntoView({ block: 'nearest' });
  if (line) tab.panel.goToLocation(line, column);
  return tab.panel;
}

/** After a file action of an explorer: the tabs follow a rename or a move, and close what went to the Trash. */
export async function applyFileAction(env: EditorEnv, change: FileActionChange): Promise<void> {
  const tabs = ensureEditor(env);
  for (const tab of [...tabs.tabs]) {
    const next = env.page.remapFileActionPath(tab.path, change);
    if (next === tab.path) continue;
    if (next) await tabs.relocate(tab, next);
    else tabs.remove(tab, { discard: true });
  }
}

export function openInWindow(filePath: string): Promise<void> {
  return window.api
    .openFileWindow(filePath)
    .then((opened) => {
      if (!opened) alertOnTarget(`Could not open ${fileBaseName(filePath)} in a window: it is no longer there.`);
    })
    .catch((err: unknown) => {
      alertOnTarget(errorMessage(err) || 'Could not open the window.');
    });
}
