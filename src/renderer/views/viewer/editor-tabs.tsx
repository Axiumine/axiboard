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

import { unmountIsland } from '../../app/mount';
import type { EditorTabRow, EditorTabsHandlers } from './EditorTabsView';
import { ICONS } from '../../ui/icons';
import { bindScrollingTabs } from '../../ui/scrolling-tabs';
import { fileIconHtml } from '../../ui/file-icons';
import { viewerPageHooks } from './page-hooks';
import { EditorTabsMenu } from './editor-tabs-menu';
import { announceEditorTabs, editorFileName, editorPinnedFirst, editorTabsAfterPin, storedEditorTabs } from './editor-tab-model';
import type { EditorLabelFile, EditorTab, EditorTabData, EditorTabPanel, EditorTabsOptions, StoredEditorTab } from './editor-tab-model';
import { present } from '../../../common/present';
import { fieldsIn } from '../../../common/unknown-values';

export { announceEditorTabs, editorFileName, editorPinnedFirst, editorProjectName, editorProjectRoot, editorRelativePath, editorTabSyntax, editorTabsAfterPin, editorTabsToClose, storedEditorTabs } from './editor-tab-model';
export type { EditorSyntax, EditorTab, EditorTabPanel, EditorTabPanelOptions, EditorTabsOptions } from './editor-tab-model';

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
  const here = new Set([...editorTabsInstances].map((tabs) => tabs.storageKey));
  for (const key of storageKeys) {
    const files = storedEditorTabs(key);
    const kept = files.filter((file) => file.path !== filePath);
    if (here.has(key) || kept.length === files.length) continue;
    if (kept.length) localStorage.setItem(key, JSON.stringify({ files: kept }));
    else localStorage.removeItem(key);
  }
  announceEditorTabs();
  return true;
}

export const editorTabsInstances = new Set<EditorTabs>();
let editorTabsCount = 0;
/** Each tab's key in its bar: the same element for it at every render. */
const editorTabKeys = new WeakMap<EditorTab, number>();
let editorTabKeyCount = 0;
function editorTabKey(tab: EditorTab): number {
  let key = editorTabKeys.get(tab);
  if (key === undefined) {
    key = ++editorTabKeyCount;
    editorTabKeys.set(tab, key);
  }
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
      const kept = new Set(storedEditorTabs(event.key).map((file) => file.path));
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

/** What a press on a tab, or a part drawn, does in the editor. */
function editorTabHandlers<P extends EditorTabPanel>(tabs: EditorTabs<P>): EditorTabsHandlers<P> {
  return {
    select: (tab) => {
      void tabs.select(tab);
    },
    close: (tab) => {
      void tabs.close(tab);
    },
    menu: (tab, at) => tabs._showMenu(tab, at),
    part: (name, element) => {
      if (element) tabs[name] = element;
    },
    slot: (tab, element) => {
      tab.element = element;
    },
  };
}

/** A tab of the bar as it is now. */
function tabRow<P extends EditorTabPanel>(tabs: EditorTabs<P>, tab: EditorTab<P>, label: string): EditorTabRow<P> {
  return {
    tab,
    key: editorTabKey(tab),
    label,
    active: tabs.active === tab,
    dirty: tabs.isDirty(tab),
    icon: fileIconHtml(editorFileName(tab.path)),
    pinIcon: tab.pinned ? ICONS.pin(11) : '',
    syntax: tab.loaded ? tab.panel?.syntax || null : null,
  };
}

export class EditorTabs<P extends EditorTabPanel = EditorTabPanel> extends EditorTabsMenu<P> {
  /**
   * @param host - Filled with the bar and the editors
   * @param opts - See EditorTabsOptions: storageKey, createPanel, onSelect, projectName,
   *               onActivate, onEmpty, onRemove, rootFor, treeReveal
   */
  constructor(host: HTMLElement, opts: EditorTabsOptions<P> = {}) {
    super();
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
    this._handlers = editorTabHandlers(this);
    this._draw();

    this._restore();
    editorTabsInstances.add(this);
    bindEditorTabsDrafts();
    this.render();
  }

  /** The file's tab, made after the shown one when it has none yet. Not shown until activate. */
  add(filePath: string, data: EditorTabData = {}): EditorTab<P> {
    let tab = this.find(filePath);
    if (tab) {
      Object.assign(tab.data, data);
    } else {
      tab = { path: filePath, data: { ...data }, used: 0, pinned: false, loaded: false, kept: false, panel: null, element: null };
      const at = this.tabs.findIndex((other) => other === this.active);
      // After the shown one, never among the pinned.
      const pinned = this.tabs.filter((other) => other.pinned).length;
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
    tab.panel = present(
      this.opts.createPanel?.(present(tab.element, 'slot of the tab'), tab, {
        history: this.history,
        onDirtyChange: () => this.render(),
        onSyntaxChange: () => this.render(),
      }),
      'viewer of the tab',
    );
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
    const ordered = [...targets.filter((tab) => this.isDirty(tab)), ...targets.filter((tab) => !this.isDirty(tab))];
    let done = true;
    for (const tab of ordered) {
      if (!this.tabs.includes(tab)) continue;
      if (await this._mayClose(tab)) this.remove(tab, { select: false });
      else if (this.tabs.includes(tab)) {
        done = false;
        break;
      }
    }
    if (!this.active && this.tabs.length) await this.select(present(keep && this.tabs.includes(keep) ? keep : this.lastUsed(), 'tab to show'));
    return done;
  }

  /** Every tab, pinned ones too, after a question that says how many have unsaved changes. */
  async closeAll(): Promise<boolean> {
    const count = this.tabs.length;
    if (!count) return true;
    const unsaved = this.tabs.filter((tab) => this.isDirty(tab)).length;
    const confirm = viewerPageHooks.gitChangesConfirm;
    if (!confirm) throw new ReferenceError('gitChangesConfirm is not defined'); // only index.html has the git tab
    const confirmed = await confirm({
      title: count === 1 ? 'Close the open tab?' : `Close all ${count} tabs?`,
      detail: unsaved ? `${unsaved} ${unsaved === 1 ? 'tab has' : 'tabs have'} unsaved changes. You are asked about each: Save, Don't Save or Cancel.` : 'No tab has unsaved changes.',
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
      void this.select(present(this.tabs[Math.min(at, this.tabs.length - 1)], 'tab beside the closed one'));
    }
  }

  /** Pin a tab to the start of the bar, after the other pinned ones, or let it go. */
  setPinned(tab: EditorTab<P>, pinned: unknown): void {
    if (!this.tabs.includes(tab) || tab.pinned === !!pinned) return;
    this.tabs = editorTabsAfterPin(this.tabs, tab, pinned);
    this._persist();
    this.render();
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
      const tab = own.find((t) => t.path === file?.path);
      if (!tab || !file) {
        this._addRemembered(file);
        continue;
      }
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
    const labels = editorTabLabels(this.tabs.map((tab) => ({ filePath: tab.path, project: this.opts.projectName?.(tab) || '' })));
    this._rows = this.tabs.map((tab, i) => tabRow(this, tab, present(labels[i], 'label of a tab')));
    this._draw();
    // As the project's tabs: the open one kept in sight, arrows over the end that has more.
    if (this.bar.parentElement) {
      bindScrollingTabs(this.bar, `.editor-tab.editor-tabs-${this.id}.active`, scrolled);
    }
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
      path: file.path,
      data: { ...file.data },
      used,
      pinned: file.pinned === true,
      loaded: false,
      kept: !!window.api.getDraft?.(file.path),
      panel: null,
      element: null,
    });
  }
}
