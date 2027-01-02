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

/** What a symbol is tied to, besides its definition and its usages. */
export type CodeRelation = 'implementations' | 'type' | 'supers';

/** find-code-places: where they are, or in `note` why there are none. */
export type CodeRelatedAnswer = { ok: boolean; error?: string; found?: CodePlaces; note?: string };

/** get-code-usage-counts: the symbols a file declares (`line` from 1), and how many use and implement each. */
export type CodeUsageCounts = { symbols: { name: string; line: number; users: number; implementers: number }[] };

/** open-code-file: `id` names the file from here on; without one, `note` says why no language server has it. */
export type CodeFileAnswer = {
  ok: boolean;
  error?: string;
  id?: string;
  note?: string;
  /** What the server can be asked while the text is written, with the characters that ask by themselves. */
  can?: { completion?: string[]; signature?: string[] };
};

/** What was typed: `insert` in place of what was between two places of the text, which is then `length` long; or the whole text. */
export type CodeEdit = { from: number; to: number; insert: string; length: number } | { text: string };

/** change-code-file: `needsText` when the computer had another text, and wants the whole of it. */
export type CodeEdited = { ok: boolean; error?: string; needsText?: boolean };

export type CodeSpot = { line: number; character: number };
export type CodeTextEdit = { start: CodeSpot; end: CodeSpot; text: string };

/** One of code-problems: what the language server found wrong in a file. */
export type CodeProblem = { start: CodeSpot; end: CodeSpot; severity: 'error' | 'warning' | 'info' | 'hint'; message: string; source?: string };

export type CodeCompletion = {
  label: string;
  /** What is written, when it is not the label. */
  text?: string;
  kind?: string;
  detail?: string;
  /** `text` has places to fill in, as a language server writes them. */
  isSnippet?: boolean;
  /** What changes elsewhere in the file with it, as an import. */
  also?: CodeTextEdit[];
};

/** get-code-completions: each replaces the line from the character `from` up to the cursor. `isPartial`: with more letters there are others. */
export type CodeCompletions = { from: number; items: CodeCompletion[]; isPartial: boolean };

/** get-code-signature: `active` is where the parameter being written is in `label`; `others` how many more signatures there are. */
export type CodeSignature = { label: string; active?: [number, number]; about?: string; others: number };

/** format-code-file: the text in the device's editor, or the part `range` of it, and how that editor indents. */
export type CodeFormatAt = { text: string; range?: { from: number; to: number } | null; insertSpaces: boolean; size: number };
export type CodeFormatAnswer = { ok: boolean; error?: string; text?: string };
