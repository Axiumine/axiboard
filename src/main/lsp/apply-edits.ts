// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/apply-edits.js — a language server's edits to files no editor has open
// (a rename that reaches other files), written by the main process. Only
// files inside a project's folders; each file is read, changed and written
// back whole. Positions are LSP's: line and UTF-16 character, which is how
// JavaScript strings count.

import fs from 'fs';
import { fileURLToPath } from 'url';
import { fieldsIn, present } from '../../common/unknown-values';
import { ownWrite } from '../agent-setup/own-writes';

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
/** The parts of a WorkspaceEdit read here. */
export interface WorkspaceEdit {
  changes?: Record<string, TextEdit[]>;
  documentChanges?: Array<{ textDocument?: { uri: string }; edits?: TextEdit[] } | null>;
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
  const start = lineStarts[line];
  let end = line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length;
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

/** A WorkspaceEdit's edits by file path: { [path]: TextEdit[] } (changes and documentChanges both). */
export function editsByFile(workspaceEdit: WorkspaceEdit | null | undefined): FileEdits {
  const out: FileEdits = {};
  const add = (uri: string | undefined, edits: TextEdit[] | undefined): void => {
    if (!uri || !Array.isArray(edits) || !edits.length) return;
    let file: string;
    try {
      file = fileURLToPath(uri);
    } catch {
      return;
    }
    (out[file] = out[file] || []).push(...edits);
  };
  for (const [uri, edits] of Object.entries((workspaceEdit && workspaceEdit.changes) || {})) add(uri, edits);
  for (const change of (workspaceEdit && workspaceEdit.documentChanges) || []) {
    if (change && change.textDocument) add(change.textDocument.uri, change.edits);
  }
  return out;
}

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
    next.push([file, applyTextEdits(text, present(fileEdits, 'edits')[file])]);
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
