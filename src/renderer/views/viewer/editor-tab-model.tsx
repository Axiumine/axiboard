// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor tabs (editor-tabs.tsx) work with: the types of a bar of files and the rules that need no tabs.
import { mountIsland } from '../../app/mount';
import { EditorTabSyntax } from './EditorTabsView';
import { app } from '../../app/shell/state';
import type { ViewerHistory } from './viewer-panel';
import type { EditorTabData } from './editor-tab-data';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { isList, isRecord } from '../../../common/unknown-values';

/** The project tree as far as the tabs read it (app state's cachedProjectTreeAll). */
interface EditorTabsProjectTree {
  projects?: { id?: string; name?: string; root?: string; folders?: ({ path?: string } | null | undefined)[] }[];
}

export type { EditorTabData };

/** A file of the bar, for the labels: its path and the name of its project. */
export interface EditorLabelFile {
  /** As the host handed it over: written as String() writes it. */
  filePath: unknown;
  project?: string;
}

/** What a tab says of its file's syntax check. */
export interface EditorSyntax {
  errors?: number;
  warnings?: number;
  first?: string;
}

/** The viewer of a tab (ViewerPanel), as the tabs use it. */
export interface EditorTabPanel {
  /** The editor of a document shown in it, if any. */
  _document?: { readonly changed: boolean } | null;
  editorView?: { requestMeasure?: () => void; scrollDOM?: HTMLElement } | null;
  previewEl?: HTMLElement | null;
  syntax?: EditorSyntax | null;
  open(title: string, filePath: string, content: unknown, preview?: unknown): unknown;
  isDirty(): boolean;
  confirmLeave(): Promise<boolean> | boolean;
  dispose(options?: { discard?: boolean }): void;
  relocate(title: string, filePath: string): unknown;
}

/** A tab of the bar; the pinned ones first. `P`: the viewer the host makes for it. */
export interface EditorTab<P extends EditorTabPanel = EditorTabPanel> {
  path: string;
  data: EditorTabData;
  used: number;
  pinned: boolean;
  loaded: boolean;
  kept: boolean;
  panel: P | null;
  element: HTMLElement | null;
  scroll?: [number, number][];
}

/** A file as remembered in localStorage. */
export interface StoredEditorTab {
  path: string;
  data?: EditorTabData;
  used?: number;
  pinned?: boolean;
}

/** An item of a tab's right-click menu. */
export interface EditorTabMenuItem {
  label?: string;
  icon?: string;
  disabled?: boolean;
  sep?: boolean;
  onClick?: () => unknown;
}

/** The options the viewer is made with by `createPanel`. */
export interface EditorTabPanelOptions {
  history: ViewerHistory;
  onDirtyChange: () => void;
  onSyntaxChange: () => void;
}

export interface EditorTabsOptions<P extends EditorTabPanel = EditorTabPanel> {
  /** localStorage key under which the open files are remembered. */
  storageKey?: string | null;
  /** (element, tab, panelOptions) => ViewerPanel. */
  createPanel?(element: HTMLElement, tab: EditorTab<P>, panelOptions: EditorTabPanelOptions): P;
  /** The user picked a tab; the host reads its file when it has not yet, then calls activate (default). */
  onSelect?(tab: EditorTab<P>): unknown;
  /** (tab) => string, for the labels of files of one name. */
  projectName?(tab: EditorTab<P>): string;
  /** The shown tab changed. */
  onActivate?(tab: EditorTab<P> | null): void;
  /** The last tab went. */
  onEmpty?(): void;
  /** A tab went. */
  onRemove?(tab: EditorTab<P>): void;
  /** The folder Copy Relative Path starts from, or null; default the folder it was opened from, else its project's. */
  rootFor?(tab: EditorTab<P>): string | null;
  /** (tab) => (() => void) showing the file in a tree, or null; default the tree of its project's Files tab. */
  treeReveal?(tab: EditorTab<P>): (() => unknown) | null;
}

/** `filePath` relative to `root`, with its own separators; null when `root` does not hold it. */
export function editorRelativePath(root: string | null | undefined, filePath: string): string | null {
  let base = root || '';
  while (base.endsWith('/') || base.endsWith('\\')) base = base.slice(0, -1);
  if (!root || !(filePath.startsWith(base + '/') || filePath.startsWith(base + '\\'))) return null;
  return filePath.slice(base.length + 1) || null;
}

/** A project's folder and its attached ones. */
const rootsOf = (project: NonNullable<EditorTabsProjectTree['projects']>[number]): (string | undefined)[] => [project.root, ...(project.folders || []).map((folder) => folder?.path)];

/**
 * The project folder, or attached folder, that holds `filePath`, the deepest
 * folder deciding: { root, projectId, name }; null for none.
 */
export function editorProjectRoot(filePath: string): { root: string; projectId: string | undefined; name: string | undefined } | null {
  // The file window never lists tabs: its project tree is the state's empty one, as the missing global was.
  const tree: EditorTabsProjectTree | null | undefined = maybe(app.cachedProjectTreeAll);
  let found: { root: string; projectId: string | undefined; name: string | undefined } | null = null;
  for (const project of tree?.projects || []) {
    for (const root of rootsOf(project)) {
      if (!root || root.length <= (found?.root.length || 0)) continue;
      if (editorRelativePath(root, filePath) !== null) found = { root, projectId: project.id, name: project.name };
    }
  }
  return found;
}

/** The name of the project whose folders hold `filePath`; '' for none. */
export function editorProjectName(filePath: string): string {
  return editorProjectRoot(filePath)?.name || '';
}

/**
 * The tabs a close action of a tab's menu closes, in the bar's order. `tabs`
 * are the bar's ({ pinned }), `target` the one clicked. Only 'close' and 'all'
 * take a pinned tab.
 */
export function editorTabsToClose<T extends { pinned?: boolean }>(tabs: T[], action: string, target: T, isDirty: (tab: T) => boolean = () => false): T[] {
  const at = tabs.indexOf(target);
  if (action === 'all') return [...tabs];
  if (action === 'saved') return tabs.filter((tab) => !tab.pinned && !isDirty(tab));
  if (at < 0) return [];
  if (action === 'close') return [target];
  if (action === 'others') return tabs.filter((tab) => tab !== target && !tab.pinned);
  if (action === 'right') return tabs.slice(at + 1).filter((tab) => !tab.pinned);
  return [];
}

/** The bar with the pinned tabs first, each of the two groups in its order. */
export function editorPinnedFirst<T extends { pinned?: boolean }>(tabs: T[]): T[] {
  return [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
}

/** The bar once `tab` is pinned or unpinned: it moves to where the pinned tabs end. */
export function editorTabsAfterPin<T extends { pinned?: boolean }>(tabs: T[], tab: T, pinned: unknown): T[] {
  const others = tabs.filter((other) => other !== tab);
  const end = others.filter((other) => other.pinned).length;
  tab.pinned = !!pinned;
  others.splice(end, 0, tab);
  return others;
}

export function editorFileName(filePath: string | null | undefined): string {
  const path = filePath || '';
  return path.split(/[\\/]/).pop() || path;
}

/** The files remembered under `storageKey`: [{ path, data, used }]. */
export function storedEditorTabs(storageKey: string): StoredEditorTab[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null') as { files?: unknown } | null;
    return (isList(saved?.files) ? saved.files : []).filter((file: unknown): file is StoredEditorTab => isRecord(file) && typeof file.path === 'string' && !!file.path);
  } catch {
    return [];
  }
}

/** Told to the window when what an editor has open changes (files-view.js). */
export function announceEditorTabs(): void {
  if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('editor-tabs-changed'));
}

/**
 * { valid, element } for a syntax check ({ errors, warnings, first }); null when there is none.
 * The element is the mark EditorTabSyntax renders (React, in a root of its own).
 */
export function editorTabSyntax(syntax: EditorSyntax | null | undefined): { valid: boolean; element: HTMLElement } | null {
  if (!syntax) return null;
  const root = document.createElement('span');
  mountIsland(root, <EditorTabSyntax syntax={syntax} />, { sync: true });
  return { valid: !syntax.errors, element: present(root.querySelector<HTMLElement>('*'), 'mark of the syntax check') };
}

/**
 * What each open file's tab says, in the order given ({ filePath, project }).
 * A name only one file has is enough. Files of one name get the folders before
 * it, back to where their paths differ. When they belong to different
 * projects, the project's name comes first, and folders only tell apart the
 * files one project has more than once.
 */
export function editorTabLabels(files: EditorLabelFile[]): string[] {
  const parts = files.map((f) => String(f.filePath).split(/[\\/]/).filter(Boolean));
  const partsOf = (i: number): string[] => present(parts[i], 'parts of a path');
  const fileOf = (i: number): EditorLabelFile => present(files[i], 'file');
  const projectOf = (i: number): string => fileOf(i).project || '';
  const nameOf = (i: number): string => partsOf(i).at(-1) || String(fileOf(i).filePath);
  // The shortest end of path i that no other path of `among` ends with.
  const ending = (i: number, among: number[]): string => {
    const own = partsOf(i);
    for (let n = 1; n < own.length; n++) {
      const tail = own.slice(-n).join('/');
      if (among.every((j) => j === i || partsOf(j).slice(-n).join('/') !== tail)) return tail;
    }
    return own.join('/') || nameOf(i);
  };
  const withProject = (i: number, rest: string): string => (projectOf(i) ? `${projectOf(i)} · ${rest}` : rest);

  const byName = new Map<string, number[]>();
  files.forEach((_file, i) => {
    byName.set(nameOf(i), [...(byName.get(nameOf(i)) ?? []), i]);
  });
  const labels: string[] = [];
  for (const group of byName.values()) {
    if (new Set(group.map(projectOf)).size < 2) {
      for (const i of group) labels[i] = ending(i, group);
      continue;
    }
    for (const i of group) {
      labels[i] = projectOf(i)
        ? withProject(
            i,
            ending(
              i,
              group.filter((j) => projectOf(j) === projectOf(i)),
            ),
          )
        : ending(i, group);
    }
    // Two projects of one name: the folders tell their files apart.
    const said = group.map((i) => labels[i]);
    group.forEach((i, at) => {
      if (said.indexOf(said[at]) !== said.lastIndexOf(said[at])) labels[i] = withProject(i, ending(i, group));
    });
  }
  return labels;
}
