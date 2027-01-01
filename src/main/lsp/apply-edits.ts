// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/apply-edits.js — a language server's edits to files no editor has open
// (a rename that reaches other files), written by the main process. Only
// files inside a project's folders; each file is read, changed and written
// back whole. Positions are LSP's: line and UTF-16 character, which is how
// JavaScript strings count.

import { isUtf8 } from 'buffer';
import fs from 'fs';
import { fieldsIn, present } from '../../common/unknown-values';
import { ownWrite } from '../agent-setup/own-writes';
import { applyTextEdits, type TextEdit } from '../../../shared/src/text-edits';
import { NOT_UTF8 } from '../text-bytes';

export { applyTextEdits };
export type { TextEdit };
export type FileEdits = Record<string, TextEdit[]>;

export interface WriteOptions {
  folderOf: (file: string) => unknown;
  /** The text of the files as the edits were worked out: one that reads otherwise by now stops the write. */
  asRead?: ReadonlyMap<string, string>;
  readFile?: (file: string) => string;
  writeFile?: (file: string, text: string) => void;
}
export type WriteResult = { ok: true; files: number } | { error: string };

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(fieldsIn(err).message));

/**
 * The text of the files of `fileEdits` now, to be held to (`asRead`) by a write that waits for a yes: the edits are
 * places in this text, and in a file changed meanwhile they are other ones. A file that cannot be read is left out,
 * and the write says why.
 */
export function textsOf(fileEdits: FileEdits | null | undefined): Map<string, string> {
  const texts = new Map<string, string>();
  for (const file of Object.keys(fileEdits || {})) {
    try {
      texts.set(file, fs.readFileSync(file, 'utf8'));
    } catch {
      /* said by the write */
    }
  }
  return texts;
}

/** The text of a file to edit: not one that is not UTF-8, whose other bytes the write would change. */
function textToEdit(file: string): string {
  const bytes = fs.readFileSync(file);
  if (!isUtf8(bytes)) throw new Error(NOT_UTF8);
  return bytes.toString('utf8');
}

/** Whether the file reads otherwise than it was held to; never when it was held to nothing. */
const isOther = (asRead: ReadonlyMap<string, string> | undefined, file: string, text: string): boolean => !!asRead && asRead.get(file) !== text;

/**
 * Write `fileEdits` ({ [path]: TextEdit[] }) to disk. Every file must be inside
 * a project folder (`folderOf`), or nothing is written. Returns { ok, files } or { error }.
 */
export function writeFileEdits(fileEdits: FileEdits | null | undefined, { folderOf, asRead, readFile = textToEdit, writeFile = (f, t) => fs.writeFileSync(f, t, 'utf8') }: WriteOptions): WriteResult {
  const files = Object.keys(fileEdits || {});
  const outside = files.filter((f) => !folderOf(f));
  if (outside.length) return { error: `Not in a project: ${outside.join(', ')}` };
  const next: Array<[string, string]> = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFile(file);
    } catch (err) {
      return { error: `Could not read ${file}: ${errorMessage(err)}` };
    }
    // The open files have their edits already: renaming again would not find the old name in the others.
    if (isOther(asRead, file, text)) return { error: `${file} changed while you were asked, so no file that is not open was written: undo in the open ones, then rename again.` };
    next.push([file, applyTextEdits(text, present(present(fileEdits, 'edits')[file], 'edits of the file'))]);
  }
  for (const [file, text] of next) {
    try {
      ownWrite([file], () => writeFile(file, text));
    } catch (err) {
      return { error: `Could not write ${file}: ${errorMessage(err)}` };
    }
  }
  return { ok: true, files: files.length };
}
