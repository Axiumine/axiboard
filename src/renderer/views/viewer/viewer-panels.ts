// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every viewer of this window: the one used last, their drafts, and the events they all listen for.
import { api } from './viewer-bridge';
import type { ViewerDraftChange } from './viewer-bridge';
import { isTypingTarget, viewerFindKey } from './viewer-keys';
import type { ViewerPanel } from './viewer-panel';
import { registerKeys } from '../../app/keymap/keymap';
import { nodeOf } from '../../ui/event-target';
import { listenOnBothWindows } from '../sidebar/owner-document';

// Every viewer of this window, and the one used last: Cmd/Ctrl+F pressed where
// no field has the focus (a row of the sidebar, the page) opens its find bar.
export const viewerPanels = new Set<ViewerPanel>();
export let lastViewerPanel: ViewerPanel | null = null;

/** The viewer used last is `panel` (or none any more). */
export function setLastViewerPanel(panel: ViewerPanel | null): void {
  lastViewerPanel = panel;
}

// Told to the window when a file's draft is written or dropped (editor-tabs.js, files-view.js).
export const VIEWER_DRAFTS_EVENT = 'viewer-drafts-changed';

/**
 * A file's unsaved text was kept, or dropped: this window's viewers of it follow
 * (but `from`, which did it), and whoever lists the drafts is told.
 */
export function shareViewerDraft(change: ViewerDraftChange, from: ViewerPanel | null = null): void {
  for (const panel of viewerPanels) if (panel !== from) panel._draftChangedElsewhere(change);
  window.dispatchEvent(new CustomEvent(VIEWER_DRAFTS_EVENT, { detail: change }));
}

/** What is typed in every viewer goes into the drafts now. False when one could not be written. */
export function flushViewerDrafts(): boolean {
  let kept = true;
  for (const panel of viewerPanels) if (!panel._flushDraft()) kept = false;
  return kept;
}

// One subscription for every viewer of this window: a file changed on disk, its
// unsaved text changed in another window, and the window closing.
let viewerEventsBound = false;

export function bindViewerEvents(): void {
  if (viewerEventsBound) return;
  viewerEventsBound = true;
  api().onFileChanged?.((changedPath) => {
    for (const panel of [...viewerPanels]) panel._onFileChanged(changedPath);
  });
  api().onDraftChanged?.((change) => {
    for (const panel of [...viewerPanels]) panel._draftChangedElsewhere(change);
    window.dispatchEvent(new CustomEvent(VIEWER_DRAFTS_EVENT, { detail: change }));
  });
  // Back from a terminal or another app: something may have been staged or committed.
  listenOnBothWindows('window', 'focus', () => {
    for (const panel of viewerPanels) if (panel.isShown()) void panel._refreshChangeBase();
  });
  // What is typed goes into the drafts before the window does. One that cannot
  // be written holds the window until main has asked (will-prevent-unload).
  window.addEventListener('beforeunload', (event) => {
    if (flushViewerDrafts()) return;
    event.preventDefault();
    Reflect.set(event, 'returnValue', false);
  });
}

// Cmd/Ctrl+F (and the other keys of the find bar) pressed where no field has
// the focus: the legacy script bound it when it loaded, so a page calls this
// once, where it loaded the script.
let viewerKeysBound = false;

export function installViewerPanelEvents(): void {
  if (viewerKeysBound) return;
  viewerKeysBound = true;
  // Added when the page installs, before the sidebar bridge: it never heard the sidebar's window, and still does not.
  registerKeys({
    id: 'viewer-find',
    target: 'document',
    phase: 'bubble',
    windows: 'this',
    handler: (e) => {
      if (e.defaultPrevented) return;
      const action = viewerFindKey(e);
      if (!action || isTypingTarget(e.target)) return;
      for (const panel of viewerPanels) if (panel.container.contains(nodeOf(e.target))) return;
      const shown = [...viewerPanels].filter((panel) => panel.isShown());
      const panel = lastViewerPanel && shown.includes(lastViewerPanel) ? lastViewerPanel : shown.at(-1);
      if (panel?.runFindKey(action, e)) e.preventDefault();
    },
  });
}
