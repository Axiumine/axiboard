// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop answers a paired device that asks about the code of a file (get-code-symbol and
// rename-code-symbol): places in the project's folders only, with lines and characters counted from 0.

/** A place a device may open: a folder of a project, the path inside it, and the line's text. */
export type CodePlace = { root: string; relativePath: string; line: number; character: number; text: string };

/** Places, and how many more are in files a device may not see: those are counted and never named. */
export type CodePlaces = { places: CodePlace[]; outside: number };

export type CodeSymbolAnswer = {
  ok: boolean;
  error?: string;
  /** What the language server says of the symbol, as plain text. */
  hover?: string;
  definitions?: CodePlaces;
  usages?: CodePlaces;
  /** Who answered: the language server, else the code graph. */
  source?: 'server' | 'graph';
  /** Why no language server answered for this file. */
  note?: string;
  canRename?: boolean;
};

/** rename-code-symbol: the files the rename changes; with `token` given back, it is made. */
export type CodeRenameAnswer = {
  ok: boolean;
  error?: string;
  token?: string;
  files?: { root: string; relativePath: string; edits: number }[];
  /** The files outside the projects' folders, and those that take another name: only for who asks with `outside`. */
  outside?: { path: string; edits: number }[];
  moves?: { from: string; to: string }[];
  applied?: boolean;
};

/** Where in the file, and the name there; `text` is the device's unsaved text, when it has one. */
export type CodeSymbolAt = { line: number; character: number; word?: string; text?: string };

/**
 * `version` is that of the saved file the device shows; `token` that of the list of files the user agreed to. `outside`: the
 * device shows the files outside the projects and the new names too. Without it such a rename is refused.
 */
export type CodeRenameAt = { line: number; character: number; name: string; version: string; token?: string; outside?: boolean };
