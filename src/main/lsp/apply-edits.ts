// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/apply-edits.js — a language server's edits to files no editor has open
// (a rename that reaches other files), written by the main process. Only
// files inside a project's folders; each file is read, changed and written
// back whole. Positions are LSP's: line and UTF-16 character, which is how
// JavaScript strings count.

import fs from 'fs';
import { fieldsIn, present } from '../../common/unknown-values';
import { ownWrite } from '../agent-setup/own-writes';
import { applyTextEdits, offsetAt, type TextEdit } from '../../../shared/src/text-edits';

export { applyTextEdits, offsetAt };
export type { TextEdit };
export type FileEdits = Record<string, TextEdit[]>;

export interface WriteOptions {
  folderOf: (file: string) => unknown;
  readFile?: (file: string) => string;
  writeFile?: (file: string, text: string) => void;
}
export type WriteResult = { ok: true; files: number } | { error: string };

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(fieldsIn(err).message));

/**
 * Write `fileEdits` ({ [path]: TextEdit[] }) to disk. Every file must be inside
 * a project folder (`folderOf`), or nothing is written. Returns { ok, files } or { error }.
 */
export function writeFileEdits(fileEdits: FileEdits | null | undefined, { folderOf, readFile = (f) => fs.readFileSync(f, 'utf8'), writeFile = (f, t) => fs.writeFileSync(f, t, 'utf8') }: WriteOptions): WriteResult {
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
