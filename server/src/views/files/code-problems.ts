// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The errors and warnings of the file being edited: a language server's diagnostics, else, as the desktop's editor, the
// syntax errors of JSON, YAML and dotenv files.
import { fileLanguage, type LanguageName } from '@axiboard/shared/code-languages';
import { envDiagnostics, type TextProblem } from '@axiboard/shared/env-check';
import { isRecord } from '@axiboard/shared/is-record';
import { fieldsOf } from '@axiboard/shared/quota-bars';
import { JSONC_FILE, jsonProblems } from '@axiboard/shared/json-text';
import { positionAt } from '@axiboard/shared/text-edits';
import type { LineSign } from '@opentui/core';
import { parseEvents } from 'js-yaml';
import * as jsonc from 'jsonc-parser';
import type { Theme } from '../../ui/theme';

type Severity = 'error' | 'warning' | 'info' | 'hint';

/** A problem at a place of the text: line and character from 0. */
export interface Problem {
  readonly line: number;
  readonly character: number;
  readonly severity: Severity;
  readonly message: string;
  readonly source: string;
}

/** A longer file is not read again after every key (as the desktop's check of a file). */
const MAX_CHECKED = 1024 * 1024;

/** As LSP numbers them; one that says none is an error. */
const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info', 'hint'];

const inOrder = (problems: readonly Problem[]): Problem[] => problems.toSorted((a, b) => a.line - b.line || a.character - b.character);

function problemOf(entry: unknown): Problem[] {
  const { range, message, severity, source } = isRecord(entry) ? entry : {};
  const start = isRecord(range) ? range['start'] : undefined;
  if (!isRecord(start) || typeof message !== 'string') return [];
  return [{ line: Number(start['line']), character: Number(start['character']), severity: SEVERITIES[Number(severity) - 1] ?? 'error', message, source: typeof source === 'string' ? source : '' }];
}

export const serverProblems = (diagnostics: readonly unknown[]): Problem[] => inOrder(diagnostics.flatMap(problemOf));

/** Where js-yaml says it stopped. */
function yamlStop(error: unknown): number {
  return Number(fieldsOf(fieldsOf(error)['mark'])['position'] ?? 0);
}

/** YAML's errors: the syntax alone, as the desktop's parser tells them, whatever its tags and keys mean. */
export function yamlProblems(text: string, parse: (input: string) => unknown = (input) => parseEvents(input, {})): TextProblem[] {
  try {
    parse(text);
    return [];
  } catch (error) {
    // One found at the very end marks the last character that is no blank, so that it shows.
    const end = text.trimEnd().length;
    const stop = yamlStop(error);
    const from = stop < end ? stop : Math.max(0, end - 1);
    return [{ from, to: from + 1, severity: 'error', message: 'YAML syntax error', source: 'YAML' }];
  }
}

const CHECKS: Readonly<Record<string, (text: string, path: string) => TextProblem[]>> = {
  JSON: (text, path) => jsonProblems(text, jsonc, JSONC_FILE.test(path)),
  YAML: (text) => yamlProblems(text),
  Env: (text) => envDiagnostics(text),
};

/** By the editor's language mode, which is the file's own unless one was chosen. */
export function syntaxProblems(path: string, text: string, language: LanguageName = fileLanguage(path)): Problem[] {
  const check = CHECKS[language];
  if (!check || text.length > MAX_CHECKED) return [];
  return check(text, path).map(({ from, severity, message, source }) => ({ ...positionAt(text, from), severity, message, source }));
}

/** The next problem after the place, or the one before it; round the file. Null for a file with none. */
export function stepProblem(problems: readonly Problem[], at: { line: number; character: number }, direction: 1 | -1): Problem | null {
  const past = (one: Problem): boolean => (one.line - at.line || one.character - at.character) * direction > 0;
  const ordered = direction > 0 ? problems : problems.toReversed();
  return ordered.find(past) ?? ordered[0] ?? null;
}

const rank = (severity: Severity): number => SEVERITIES.indexOf(severity);

/** The worst problem of each line. */
function byLine(problems: readonly Problem[]): Map<number, Problem> {
  const lines = new Map<number, Problem>();
  for (const one of problems) {
    const held = lines.get(one.line);
    if (!held || rank(one.severity) < rank(held.severity)) lines.set(one.line, one);
  }
  return lines;
}

export const problemAt = (problems: readonly Problem[], line: number): Problem | null => byLine(problems).get(line) ?? null;

/** A letter as well as a colour: a state is never told by colour alone. */
export const LETTERS: Readonly<Record<Severity, string>> = { error: 'E', warning: 'W', info: 'I', hint: 'H' };

const colourOf = (severity: Severity, theme: Theme): string => ({ error: theme.danger, warning: theme.warning, info: theme.info, hint: theme.muted })[severity];

/** The gutter's signs: those of the changes, and after the number the letter of the line's worst problem. */
export function problemSigns(signs: ReadonlyMap<number, LineSign>, problems: readonly Problem[], theme: Theme): Map<number, LineSign> {
  const all = new Map(signs);
  for (const [line, { severity }] of byLine(problems)) all.set(line, { ...all.get(line), after: LETTERS[severity], afterColor: colourOf(severity, theme) });
  return all;
}

const counted = (count: number, one: string): string => (count === 1 ? `1 ${one}` : `${count} ${one}s`);

/** '2 errors, 1 warning'; '' for none. The rest of the problems count as notes. */
export function problemCounts(problems: readonly Problem[]): string {
  const of = (severity: Severity): number => problems.filter((one) => one.severity === severity).length;
  const errors = of('error');
  const warnings = of('warning');
  const notes = problems.length - errors - warnings;
  const said = [
    { count: errors, word: 'error' },
    { count: warnings, word: 'warning' },
    { count: notes, word: 'note' },
  ];
  return said
    .filter(({ count }) => count > 0)
    .map(({ count, word }) => counted(count, word))
    .join(', ');
}
