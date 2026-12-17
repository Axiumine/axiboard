// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving the file a viewer panel shows (ViewerPanel._save): what the host is asked, and what its answer
// does to the panel.
import type { ViewerPanel, ViewerSaveResult } from './viewer-panel';

/** The member of window.api the save calls; a window may lack it. */
const api = (): { removeDraft?(filePath: string): unknown } => window.api;

/** What a save started with: the file and text it was for, the panel's open count and whether a draft was kept. */
interface Saving {
  filePath: string;
  content: string;
  version: number;
  kept: boolean;
}

/** After a save: nothing is kept for what is on disk; text typed meanwhile stays kept. */
function settleDraft(panel: ViewerPanel, { filePath, kept }: Saving): void {
  if (panel.filePath !== filePath) {
    if (kept) api().removeDraft?.(filePath);
    return;
  }
  if (kept) panel._draftStored = true;
  panel._draftContent = null;
  panel._flushDraft();
}

/** The text is on disk: what the editor differs from is it, and what was kept for it goes. */
function saved(panel: ViewerPanel, saving: Saving, quiet: boolean): void {
  const { filePath, content, version } = saving;
  if (panel.filePath === filePath) {
    // A host that opened other text while saving (the project's brief) set what is saved.
    if (version === panel._openVersion && typeof panel._savedContent === 'string') {
      panel._savedContent = content;
      panel._missing = false;
      panel._hideNotice();
    }
    panel._base = panel._savedContent;
    panel._savedMarkBase = panel._savedContent;
    // What was on disk has been replaced: the question about it is answered.
    panel._hideConflict();
  }
  panel._updateDirty();
  settleDraft(panel, saving);
  if (panel.filePath === filePath) void panel._refreshChangeBase();
  // An autosave says nothing: the button flashing every few seconds would only distract.
  if (!quiet) panel.toolbar.flashSave();
}

export async function saveViewerPanel(panel: ViewerPanel, quiet: boolean): Promise<void> {
  const { onSave } = panel.opts;
  if (!onSave || !panel.filePath || panel._isMedia()) return;
  clearTimeout(panel._autosaveTimer ?? undefined);
  panel._saving = true;
  const saving: Saving = { filePath: panel.filePath, content: panel.getContent(), version: panel._openVersion, kept: panel._draftStored };
  try {
    const result: ViewerSaveResult = await (panel._missing
      ? onSave(saving.filePath, saving.content, { create: true })
      : onSave(saving.filePath, saving.content));
    if (result && result.ok !== false) saved(panel, saving, quiet);
  } finally {
    setTimeout(() => { panel._saving = false; }, 500);
  }
}
