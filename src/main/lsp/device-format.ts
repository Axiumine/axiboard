// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Format Document and Format Selection for a paired device: its text, formatted as the computer's editors format it (the
// project's Prettier, else the app's, else the file's language server). Nothing is written: the device puts it in its editor.

import type { CodeFormatAnswer, CodeFormatAt } from '../../../shared/src/remote/dto-code';
import { withLineEnds } from '../../../shared/src/line-ends';
import { isList } from '../../common/unknown-values';
import { applyTextEdits, type TextEdit } from './apply-edits';
import { noServerNote } from './device-code';
import type { HeadlessLsp, OpenFile } from './headless';

/** What the computer's formatter answers (formatter.ts). */
export type Formatted = { formatted: string; by?: string } | { ignored: true; message: string } | { unsupported: true } | { error: string; message: string };
export interface Formatter {
  format(request: { filePath: string; text: string; range: { from: number; to: number } | null; indentation: { insertSpaces: boolean; size: number }; eol: string }): Promise<Formatted>;
}

function placeIn(text: string, offset: number): { line: number; character: number } {
  const before = text.slice(0, offset);
  return { line: before.split('\n').length - 1, character: before.length - before.lastIndexOf('\n') - 1 };
}

/** What a server answers to a formatting: the edits, or nothing. */
const areEdits = (answer: unknown): answer is TextEdit[] => isList(answer);

/** The text as the server formats it; null when it does not. */
async function byServer(open: OpenFile, { text, range, insertSpaces, size }: CodeFormatAt): Promise<string | null> {
  const able = range ? open.capabilities['documentRangeFormattingProvider'] : open.capabilities['documentFormattingProvider'];
  if (!able) return null;
  const params = { textDocument: { uri: open.uri }, options: { tabSize: size, insertSpaces }, ...(range && { range: { start: placeIn(text, range.from), end: placeIn(text, range.to) } }) };
  const edits = await open.request(range ? 'textDocument/rangeFormatting' : 'textDocument/formatting', params);
  return applyTextEdits(text, areEdits(edits) ? edits : []);
}

/** `at.text` of the file formatted, or why it is not. */
export async function formatForDevice({ formatter, lsp }: { formatter: Formatter; lsp: Pick<HeadlessLsp, 'open'> }, filePath: string, at: CodeFormatAt): Promise<CodeFormatAnswer> {
  const { text, range = null, insertSpaces, size } = at;
  const made = await formatter.format({ filePath, text, range, indentation: { insertSpaces, size }, eol: '\n' });
  // A device's editor holds LF, whatever the file has.
  if ('formatted' in made) return { ok: true, text: withLineEnds(made.formatted, 'lf') };
  if ('message' in made) return { ok: false, error: made.message };
  const got = await lsp.open(filePath, text, (open) => byServer(open, at)).catch(() => ({ answer: null }));
  if ('unavailable' in got) return { ok: false, error: `Nothing formats this file. ${noServerNote(got.unavailable)}` };
  return got.answer === null ? { ok: false, error: 'Nothing formats this file.' } : { ok: true, text: withLineEnds(got.answer, 'lf') };
}
