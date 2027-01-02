// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a language server answers while a text is written, as a paired device is told it (device-live.ts): the problems it
// found, its suggestions and the signature of a call. Each field is named here; no path of the computer is in any text.

import { isList, isRecord } from '../../common/unknown-values';
import type { CodeCompletion, CodeCompletions, CodeProblem, CodeSignature, CodeTextEdit } from '../../../shared/src/remote/dto-code';
import { hoverText, withoutPaths } from './device-places';

const MAX_PROBLEMS = 300;
const MAX_ITEMS = 200;
const MAX_TEXT = 1000;
const MAX_DETAIL = 200;

const SEVERITIES = ['error', 'error', 'warning', 'info', 'hint'] as const;
/** The kinds of a CompletionItem, from 1, as the editor names their icons. */
const KINDS = ['', 'text', 'method', 'function', 'class', 'property', 'variable', 'class', 'interface', 'namespace', 'property', 'keyword', 'constant', 'enum', 'keyword', 'text', 'constant', 'constant', 'constant', 'constant', 'constant', 'constant', 'class', 'variable', 'keyword', 'type'];

const listOf = (value: unknown): unknown[] => (isList(value) ? value : []);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const placeOf = (value: unknown) => (isRecord(value) ? { line: Number(value['line']) || 0, character: Number(value['character']) || 0 } : { line: 0, character: 0 });

function rangeOf(value: unknown) {
  const range = isRecord(value) ? value : {};
  return { start: placeOf(range['start']), end: placeOf(range['end']) };
}

/** The diagnostics of a file. */
export function problemsOf(diagnostics: unknown, roots: string[]): CodeProblem[] {
  return listOf(diagnostics)
    .filter(isRecord)
    .slice(0, MAX_PROBLEMS)
    .map((found) => {
      const source = textOf(found['source']);
      return { ...rangeOf(found['range']), severity: SEVERITIES[Number(found['severity'])] ?? 'error', message: withoutPaths(textOf(found['message']), roots).slice(0, MAX_TEXT), ...(source && { source: source.slice(0, 50) }) };
    });
}

/** Whether the letters of `typed` are in `name`, in their order, whatever their case. */
function hasLetters(name: string, typed: string): boolean {
  let at = 0;
  for (const letter of name) if (letter === typed[at]) at++;
  return at === typed.length;
}

interface Item {
  raw: Record<string, unknown>;
  label: string;
  /** What is compared with the letters typed, and what the server orders by. */
  name: string;
  order: string;
}

const itemOf = (raw: Record<string, unknown>): Item => {
  const label = textOf(raw['label']).trim();
  return { raw, label, name: (textOf(raw['filterText']) || label).toLowerCase(), order: textOf(raw['sortText']) || label };
};

const editOf = (value: Record<string, unknown>): CodeTextEdit => ({ ...rangeOf(value['range']), text: textOf(value['newText']) });

/** Where an item's text begins on the line; null when it says nothing of it. */
function startOf(raw: Record<string, unknown>): number | null {
  const { textEdit } = raw;
  if (!isRecord(textEdit)) return null;
  return rangeOf(textEdit['range'] ?? textEdit['insert']).start.character;
}

function completionOf({ raw, label }: Item, roots: string[]): CodeCompletion {
  const { textEdit } = raw;
  const text = (isRecord(textEdit) ? textOf(textEdit['newText']) : '') || textOf(raw['insertText']) || label;
  const kind = KINDS[Number(raw['kind'])];
  const detail = withoutPaths(textOf(raw['detail']), roots).slice(0, MAX_DETAIL);
  const also = listOf(raw['additionalTextEdits']).filter(isRecord).map(editOf);
  return { label, ...(text !== label && { text }), ...(kind && { kind }), ...(detail && { detail }), ...(raw['insertTextFormat'] === 2 && { isSnippet: true }), ...(also.length && { also }) };
}

/** The name being written at the end of `before`: read backwards, as a line can be a whole file. */
function wordAtEnd(before: string): string {
  let start = before.length;
  while (start > 0 && /[\w$]/.test(before.charAt(start - 1))) start--;
  return before.slice(start);
}

/** The suggestions for what is typed at the end of `before` (the line up to the cursor), those that begin with it first. */
export function completionsOf(answer: unknown, before: string, roots: string[]): CodeCompletions {
  const typed = wordAtEnd(before).toLowerCase();
  const all = listOf(isRecord(answer) ? answer['items'] : answer);
  const fitting = all
    .filter(isRecord)
    .map(itemOf)
    .filter(({ label, name }) => label && hasLetters(name, typed) && withoutPaths(label, roots) === label)
    .sort((a, b) => Number(b.name.startsWith(typed)) - Number(a.name.startsWith(typed)) || a.order.localeCompare(b.order));
  // One list has one beginning: the word being written, unless every item replaces something else (a path, a quoted name).
  const word = before.length - typed.length;
  const starts = fitting.map(({ raw }) => startOf(raw) ?? word);
  const from = starts.includes(word) ? word : (starts[0] ?? word);
  const same = fitting.filter((_item, i) => starts[i] === from);
  return { from, items: same.slice(0, MAX_ITEMS).map((item) => completionOf(item, roots)), isPartial: same.length > MAX_ITEMS || (isRecord(answer) && answer['isIncomplete'] === true) };
}

/** Where a parameter is in the signature: servers say it with two places or with its words. */
function spanOf(label: unknown, signature: string): [number, number] | null {
  if (isList(label)) return [Number(label[0]) || 0, Number(label[1]) || 0];
  const at = signature.indexOf(textOf(label));
  return textOf(label) && at >= 0 ? [at, at + textOf(label).length] : null;
}

/** Where the parameter being written is in the label of the signature, when the server says which. */
function activeSpan(signature: Record<string, unknown>, active: unknown, label: string): [number, number] | null {
  const parameter = listOf(signature['parameters'])[Number(signature['activeParameter'] ?? active) || 0];
  return isRecord(parameter) ? spanOf(parameter['label'], label) : null;
}

/** The signature of the call at the cursor, with the parameter that is being written; null for none. */
export function signatureOf(answer: unknown, roots: string[]): CodeSignature | null {
  const help = isRecord(answer) ? answer : {};
  const all = listOf(help['signatures']).filter(isRecord);
  const signature = all[Number(help['activeSignature']) || 0] ?? all[0];
  if (!signature) return null;
  const full = textOf(signature['label']);
  const label = withoutPaths(full, roots).slice(0, MAX_TEXT);
  // The places are those of the whole label.
  const span = label === full ? activeSpan(signature, help['activeParameter'], full) : null;
  const about = hoverText({ contents: signature['documentation'] }, roots).slice(0, MAX_TEXT);
  return { label, ...(span && { active: span }), ...(about && { about }), others: all.length - 1 };
}
