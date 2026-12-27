// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a host tells a viewer panel about a save (ViewerPanelOptions.onSave), from what the main process answered
// (save-file-for-panel): the panel writes only over the file it read, and when that changed on disk it asks what to do
// (Reload, Keep Mine, Compare) instead of the host showing an error with no way out.

/** What save-file-for-panel answers. */
export interface SaveAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  version?: string;
}

/** What the panel is told: whether the text was written, the version of it that the next save is held to, or that the file changed. */
export interface PanelSaved {
  ok: boolean;
  code?: string;
  error?: string;
  version?: string;
}

/**
 * A save that was not made. A file that changed on disk is told to the panel (code CHANGED), which asks; any other
 * failure is shown by `show` (with `fallback` when the answer has no words), and the text stays unsaved.
 */
export function saveRefused(result: SaveAnswer | null | undefined, show: (message: string) => void, fallback: string): PanelSaved {
  if (result?.code === 'CHANGED') return { ok: false, code: 'CHANGED', ...(result.error ? { error: result.error } : {}) };
  show(result?.error || fallback);
  return { ok: false };
}

/** A save that was made: the version of what was written is the one the next save is held to. */
export function saveWritten(result: SaveAnswer): PanelSaved {
  return result.version ? { ok: true, version: result.version } : { ok: true };
}
