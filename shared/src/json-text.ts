// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// JSON as the editors check and format it, with jsonc-parser, which the caller hands over: strict in a .json file, with
// comments and trailing commas allowed in the JSON-with-comments files VS Code knows (tsconfig, jsconfig, .vscode
// settings, devcontainer, .jsonc). No DOM, no Node.
import type { TextProblem } from './env-check';

interface JsonError {
  error: number;
  offset: number;
  length: number;
}

/** What jsonProblems needs of jsonc-parser. */
interface JsonReader {
  parse(text: string, errors: JsonError[], options: { disallowComments: boolean; allowTrailingComma: boolean; allowEmptyContent: boolean }): unknown;
  printParseErrorCode?(code: number): string;
}

/** What formatJsonText needs of jsonc-parser. */
interface JsonFormatter {
  format(text: string, range: { offset: number; length: number } | undefined, options: { tabSize: number; insertSpaces: boolean; eol: string; insertFinalNewline: boolean }): { offset: number; length: number; content: string }[];
  applyEdits(text: string, edits: { offset: number; length: number; content: string }[]): string;
}

interface FormatJsonOptions {
  range?: { from: number; to: number } | null;
  insertSpaces?: boolean;
  size?: number;
  eol?: string;
}

/** The names, at the end of a path, of the JSON files that VS Code reads with comments. */
const JSONC_NAMES = [/(^|[\\/])(tsconfig|jsconfig)[^\\/]*\.json$/i, /(^|[\\/])\.vscode[\\/][^\\/]+\.json$/i, /(^|[\\/])(\.?devcontainer\.json|\.eslintrc\.json|\.babelrc)$/i, /(^|[\\/])[^\\/]+\.jsonc$/i];
const JSONC_FILE = { test: (file: string): boolean => JSONC_NAMES.some((name) => name.test(file)) };

/** "CommaExpected" as "Comma expected". */
function errorText(code: unknown): string {
  const words = String(code)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The JSON errors of `text`; `jsonc` allows comments and trailing commas. */
function jsonProblems(text: string, parser: JsonReader, jsonc: boolean): TextProblem[] {
  if (!text.trim()) return [];
  const errors: JsonError[] = [];
  parser.parse(text, errors, { disallowComments: !jsonc, allowTrailingComma: jsonc, allowEmptyContent: true });
  return errors.map((e): TextProblem => ({
    from: Math.min(e.offset, text.length),
    to: Math.min(text.length, e.offset + Math.max(1, e.length)),
    severity: 'error',
    message: errorText(parser.printParseErrorCode ? parser.printParseErrorCode(e.error) : e.error),
    source: 'JSON',
  }));
}

/** `text` (or [from, to) of it) formatted as JSON. */
function formatJsonText(parser: JsonFormatter, text: string, { range = null, insertSpaces = true, size = 2, eol = '\n' }: FormatJsonOptions = {}): string {
  const edits = parser.format(text, range ? { offset: range.from, length: range.to - range.from } : undefined, {
    tabSize: size,
    insertSpaces,
    eol,
    insertFinalNewline: /\n$/.test(text),
  });
  return parser.applyEdits(text, edits);
}

export type { FormatJsonOptions };
export { JSONC_FILE, jsonProblems, formatJsonText };
