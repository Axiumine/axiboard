// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar and the viewers' slots of an editor's tabs: found, drawn, scrolled and remembered (editor-tabs.tsx).
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { EditorTabsView } from './EditorTabsView';
import type { EditorTabRow, EditorTabSlot, EditorTabsHandlers, EditorTabsModel } from './EditorTabsView';
import { announceEditorTabs } from './editor-tab-model';
import type { EditorTab, EditorTabPanel, EditorTabsOptions, StoredEditorTab } from './editor-tab-model';
import { api } from './viewer-bridge';
import type { ViewerHistory } from './viewer-panel';

export abstract class EditorTabsBase<P extends EditorTabPanel = EditorTabPanel> {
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

  find(filePath: string): EditorTab<P> | null {
    return this.tabs.find((tab) => tab.path === filePath) || null;
  }

  /** The tab used last, or null. */
  lastUsed(): EditorTab<P> | null {
    return [...this.tabs].sort((a, b) => b.used - a.used)[0] || null;
  }

  isDirty(tab: EditorTab<P>): boolean {
    return tab.loaded && tab.panel ? tab.panel.isDirty() : tab.kept;
  }

  /** Render the tree as the tabs are now (the bar as the last render() left it), before returning. */
  _draw(): void {
    const model: EditorTabsModel<P> = {
      id: this.id,
      rows: this._rows,
      emptyHidden: this._emptyHidden,
      slots: this._slots.map((slot) => ({ ...slot })),
    };
    mountIsland(this._root, createPortal(<EditorTabsView model={model} handlers={this._handlers} />, this._host), { sync: true });
  }

  /** Hide or show a tab's viewer slot (drawn by the caller). */
  _hideSlot(tab: EditorTab<P>, hidden: boolean): void {
    const slot = this._slots.find((s) => s.tab === tab);
    if (slot) slot.hidden = hidden;
  }

  /** Take a tab's viewer slot out of the body (drawn by the caller); tab.element stays the element it was. */
  _dropSlot(tab: EditorTab<P>): void {
    this._slots = this._slots.filter((s) => s.tab !== tab);
  }

  // A hidden editor can lose its scroll position: kept while another tab shows.
  _scrollers(tab: EditorTab<P>): HTMLElement[] {
    return [tab.panel?.editorView?.scrollDOM, tab.panel?.previewEl].filter((el): el is HTMLElement => !!el);
  }

  _saveScroll(tab: EditorTab<P>): void {
    tab.scroll = this._scrollers(tab).map((el) => [el.scrollTop, el.scrollLeft]);
  }

  _restoreScroll(tab: EditorTab<P>): void {
    if (!tab.scroll) return;
    const saved = tab.scroll;
    this._scrollers(tab).forEach((el, i) => {
      if (!saved[i]) return;
      [el.scrollTop, el.scrollLeft] = saved[i];
    });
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
      kept: !!api().getDraft?.(file.path),
      panel: null,
      element: null,
    });
  }

  /** A file the other editor remembers: the tab it has here takes its place in that order, or one is made. */
  _mirrorFile(file: StoredEditorTab | null | undefined, own: readonly EditorTab<P>[]): void {
    const tab = own.find((t) => t.path === file?.path);
    if (!tab || !file) {
      this._addRemembered(file);
      return;
    }
    if (this.tabs.includes(tab)) return;
    Object.assign(tab.data, file.data);
    tab.pinned = file.pinned === true;
    tab.used = Number(file.used) || 0;
    this._used = Math.max(this._used, tab.used);
    this.tabs.push(tab);
  }

  /** Of the tabs it had here, those the other editor lacks: kept, after its own, only for their unsaved changes. */
  _keepUnsaved(own: readonly EditorTab<P>[]): void {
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
  }

  _persist(): void {
    if (!this.storageKey) return;
    try {
      if (!this.tabs.length) localStorage.removeItem(this.storageKey);
      else {
        const files = this.tabs.map(({ path, data, used, pinned }) => ({ path, data, used, ...(pinned ? { pinned: true } : {}) }));
        localStorage.setItem(this.storageKey, JSON.stringify({ files }));
      }
    } catch {
      /* a full or blocked storage: the tabs are not remembered */
    }
    announceEditorTabs();
  }
}
