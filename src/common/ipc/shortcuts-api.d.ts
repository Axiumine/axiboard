// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { CommandId, ShortcutChanges } from '../shortcuts/commands';

/** A shortcut saved, or not: another command has its keys, or it cannot take them (`error` says why). */
export type ShortcutSaved = { ok: true } | { ok: false; usedBy: CommandId } | { ok: false; error: string };

/** The part of window.api for the keyboard shortcuts of Settings (types.ts has the rest). */
export interface ShortcutsApi {
  getShortcuts(): Promise<ShortcutChanges>;
  /** `keys`: null for none, undefined for the command's first ones; `take` takes them from the command that has them. */
  setShortcut(id: CommandId, keys: string | null | undefined, take?: boolean): Promise<ShortcutSaved>;
  resetShortcuts(): Promise<{ ok: true }>;
  /** While this page records a shortcut, its presses run nothing. */
  pauseShortcuts(on: boolean): Promise<void>;
  onShortcutsChanged(callback: (changes: ShortcutChanges) => void): () => void;
}
