// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** Where an untitled file was saved, or why it was not. */
export type UntitledSaved = { ok: true; filePath: string } | { ok: false; error: string } | { canceled: true };

/** The part of window.api for a new untitled file (src/main/app/untitled-window.ts; types.ts has the rest). */
export interface UntitledApi {
  /** The system's Save dialog, then the file written: the window is that file's. */
  /** A new untitled file, as its keys open one, from the window that asks (the command palette). */
  openUntitledFile(): void;
  saveUntitledFile(text: string): Promise<UntitledSaved>;
  /** Whether the window has text that would be lost. */
  setUntitledDirty(dirty: boolean): void;
  /** The window is closing with unsaved text: ask, then answer with answerUntitledClose. */
  onUntitledCloseAsked(callback: () => void): () => void;
  /** At once, when the question arrives: main waits for the answer without limit only from a page that said it got it. */
  acknowledgeUntitledClose(): void;
  answerUntitledClose(goes: boolean): void;
  /** A window with a place of its own is asked where the user is: the folder, and what is in front (src/main/app/place-asker.ts). */
  onPlaceFolderAsked(callback: (id: number) => void): () => void;
  answerPlaceFolder(id: number, folder: string | null, place: { view: string; sessionId?: string; projectId?: string; tab?: string }): void;
}
