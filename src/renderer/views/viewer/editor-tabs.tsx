// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// editor-tabs — several files open at once in one editor: a bar of tabs over
// one ViewerPanel (viewer-panel.ts) for each file, so a file keeps its unsaved
// text, cursor and undo history while another is shown. The open files are
// remembered, and a tab brought back by a restart reads its file when it is
// first shown; its unsaved text comes from the file's draft.
//
// Used by the project page's Files tab (project-files-view.js), the sidebar's
// Files tab (files-view.js) and a session's file panel (file-panel.js). The
// host reads the files; this keeps the tabs. The sidebar's Files tab lists
// what every editor has open, from what they remember, and closes it there.
//
// A right click on a tab opens its menu: close it or others, copy its path,
// reveal it, pin it to the start of the bar, or open it in a window of its own.
//
// Was editor-tabs.js. It imports the icons, the context menu, the scrolling bar and the project
// tree (app shell state). What only index.html has (the git tab's confirm dialog, the Files tab's
// reveal, the pending drafts' flush) comes through viewerPageHooks (page-hooks.ts), set by index.html's
// installs. Nothing runs at import: the drafts' listeners are bound by the first EditorTabs made,
// as before.
//
// The markup is React (EditorTabsView.tsx), rendered through a portal at the
// end of the host when the tabs are made and again, at once, whenever they
// change: the bar's tabs as they were at the last render(), the viewers' slots
// made once each and never moved.

import { createPortal } from 'react-dom';
import { mountIsland, unmountIsland } from '../../app/mount';
import { EditorTabSyntax, EditorTabsView } from './EditorTabsView';
import type { EditorTabRow, EditorTabSlot, EditorTabsHandlers, EditorTabsModel } from './EditorTabsView';
import { alertOnTarget } from '../../ui/overlay-target';
import { ICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { bindScrollingTabs } from '../../ui/scrolling-tabs';
import { fileIconHtml } from '../../ui/file-icons';
import { app } from '../../app/shell/state';
import { viewerPageHooks } from './page-hooks';
import type { ViewerHistory } from './viewer-panel';
import type { EditorTabData } from './editor-tab-data';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { fieldsIn, isList, isRecord, messageOf } from '../../../common/unknown-values';

export { EDITOR_TAB_INVALID_ICON, EDITOR_TAB_VALID_ICON } from './EditorTabsView';

/** The project tree as far as the tabs read it (app state's cachedProjectTreeAll). */
interface EditorTabsProjectTree {
  projects?: { id?: string; name?: string; root?: string; folders?: ({ path?: string } | null | undefined)[] }[];
}

/** A file of the bar, for the labels: its path and the name of its project. */
export interface EditorLabelFile {
  filePath: string;
  project?: string;
}

export type { EditorTabData };

/** What a tab says of its file's syntax check. */
export interface EditorSyntax {
  errors?: number;
  warnings?: number;
  first?: string;
}

/** The viewer of a tab (ViewerPanel), as the tabs use it. */
export interface EditorTabPanel {
  editorView?: { requestMeasure?: () => void; scrollDOM?: HTMLElement } | null;
  previewEl?: HTMLElement | null;
  syntax?: EditorSyntax | null;
  open(title: string, filePath: string, content: unknown, preview?: unknown): unknown;
  isDirty(): boolean;
  confirmLeave(): Promise<boolean> | boolean;
  dispose(options?: { discard?: boolean }): void;
  relocate(title: string, filePath: string): Promise<unknown> | unknown;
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
  scroll?: number[][];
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

/**
 * What each open file's tab says, in the order given ({ filePath, project }).
 * A name only one file has is enough. Files of one name get the folders before
 * it, back to where their paths differ. When they belong to different
 * projects, the project's name comes first, and folders only tell apart the
 * files one project has more than once.
 */
export function editorTabLabels(files: EditorLabelFile[]): string[] {
  const parts = files.map(f => String(f.filePath).split(/[\\/]/).filter(Boolean));
  const projectOf = (i: number): string => files[i].project || '';
  const nameOf = (i: number): string => parts[i][parts[i].length - 1] || String(files[i].filePath);
  // The shortest end of path i that no other path of `among` ends with.
  const ending = (i: number, among: number[]): string => {
    for (let n = 1; n < parts[i].length; n++) {
      const tail = parts[i].slice(-n).join('/');
      if (among.every(j => j === i || parts[j].slice(-n).join('/') !== tail)) return tail;
    }
    return parts[i].join('/') || nameOf(i);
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
        ? withProject(i, ending(i, group.filter(j => projectOf(j) === projectOf(i))))
        : ending(i, group);
    }
    // Two projects of one name: the folders tell their files apart.
    const said = group.map(i => labels[i]);
    group.forEach((i, at) => {
      if (said.indexOf(said[at]) !== said.lastIndexOf(said[at])) labels[i] = withProject(i, ending(i, group));
    });
  }
  return labels;
}

/** `filePath` relative to `root`, with its own separators; null when `root` does not hold it. */
export function editorRelativePath(root: string | null | undefined, filePath: string): string | null {
  const base = String(root || '').replace(/[\\/]+$/, '');
  if (!root || !(filePath.startsWith(base + '/') || filePath.startsWith(base + '\\'))) return null;
  return filePath.slice(base.length + 1) || null;
}

/**
 * The project folder, or attached folder, that holds `filePath`, the deepest
 * folder deciding: { root, projectId, name }; null for none.
 */
export function editorProjectRoot(filePath: string): { root: string; projectId?: string; name?: string } | null {
  // The file window never lists tabs: its project tree is the state's empty one, as the missing global was.
  const tree: EditorTabsProjectTree | null | undefined = maybe(app.cachedProjectTreeAll);
  let found: { root: string; projectId?: string; name?: string } | null = null;
  for (const project of tree?.projects || []) {
    for (const root of [project.root, ...(project.folders || []).map(folder => folder?.path)]) {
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
export function editorTabsToClose<T extends { pinned?: boolean }>(
  tabs: T[],
  action: string,
  target: T,
  isDirty: (tab: T) => boolean = () => false,
): T[] {
  const at = tabs.indexOf(target);
  if (action === 'all') return [...tabs];
  if (action === 'saved') return tabs.filter(tab => !tab.pinned && !isDirty(tab));
  if (at < 0) return [];
  if (action === 'close') return [target];
  if (action === 'others') return tabs.filter(tab => tab !== target && !tab.pinned);
  if (action === 'right') return tabs.slice(at + 1).filter(tab => !tab.pinned);
  return [];
}

/** The bar with the pinned tabs first, each of the two groups in its order. */
export function editorPinnedFirst<T extends { pinned?: boolean }>(tabs: T[]): T[] {
  return [...tabs.filter(tab => tab.pinned), ...tabs.filter(tab => !tab.pinned)];
}

/** The bar once `tab` is pinned or unpinned: it moves to where the pinned tabs end. */
export function editorTabsAfterPin<T extends { pinned?: boolean }>(tabs: T[], tab: T, pinned: unknown): T[] {
  const others = tabs.filter(other => other !== tab);
  const end = others.filter(other => other.pinned).length;
  tab.pinned = !!pinned;
  others.splice(end, 0, tab);
  return others;
}

export function editorFileName(filePath: string | null | undefined): string {
  return String(filePath || '').split(/[\\/]/).pop() || String(filePath || '');
}

/** The files remembered under `storageKey`: [{ path, data, used }]. */
export function storedEditorTabs(storageKey: string): StoredEditorTab[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null') as { files?: unknown } | null;
    return (isList(saved?.files) ? saved.files : []).filter(
      (file: unknown): file is StoredEditorTab => isRecord(file) && typeof file.path === 'string' && !!file.path,
    );
  } catch { return []; }
}

/** Told to the window when what an editor has open changes (files-view.js). */
export function announceEditorTabs(): void {
  if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent('editor-tabs-changed'));
}

/**
 * Close `filePath` wherever it has a tab: in every editor of this window, after
 * Save / Don't Save / Cancel when it has unsaved changes, and in what the
 * editors not made yet, or in another window, remember under `storageKeys`.
 * False when the user keeps it open.
 */
export async function closeFileInEditors(filePath: string, storageKeys: Iterable<string, unknown, unknown>): Promise<boolean> {
  for (const tabs of [...editorTabsInstances]) {
    const tab = tabs.find(filePath);
    if (tab && !(await tabs.close(tab))) return false;
  }
  const here = new Set([...editorTabsInstances].map(tabs => tabs.storageKey));
  for (const key of storageKeys) {
    const files = storedEditorTabs(key);
    const kept = files.filter(file => file.path !== filePath);
    if (here.has(key) || kept.length === files.length) continue;
    if (kept.length) localStorage.setItem(key, JSON.stringify({ files: kept }));
    else localStorage.removeItem(key);
  }
  announceEditorTabs();
  return true;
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

export const editorTabsInstances = new Set<EditorTabs>();
let editorTabsCount = 0;
/** Each tab's key in its bar: the same element for it at every render. */
const editorTabKeys = new WeakMap<EditorTab, number>();
let editorTabKeyCount = 0;
function editorTabKey(tab: EditorTab): number {
  let key = editorTabKeys.get(tab);
  if (key === undefined) { key = ++editorTabKeyCount; editorTabKeys.set(tab, key); }
  return key;
}
let editorTabsDraftsBound = false;

/** A draft written or dropped anywhere: the dot of a tab not read yet follows. */
export function bindEditorTabsDrafts(): void {
  if (editorTabsDraftsBound) return;
  editorTabsDraftsBound = true;
  // A project window's file closed from the main window's list: its tab goes
  // too, unless it holds unsaved changes.
  window.addEventListener('storage', (event) => {
    if (!event.key?.startsWith('editorTabs:project-window:')) return;
    for (const tabs of editorTabsInstances) {
      if (tabs.storageKey !== event.key) continue;
      const kept = new Set(storedEditorTabs(event.key).map(file => file.path));
      for (const tab of [...tabs.tabs]) if (!kept.has(tab.path) && !tabs.isDirty(tab)) tabs.remove(tab);
    }
  });
  window.addEventListener('viewer-drafts-changed', (event) => {
    const { filePath, state } = fieldsIn(Reflect.get(event, 'detail'));
    for (const tabs of editorTabsInstances) {
      const tab = tabs.find(String(filePath));
      if (!tab || tab.kept === (state === 'dirty')) continue;
      tab.kept = state === 'dirty';
      if (!tab.loaded) tabs.render();
    }
  });
}

export class EditorTabs<P extends EditorTabPanel = EditorTabPanel> {
  declare opts: EditorTabsOptions<P>;
  declare id: number;
  declare storageKey: string | null;
  declare history: ViewerHistory;
  /** { path, data, used, pinned, loaded, kept, panel, element, scroll }; the pinned ones first. */
  declare tabs: EditorTab<P>[];
  declare active: EditorTab<P> | null;
  declare _used: number;
  declare el: HTMLElement;
  declare bar: HTMLElement;
  declare body: HTMLElement;
  declare emptyEl: HTMLElement;
  /** The React root's element, outside the page: the tree is portalled into the host. */
  declare _root: HTMLElement;
  declare _host: HTMLElement;
  /** The bar's tabs as the last render() left them; null before it. */
  declare _rows: EditorTabRow<P>[] | null;
  declare _emptyHidden: boolean;
  /** The viewers' slots, in the order they were made. */
  declare _slots: EditorTabSlot<P>[];
  declare _slotCount: number;
  declare _handlers: EditorTabsHandlers<P>;

  /**
   * @param host - Filled with the bar and the editors
   * @param opts - See EditorTabsOptions: storageKey, createPanel, onSelect, projectName,
   *               onActivate, onEmpty, onRemove, rootFor, treeReveal
   */
  constructor(host: HTMLElement, opts: EditorTabsOptions<P> = {}) {
    this.opts = opts;
    this.id = ++editorTabsCount;
    this.storageKey = opts.storageKey || null;
    // Go Back and Go Forward step through the files of all the tabs.
    this.history = { back: [], forward: [], edits: [] };
    this.tabs = []; // { path, data, used, pinned, loaded, kept, panel, element, scroll }; the pinned ones first
    this.active = null;
    this._used = 0;

    this._host = host;
    this._root = host.ownerDocument.createElement('div');
    this._rows = null;
    this._emptyHidden = false;
    this._slots = [];
    this._slotCount = 0;
    this._handlers = {
      select: tab => { void this.select(tab); },
      close: tab => { void this.close(tab); },
      menu: (tab, at) => this._showMenu(tab, at),
      part: (name, element) => { if (element) this[name] = element; },
      slot: (tab, element) => { tab.element = element; },
    };
    this._draw();

    this._restore();
    editorTabsInstances.add(this);
    bindEditorTabsDrafts();
    this.render();
  }

  find(filePath: string): EditorTab<P> | null {
    return this.tabs.find(tab => tab.path === filePath) || null;
  }

  /** The tab used last, or null. */
  lastUsed(): EditorTab<P> | null {
    return [...this.tabs].sort((a, b) => b.used - a.used)[0] || null;
  }

  /** The file's tab, made after the shown one when it has none yet. Not shown until activate. */
  add(filePath: string, data: EditorTabData = {}): EditorTab<P> {
    let tab = this.find(filePath);
    if (tab) {
      Object.assign(tab.data, data);
    } else {
      tab = { path: filePath, data: { ...data }, used: 0, pinned: false, loaded: false, kept: false, panel: null, element: null };
      const at = this.tabs.findIndex(other => other === this.active);
      // After the shown one, never among the pinned.
      const pinned = this.tabs.filter(other => other.pinned).length;
      this.tabs.splice(at < 0 ? this.tabs.length : Math.max(at + 1, pinned), 0, tab);
    }
    this._persist();
    return tab;
  }

  /** The tab's viewer, made when first needed. */
  panelFor(tab: EditorTab<P>): P {
    if (tab.panel) return tab.panel;
    this._slots.push({ tab, key: ++this._slotCount, hidden: this.active !== tab });
    if (this.active === tab) this._emptyHidden = true;
    this._draw();
    tab.panel = present(this.opts.createPanel?.(present(tab.element, 'slot of the tab'), tab, {
      history: this.history,
      onDirtyChange: () => this.render(),
      onSyntaxChange: () => this.render(),
    }), 'viewer of the tab');
    return tab.panel;
  }

  /** Put the file's text (or preview) in the tab's viewer, under its name. */
  fill(tab: EditorTab<P>, content: unknown, preview: unknown = {}): P {
    const panel = this.panelFor(tab);
    panel.open(editorFileName(tab.path), tab.path, content, preview);
    tab.loaded = true;
    tab.kept = panel.isDirty();
    return panel;
  }

  activate(tab: EditorTab<P>): void {
    if (!this.tabs.includes(tab)) return;
    if (this.active && this.active !== tab) this._saveScroll(this.active);
    const changed = this.active !== tab;
    this.active = tab;
    tab.used = ++this._used;
    for (const other of this.tabs) this._hideSlot(other, other !== tab);
    this._emptyHidden = !!tab.element;
    this._draw();
    if (changed) this._restoreScroll(tab);
    tab.panel?.editorView?.requestMeasure?.();
    this._persist();
    this.render();
    this.opts.onActivate?.(tab);
  }

  /** The user picked a tab. */
  async select(tab: EditorTab<P>): Promise<void> {
    if (this.opts.onSelect) await this.opts.onSelect(tab);
    else this.activate(tab);
  }

  isDirty(tab: EditorTab<P>): boolean {
    return tab.loaded && tab.panel ? tab.panel.isDirty() : tab.kept;
  }

  /** Close a tab, after Save / Don't Save / Cancel when it has unsaved changes. */
  async close(tab: EditorTab<P>): Promise<boolean> {
    if (!(await this._mayClose(tab))) return false;
    this.remove(tab);
    return true;
  }

  /** Whether the tab may go: after Save / Don't Save / Cancel when it has unsaved changes. */
  async _mayClose(tab: EditorTab<P>): Promise<boolean> {
    // Unsaved text of a tab not read yet: read first, so the question can be answered.
    if (tab.kept && !tab.loaded) {
      await this.select(tab);
      if (!tab.loaded) return false;
    }
    if (tab.panel && tab.panel.isDirty()) {
      this.activate(tab);
      if (!(await tab.panel.confirmLeave())) return false;
    }
    return true;
  }

  /**
   * Close several tabs: those with unsaved changes first, each with the question
   * a single close asks, where Cancel stops; the others go without one. When
   * the shown tab went, `keep` is shown, or the one used last. No neighbor is
   * read on the way: a file read after its tab closed would come back as a tab.
   * False when the user cancelled.
   */
  async closeSeveral(targets: EditorTab<P>[], { keep = null }: { keep?: EditorTab<P> | null } = {}): Promise<boolean> {
    const ordered = [...targets.filter(tab => this.isDirty(tab)), ...targets.filter(tab => !this.isDirty(tab))];
    let done = true;
    for (const tab of ordered) {
      if (!this.tabs.includes(tab)) continue;
      if (await this._mayClose(tab)) this.remove(tab, { select: false });
      else if (this.tabs.includes(tab)) { done = false; break; }
    }
    if (!this.active && this.tabs.length) await this.select(present(keep && this.tabs.includes(keep) ? keep : this.lastUsed(), 'tab to show'));
    return done;
  }

  /** Every tab, pinned ones too, after a question that says how many have unsaved changes. */
  async closeAll(): Promise<boolean> {
    const count = this.tabs.length;
    if (!count) return true;
    const unsaved = this.tabs.filter(tab => this.isDirty(tab)).length;
    const confirm = viewerPageHooks.gitChangesConfirm;
    if (!confirm) throw new ReferenceError('gitChangesConfirm is not defined'); // only index.html has the git tab
    const confirmed = await confirm({
      title: count === 1 ? 'Close the open tab?' : `Close all ${count} tabs?`,
      detail: unsaved
        ? `${unsaved} ${unsaved === 1 ? 'tab has' : 'tabs have'} unsaved changes. You are asked about each: Save, Don't Save or Cancel.`
        : 'No tab has unsaved changes.',
      confirm: 'Close All',
    });
    return confirmed ? this.closeSeveral([...this.tabs]) : false;
  }

  /** Take a tab away without asking. Its unsaved text stays in the draft, unless `discard`. */
  remove(tab: EditorTab<P>, { discard = false, select = true }: { discard?: boolean; select?: boolean } = {}): void {
    const at = this.tabs.indexOf(tab);
    if (at < 0) return;
    this.tabs.splice(at, 1);
    tab.panel?.dispose({ discard });
    this._dropSlot(tab);
    const wasActive = this.active === tab;
    if (wasActive) {
      this.active = null;
      this._emptyHidden = false;
    }
    this._draw();
    this._persist();
    this.render();
    this.opts.onRemove?.(tab);
    if (!this.tabs.length) {
      this.opts.onActivate?.(null);
      this.opts.onEmpty?.();
    } else if (wasActive && select) {
      void this.select(this.tabs[Math.min(at, this.tabs.length - 1)]);
    }
  }

  /** Pin a tab to the start of the bar, after the other pinned ones, or let it go. */
  setPinned(tab: EditorTab<P>, pinned: unknown): void {
    if (!this.tabs.includes(tab) || tab.pinned === !!pinned) return;
    this.tabs = editorTabsAfterPin(this.tabs, tab, pinned);
    this._persist();
    this.render();
  }

  // ── The menu of a tab ──────────────────────────────────────────────

  /** The folder Copy Relative Path starts from, or null. */
  _rootFor(tab: EditorTab<P>): string | null {
    if (this.opts.rootFor) return this.opts.rootFor(tab);
    if (editorRelativePath(tab.data.root, tab.path) !== null) return String(tab.data.root);
    return editorProjectRoot(tab.path)?.root || null;
  }

  /** The tab's right-click menu, as showContextMenu takes it. */
  menuItems(tab: EditorTab<P>): EditorTabMenuItem[] {
    const platform = window.api.platform;
    const reveal = platform === 'darwin' ? 'Reveal in Finder'
      : platform === 'win32' ? 'Reveal in File Explorer' : 'Open Containing Folder';
    const toClose = (action: string): EditorTab<P>[] => editorTabsToClose(this.tabs, action, tab, other => this.isDirty(other));
    const closing = (label: string, action: string): EditorTabMenuItem => ({
      label, disabled: !toClose(action).length, onClick: () => this.closeSeveral(toClose(action), { keep: tab }),
    });
    const relative = editorRelativePath(this._rootFor(tab), tab.path);
    const inTree = this.opts.treeReveal ? this.opts.treeReveal(tab)
      : viewerPageHooks.projectTreeReveal ? viewerPageHooks.projectTreeReveal(tab) : null; // the Files tab is index.html's
    return [
      { label: 'Close', onClick: () => this.close(tab) },
      closing('Close Others', 'others'),
      closing('Close to the Right', 'right'),
      closing('Close Saved', 'saved'),
      { label: 'Close All…', onClick: () => this.closeAll() },
      { sep: true },
      { label: 'Copy Path', onClick: () => window.api.writeClipboard(tab.path) },
      { label: 'Copy Relative Path', disabled: relative === null, onClick: () => window.api.writeClipboard(relative) },
      { sep: true },
      { label: reveal, icon: ICONS.folderOpen(14), onClick: () => this._revealInSystem(tab) },
      { label: 'Reveal in Explorer View', icon: ICONS.folderSearch(14), disabled: !inTree, onClick: () => inTree?.() },
      { sep: true },
      { label: tab.pinned ? 'Unpin' : 'Pin', icon: ICONS.pin(14), onClick: () => this.setPinned(tab, !tab.pinned) },
      { label: 'Open in New Window', icon: ICONS.popOut(14), onClick: () => this.openInWindow(tab) },
    ];
  }

  _showMenu(tab: EditorTab<P>, position: { x?: number; y?: number; anchor?: Element }): void {
    showContextMenu(this.menuItems(tab), position);
  }

  async _revealInSystem(tab: EditorTab<P>): Promise<void> {
    let result: { ok?: boolean; error?: string } | null | undefined;
    try { result = await window.api.revealFile(tab.path); } catch (err) { result = { ok: false, error: messageOf(err) }; }
    if (result && result.ok === false) alertOnTarget(result.error || 'Could not show the file.');
  }

  /**
   * The file in a window of its own; its tab stays. Nothing is saved to the
   * file: what is typed goes into the drafts first, the window opens with it,
   * and the two editors stay in step. No window when a draft cannot be written.
   */
  async openInWindow(tab: EditorTab<P>): Promise<boolean> {
    const name = editorFileName(tab.path);
    if (viewerPageHooks.flushViewerDrafts && !viewerPageHooks.flushViewerDrafts()) {
      alertOnTarget(`${name} was not opened in a new window: a copy of the unsaved changes could not be kept. Save the file first.`);
      return false;
    }
    let opened: unknown = false;
    try { opened = await window.api.openFileWindow(tab.path); } catch (err) { alertOnTarget(messageOf(err) || 'Could not open the window.'); return false; }
    if (!opened) alertOnTarget(`Could not open ${name} in a window: it is no longer there.`);
    return !!opened;
  }

  /** The tab's file was renamed or moved: the tab follows, with what is typed in it. */
  async relocate(tab: EditorTab<P>, filePath: string, data: EditorTabData = {}): Promise<void> {
    tab.path = filePath;
    Object.assign(tab.data, data);
    this._persist();
    if (tab.loaded) await present(tab.panel, 'viewer of the tab').relocate(editorFileName(filePath), filePath);
    this.render();
  }

  /** Every viewer and the bar go; what is unsaved stays in the drafts. */
  destroy(): void {
    for (const tab of this.tabs) {
      tab.panel?.dispose();
      this._dropSlot(tab);
    }
    this.tabs = [];
    this.active = null;
    editorTabsInstances.delete(this);
    unmountIsland(this._root, { sync: true });
  }

  /**
   * Show the open files of another editor, as it remembers them: in its order,
   * its shown one as the last used. A file already open keeps its viewer; a tab
   * the other editor does not have stays, after them, only for its unsaved
   * changes. No tab is shown until the host activates one.
   */
  mirror(files: unknown): void {
    if (this.active) this._saveScroll(this.active);
    const own = this.tabs;
    this.tabs = [];
    this.active = null;
    this._used = 0;
    for (const file of (Array.isArray(files) ? files : []) as (StoredEditorTab | null | undefined)[]) {
      const tab = own.find(t => t.path === file?.path);
      if (!tab || !file) { this._addRemembered(file); continue; }
      if (this.tabs.includes(tab)) continue;
      Object.assign(tab.data, file.data);
      tab.pinned = file.pinned === true;
      tab.used = Number(file.used) || 0;
      this._used = Math.max(this._used, tab.used);
      this.tabs.push(tab);
    }
    for (const tab of own) {
      if (this.tabs.includes(tab)) continue;
      if (this.isDirty(tab)) {
        tab.used = 0;
        this.tabs.push(tab);
      } else {
        tab.panel?.dispose();
        this._dropSlot(tab);
      }
    }
    this.tabs = editorPinnedFirst(this.tabs);
    for (const tab of this.tabs) this._hideSlot(tab, true);
    this._emptyHidden = false;
    this._draw();
    this._persist();
    this.render();
  }

  setStorageKey(storageKey: string | null): void {
    if (this.storageKey) localStorage.removeItem(this.storageKey);
    this.storageKey = storageKey;
    this._persist();
  }

  render(): void {
    const scrolled = this.bar.scrollLeft || 0;
    const labels = editorTabLabels(this.tabs.map(tab => ({ filePath: tab.path, project: this.opts.projectName?.(tab) || '' })));
    this._rows = this.tabs.map((tab, i) => this._tabRow(tab, labels[i]));
    this._draw();
    // As the project's tabs: the open one kept in sight, arrows over the end that has more.
    if (this.bar.parentElement) {
      bindScrollingTabs(this.bar, `.editor-tab.editor-tabs-${this.id}.active`, scrolled);
    }
  }

  /** A tab of the bar as it is now. */
  _tabRow(tab: EditorTab<P>, label: string): EditorTabRow<P> {
    return {
      tab,
      key: editorTabKey(tab),
      label,
      active: this.active === tab,
      dirty: this.isDirty(tab),
      icon: fileIconHtml(editorFileName(tab.path)),
      pinIcon: tab.pinned ? ICONS.pin(11) : '',
      syntax: tab.loaded ? tab.panel?.syntax || null : null,
    };
  }

  /** Render the tree as the tabs are now (the bar as the last render() left it), before returning. */
  _draw(): void {
    const model: EditorTabsModel<P> = {
      id: this.id,
      rows: this._rows,
      emptyHidden: this._emptyHidden,
      slots: this._slots.map(slot => ({ ...slot })),
    };
    mountIsland(this._root, createPortal(<EditorTabsView model={model} handlers={this._handlers} />, this._host), { sync: true });
  }

  /** Hide or show a tab's viewer slot (drawn by the caller). */
  _hideSlot(tab: EditorTab<P>, hidden: boolean): void {
    const slot = this._slots.find(s => s.tab === tab);
    if (slot) slot.hidden = hidden;
  }

  /** Take a tab's viewer slot out of the body (drawn by the caller); tab.element stays the element it was. */
  _dropSlot(tab: EditorTab<P>): void {
    this._slots = this._slots.filter(s => s.tab !== tab);
  }

  // A hidden editor can lose its scroll position: kept while another tab shows.
  _scrollers(tab: EditorTab<P>): HTMLElement[] {
    return [tab.panel?.editorView?.scrollDOM, tab.panel?.previewEl].filter((el): el is HTMLElement => !!el);
  }

  _saveScroll(tab: EditorTab<P>): void {
    tab.scroll = this._scrollers(tab).map(el => [el.scrollTop, el.scrollLeft]);
  }

  _restoreScroll(tab: EditorTab<P>): void {
    if (!tab.scroll) return;
    const saved = tab.scroll;
    this._scrollers(tab).forEach((el, i) => {
      if (!saved[i]) return;
      [el.scrollTop, el.scrollLeft] = saved[i];
    });
  }

  _persist(): void {
    if (!this.storageKey) return;
    try {
      if (!this.tabs.length) localStorage.removeItem(this.storageKey);
      else {
        const files = this.tabs.map(({ path, data, used, pinned }) => ({ path, data, used, ...(pinned ? { pinned: true } : {}) }));
        localStorage.setItem(this.storageKey, JSON.stringify({ files }));
      }
    } catch {}
    announceEditorTabs();
  }

  _restore(): void {
    if (!this.storageKey) return;
    for (const file of storedEditorTabs(this.storageKey)) this._addRemembered(file);
    this.tabs = editorPinnedFirst(this.tabs);
  }

  /** A tab for a remembered file, read when it is first shown. */
  _addRemembered(file: StoredEditorTab | null | undefined): void {
    if (typeof file?.path !== 'string' || !file.path || this.find(file.path)) return;
    const used = Number(file.used) || 0;
    this._used = Math.max(this._used, used);
    this.tabs.push({
      path: file.path, data: { ...file.data }, used, pinned: file.pinned === true, loaded: false,
      kept: !!window.api.getDraft?.(file.path), panel: null, element: null,
    });
  }
}
