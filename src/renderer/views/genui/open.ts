// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the rest of the renderer opens the Generative UI dialog without importing it. The dialog pulls in the OpenUI
// renderer (its own chunk, with a style sheet), which the terminal manager and the tools that bundle it must not
// carry: they import this file, and genui-dialog.tsx, loaded with the page's islands, registers the store's open.

export type OpenGenUiOptions = {
  /** The id of a saved interface: loaded when there is no source. */
  id?: string | undefined;
  title?: string;
  source?: string;
  /** The session the dialog was opened from; its actions go there. */
  sessionId: string | null;
};

let opener: ((opts: OpenGenUiOptions) => void) | null = null;

/** Called by genui-dialog.tsx when it loads; null takes it away. */
export function setGenUiOpener(open: ((opts: OpenGenUiOptions) => void) | null): void {
  opener = open;
}

/** Opens the dialog for an interface shown by an agent (the terminal's link, the Chat's card). */
export function openGenUiDialog(opts: OpenGenUiOptions): void {
  if (!opener) {
    console.warn('[genui] The dialog is not mounted on this page.');
    return;
  }
  opener(opts);
}
