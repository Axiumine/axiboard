// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The right-click menu of an editor's tab and what it does with the file (editor-tabs.tsx).
import { alertOnTarget } from '../../ui/overlay-target';
import { ICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { viewerPageHooks } from './page-hooks';
import { EditorTabsBase } from './editor-tabs-base';
import { editorFileName, editorProjectRoot, editorRelativePath, editorTabsToClose } from './editor-tab-model';
import type { EditorTab, EditorTabMenuItem, EditorTabPanel } from './editor-tab-model';
import { messageOf } from '../../../common/unknown-values';

/** What the system's file manager is called here. */
function revealLabel(platform: unknown): string {
  if (platform === 'darwin') return 'Reveal in Finder';
  return platform === 'win32' ? 'Reveal in File Explorer' : 'Open Containing Folder';
}

export abstract class EditorTabsMenu<P extends EditorTabPanel = EditorTabPanel> extends EditorTabsBase<P> {
  abstract close(tab: EditorTab<P>): Promise<boolean>;
  abstract closeSeveral(targets: EditorTab<P>[], options?: { keep?: EditorTab<P> | null }): Promise<boolean>;
  abstract closeAll(): Promise<boolean>;
  abstract setPinned(tab: EditorTab<P>, pinned: unknown): void;

  /** The folder Copy Relative Path starts from, or null. */
  _rootFor(tab: EditorTab<P>): string | null {
    if (this.opts.rootFor) return this.opts.rootFor(tab);
    if (editorRelativePath(tab.data.root, tab.path) !== null) return String(tab.data.root);
    return editorProjectRoot(tab.path)?.root || null;
  }

  /** What shows the tab's file in a tree, or null. */
  _treeReveal(tab: EditorTab<P>): (() => unknown) | null {
    if (this.opts.treeReveal) return this.opts.treeReveal(tab);
    return viewerPageHooks.projectTreeReveal ? viewerPageHooks.projectTreeReveal(tab) : null; // the Files tab is index.html's
  }

  /** The tab's right-click menu, as showContextMenu takes it. */
  menuItems(tab: EditorTab<P>): EditorTabMenuItem[] {
    const reveal = revealLabel(window.api.platform);
    const toClose = (action: string): EditorTab<P>[] => editorTabsToClose(this.tabs, action, tab, (other) => this.isDirty(other));
    const closing = (label: string, action: string): EditorTabMenuItem => ({
      label,
      disabled: !toClose(action).length,
      onClick: () => this.closeSeveral(toClose(action), { keep: tab }),
    });
    const relative = editorRelativePath(this._rootFor(tab), tab.path);
    const inTree = this._treeReveal(tab);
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
    try {
      result = await window.api.revealFile(tab.path);
    } catch (err) {
      result = { ok: false, error: messageOf(err) };
    }
    if (result && result.ok === false) alertOnTarget(result.error || 'Could not show the file.');
  }

  /**
   * The file in a window of its own; its tab stays. Nothing is saved to the
   * file: what is typed goes into the drafts first, the window opens with it,
   * and the two editors stay in step. No window when a draft cannot be written.
   */
  async openInWindow(tab: EditorTab<P>): Promise<boolean> {
    const name = editorFileName(tab.path);
    // A document's unsaved changes stay in this window.
    if (tab.panel?._document?.changed) {
      alertOnTarget(`${name} was not opened in a new window: it has changes that are not saved. Save the file first.`);
      return false;
    }
    if (viewerPageHooks.flushViewerDrafts && !viewerPageHooks.flushViewerDrafts()) {
      alertOnTarget(`${name} was not opened in a new window: a copy of the unsaved changes could not be kept. Save the file first.`);
      return false;
    }
    let opened: unknown;
    try {
      opened = await window.api.openFileWindow(tab.path);
    } catch (err) {
      alertOnTarget(messageOf(err) || 'Could not open the window.');
      return false;
    }
    if (!opened) alertOnTarget(`Could not open ${name} in a window: it is no longer there.`);
    return !!opened;
  }
}
