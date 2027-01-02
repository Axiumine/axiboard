// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving the file a viewer panel shows (ViewerPanel._save): what the host is asked, and what its answer
// does to the panel.
import type { ViewerPanel, ViewerPanelOptions, ViewerSaveResult } from './viewer-panel';
import { eolChosen, eolChosenFields } from '../../editor/factories';

/** The member of window.api the save calls; a window may lack it. */
const api = (): { removeDraft?(filePath: string): unknown } => window.api;

/** What a save started with: the file and text it was for, the panel's open count and whether a draft was kept. */
interface Saving {
  filePath: string;
  content: string;
  version: number;
  kept: boolean;
  /** The user had picked its kind of line end: once written, the file has that one alone. */
  picked: boolean;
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

/** The text is on disk, as the file `written` (its version): what the editor differs from is it, and what was kept for it goes. */
function saved(panel: ViewerPanel, saving: Saving, quiet: boolean, written: string | undefined): void {
  const { filePath, content, version } = saving;
  if (panel.filePath === filePath) {
    // A host that opened other text while saving (the project's brief) set what is saved.
    if (version === panel._openVersion && typeof panel._savedContent === 'string') {
      panel._savedContent = content;
      panel._mixed &&= !saving.picked;
      panel._diskVersion = written;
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

/** A file that is gone is made again; any other is written only over the version read. */
function askedOfFile({ _missing, _diskVersion }: ViewerPanel): { create: true } | { expectedVersion: string } | null {
  if (_missing) return { create: true };
  return _diskVersion ? { expectedVersion: _diskVersion } : null;
}

/** What the host is told besides the text: what is asked of the file, and a kind of line end the user picked. */
function saveOptions(panel: ViewerPanel): Parameters<NonNullable<ViewerPanelOptions['onSave']>>[2] {
  const options = { ...askedOfFile(panel), ...eolChosenFields(panel.editorView) };
  return Object.keys(options).length ? options : undefined;
}

/** The host's answer to a save, or what it threw as the answer: a save that failed. */
async function ask(panel: ViewerPanel, onSave: NonNullable<ViewerPanelOptions['onSave']>, { filePath, content }: Saving): Promise<ViewerSaveResult> {
  const options = saveOptions(panel);
  try {
    return await (options ? onSave(filePath, content, options) : onSave(filePath, content));
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The save did not happen: the panel says so and why, and the text stays unsaved, its draft with it. */
function notSaved(panel: ViewerPanel, { filePath, version }: Saving, error: string | undefined): void {
  // The panel shows other text by now: that failure is not about it.
  if (panel.filePath !== filePath || version !== panel._openVersion) return;
  // The same message asked for again (an autosave that keeps failing) is not drawn again; a draft write leaves it up.
  const why = error ? ` (${error})` : '';
  panel._showNotice(`Axiboard could not save this file${why}. Your changes are kept: save again.`, true);
}

/**
 * The file on disk is not the one the panel read: it is read again, and what it holds is asked about as for a
 * change seen while editing (the conflict bar: Reload, Keep Mine, Compare). Keep Mine, then a save, writes.
 */
async function changedOnDisk(panel: ViewerPanel, saving: Saving, error: string | undefined): Promise<void> {
  if (panel.filePath !== saving.filePath || panel._openVersion !== saving.version) return;
  await panel._reloadFromDisk();
  const asking = panel._ui.bars.includes('conflict') && !panel._ui.conflictHidden;
  // A file that cannot be read again, or text that is not unsaved any more, leaves nothing to ask.
  if (panel.isDirty() && !asking) notSaved(panel, saving, error);
}

/** What the host's answer to the save does to the panel; an answer of nothing leaves it as it was. */
async function answered(panel: ViewerPanel, saving: Saving, result: ViewerSaveResult, quiet: boolean): Promise<void> {
  if (!result) return;
  if (result.ok !== false) saved(panel, saving, quiet, result.version);
  else if (result.code === 'CHANGED') await changedOnDisk(panel, saving, result.error);
  else notSaved(panel, saving, result.error);
}

export async function saveViewerPanel(panel: ViewerPanel, quiet: boolean): Promise<void> {
  const { onSave } = panel.opts;
  if (!onSave || !panel.filePath || panel._isMedia()) return;
  clearTimeout(panel._autosaveTimer ?? undefined);
  panel._saving = true;
  const saving: Saving = { filePath: panel.filePath, content: panel.getContent(), version: panel._openVersion, kept: panel._draftStored, picked: eolChosen(panel.editorView) };
  try {
    await answered(panel, saving, await ask(panel, onSave, saving), quiet);
  } finally {
    setTimeout(() => {
      panel._saving = false;
    }, 500);
  }
}
