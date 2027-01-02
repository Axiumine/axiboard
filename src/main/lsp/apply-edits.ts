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
import { NOT_UTF8 } from '../text-bytes';

/** An LSP position: line and UTF-16 character. */
export interface Position {
  line: number;
  character: number;
}
export interface Range {
  start: Position;
  end: Position;
}
export interface TextEdit {
  range: Range;
  newText: string;
}
export type FileEdits = Record<string, TextEdit[]>;

export interface WriteOptions {
  folderOf: (file: string) => unknown;
  readFile?: (file: string) => string;
  writeFile?: (file: string, text: string) => void;
}
export type WriteResult = { ok: true; files: number } | { error: string };

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(fieldsIn(err).message));

/** The offset of an LSP position in `text` (a character past a line's end is its end). */
export function offsetAt(text: string, lineStarts: number[], { line, character }: Position): number {
  if (line >= lineStarts.length) return text.length;
  // A position a server should not send (a negative line) still gives NaN.
  const start = Number(lineStarts[line]);
  let end = line + 1 < lineStarts.length ? Number(lineStarts[line + 1]) - 1 : text.length;
  if (end > start && text[end - 1] === '\r') end--;
  return Math.min(start + character, end);
}

/** `text` with the TextEdits applied (they must not overlap, as LSP says). */
export function applyTextEdits(text: string, edits: TextEdit[]): string {
  const lineStarts: number[] = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const spans = edits.map((e) => ({ from: offsetAt(text, lineStarts, e.range.start), to: offsetAt(text, lineStarts, e.range.end), insert: e.newText })).sort((a, b) => b.from - a.from || b.to - a.to);
  let out = text;
  for (const span of spans) out = out.slice(0, span.from) + span.insert + out.slice(span.to);
  return out;
}

/** The text of a file to edit: not one that is not UTF-8, whose other bytes the write would change. */
function textToEdit(file: string): string {
  const bytes = fs.readFileSync(file);
  if (!isUtf8(bytes)) throw new Error(NOT_UTF8);
  return bytes.toString('utf8');
}

/**
 * Write `fileEdits` ({ [path]: TextEdit[] }) to disk. Every file must be inside
 * a project folder (`folderOf`), or nothing is written. Returns { ok, files } or { error }.
 */
export function writeFileEdits(fileEdits: FileEdits | null | undefined, { folderOf, readFile = textToEdit, writeFile = (f, t) => fs.writeFileSync(f, t, 'utf8') }: WriteOptions): WriteResult {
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
