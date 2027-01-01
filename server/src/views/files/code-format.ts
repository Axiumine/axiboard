// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Format Document and Format Selection, as the desktop's editor: JSON here with jsonc-parser, another language with the
// project's Prettier or the app's (editor-format), and one Prettier does not know with the file's language server. One
// undo takes it back. A text that moved on meanwhile is left as it is.
import type { LanguageName } from '@axiboard/shared/code-languages';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import { formatJsonText } from '@axiboard/shared/json-text';
import { applyTextEdits, minimalChange, positionAt, type TextEdit } from '@axiboard/shared/text-edits';
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { TextareaRenderable } from '@opentui/core';
import * as jsonc from 'jsonc-parser';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { LspClient } from './code-client';
import { applyDoc, docOf, type Doc } from './editor-doc';

interface Formatting {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly path: string;
  readonly area: TextareaRenderable;
  /** The line endings of the file: the editor's text has LF alone. */
  readonly eol: string;
  /** As the editor indents. */
  readonly indentation: IndentationSetting;
  /** The editor's language mode, which may be one chosen by hand. */
  readonly language: LanguageName;
  readonly joined: { readonly client: LspClient; readonly uri: string } | null;
  /** Sends the text to the server at once. */
  readonly flush: (text: string) => void;
}

interface Range {
  readonly from: number;
  readonly to: number;
}

interface Job extends Formatting {
  readonly doc: Doc;
  readonly range: Range | null;
  readonly how: IndentationSetting;
}

/** The selection, or the line of the cursor. */
function selected({ text, from, to }: Doc): Range {
  if (from !== to) return { from, to };
  const end = text.indexOf('\n', from);
  return { from: text.lastIndexOf('\n', from - 1) + 1, to: end < 0 ? text.length : end };
}

/** Where a position of the old text is in the new one. */
function moved(at: number, change: { from: number; to: number; insert: string }): number {
  if (at <= change.from) return at;
  if (at >= change.to) return at + change.insert.length - (change.to - change.from);
  return change.from + Math.min(at - change.from, change.insert.length);
}

function put({ area, doc }: Job, formatted: string): void {
  // Written on meanwhile: what was formatted is not what is there.
  if (area.isDestroyed || area.plainText !== doc.text) return;
  const text = formatted.replace(/\r\n?/g, '\n');
  const change = minimalChange(doc.text, text);
  if (change) applyDoc(area, { text, from: moved(doc.from, change), to: moved(doc.to, change) });
}

const isJson = ({ path, language }: Job): boolean => language === 'JSON' || /\.(?:jsonc|json5)$/i.test(path);

function asJson(job: Job): void {
  const { doc, range, how, dialogs } = job;
  try {
    put(job, formatJsonText(jsonc, doc.text, { range, insertSpaces: how.insertSpaces, size: how.size, eol: '\n' }));
  } catch (error) {
    dialogs.notice(`Could not format: ${messageOf(error)}`, 'error');
  }
}

const isEdits = (value: unknown): value is TextEdit[] => isList(value) && value.every((edit) => isRecord(edit) && isRecord(edit['range']) && typeof edit['newText'] === 'string');

/** The language server's formatting, or a word that there is none. */
async function byServer(job: Job): Promise<void> {
  const { joined, range, doc, how, dialogs, language, flush } = job;
  const able = range ? 'documentRangeFormattingProvider' : 'documentFormattingProvider';
  if (!joined?.client.capabilities()[able]) {
    dialogs.notice(`No formatter for ${language}`);
    return;
  }
  const where = range ? { range: { start: positionAt(doc.text, range.from), end: positionAt(doc.text, range.to) } } : {};
  const params = { textDocument: { uri: joined.uri }, options: { tabSize: how.size, insertSpaces: how.insertSpaces }, ...where };
  try {
    // Its edits are put on this text: the server must have it, not one of a moment ago.
    flush(doc.text);
    const edits = await joined.client.request(range ? 'textDocument/rangeFormatting' : 'textDocument/formatting', params);
    if (isEdits(edits)) put(job, applyTextEdits(doc.text, edits));
  } catch (error) {
    dialogs.notice(`Format failed: ${messageOf(error)}`, 'error');
  }
}

export async function formatText(formatting: Formatting, selectionOnly: boolean): Promise<void> {
  const doc = docOf(formatting.area);
  const how = formatting.indentation;
  const job: Job = { ...formatting, doc, how, range: selectionOnly ? selected(doc) : null };
  if (isJson(job)) asJson(job);
  else await byMain(job);
}

/** The engine's formatter: the project's Prettier, else the app's; else the language server's. */
async function byMain(job: Job): Promise<void> {
  const { link, path, doc, how, range, eol, dialogs } = job;
  const indentation = { insertSpaces: how.insertSpaces, size: how.size };
  const result = await link.computer('editor-format', { filePath: path, text: doc.text, range, indentation, eol });
  if (typeof result?.formatted === 'string') put(job, result.formatted);
  else if (result?.ignored || result?.error) dialogs.notice(result.message || 'Could not format', 'error');
  else await byServer(job);
}
