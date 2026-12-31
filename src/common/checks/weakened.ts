// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The guard on weakened tests: what a patch took away from the checks. Asserts removed, tests skipped or narrowed to
// one, new lint and type suppressions, lower thresholds. It reads lines, not code: what it says is a thing to look at.
import type { Weakening, WeakeningKind } from '../ipc/agents-checks-api';
import { isTestFile } from '../factory/test-files';

/** The lines a patch added to and took from one file. */
export interface PatchedFile {
  path: string;
  added: string[];
  removed: string[];
}

const ASSERTS: readonly RegExp[] = [/\bassert\w*\s*[.(!<]/, /\b(?:expect|should)\b\s*[.(]/, /^\s*assert\s/, /\bt\.(?:Error|Fatal|Fail)/];
const IMPORTS: readonly RegExp[] = [/^\s*(?:import|from|use)\b/, /\brequire\(/];
const SKIPS: readonly RegExp[] = [
  /\b(?:it|test|describe|context|suite)\.(?:skip|only|todo|fixme)\b/,
  /\.(?:concurrent|serial|sequential)\.(?:skip|only)\b/,
  /(?<![.\w$])(?:xit|xdescribe|xtest|fit|fdescribe)\(\s*(?:['"`]|$)/,
  /\bskip:\s*(?:true\b|['"`])/,
  /@pytest\.mark\.(?:skip|skipif|xfail)\b/,
  /\bpytest\.skip\(/,
  /#\[ignore\b/,
  /\bt\.Skip(?:f|Now)?\(/,
  /@(?:Disabled|Ignore)\b/,
];
const SUPPRESSIONS: readonly RegExp[] = [/eslint-disable/, /@ts-(?:ignore|nocheck|expect-error)\b/, /#\s*noqa\b/, /#\s*type:\s*ignore\b/, /#!?\[allow\(/, /@SuppressWarnings\b/, /\/\/\s*nolint\b/, /swiftlint:disable/];
/** Asserts that hold whatever the code does. */
const ALWAYS_TRUE: readonly RegExp[] = [
  /\bassert(?:\.ok|True)?\(\s*(?:true|True|1)\s*[,)]/,
  /\bassert!\(\s*true\s*[,)]/,
  /\bexpect\(\s*(true|false|\d+)\s*\)\.(?:toBe|toEqual|toStrictEqual)\(\s*\1\s*\)/,
  /\bexpect\(\s*true\s*\)\.toBeTruthy\(/,
  /\bassert\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\(\s*(true|false|\d+)\s*,\s*\1\s*[,)]/,
  /^\s*assert\s+True\s*(?:,|#|$)/,
];
const THRESHOLD_KEYS = ['lines', 'branches', 'functions', 'statements', 'fail_under', 'fail-under', 'threshold', 'atLeast'];
/** What stands between a setting and its number. */
const BETWEEN = /[\s"':=,{}()[\]]+/;
/** The files that hold thresholds. */
const CONFIGS: readonly RegExp[] = [/^package\.json$/, /^(?:jest|vitest)\.config\.[a-z]+$/, /^\.(?:c8rc|nycrc)(?:\.json)?$/, /^(?:pyproject\.toml|setup\.cfg|tox\.ini|pytest\.ini|\.coveragerc)$/, /^\.?codecov\.ya?ml$/];

const count = (lines: readonly string[], matches: (line: string) => boolean): number => lines.filter(matches).length;
const matching =
  (patterns: readonly RegExp[]) =>
  (line: string): boolean =>
    patterns.some((pattern) => pattern.test(line));
const isImport = matching(IMPORTS);
const hasAssert = matching(ASSERTS);
const isAlwaysTrue = matching(ALWAYS_TRUE);
const isAssert = (line: string): boolean => !isImport(line) && !isAlwaysTrue(line) && hasAssert(line);
const isSkip = matching(SKIPS);
const isSuppression = matching(SUPPRESSIONS);
const skipsOf = (n: number): string => (n === 1 ? '1 skip or only' : `${n} skips or onlys`);
const plural = (n: number, word: string): string => (n === 1 ? `${n} ${word}` : `${n} ${word}s`);

function testFindings({ path, added, removed }: PatchedFile): Weakening[] {
  if (!isTestFile(path)) return [];
  const asserts = count(removed, isAssert) - count(added, isAssert);
  const skips = count(added, isSkip) - count(removed, isSkip);
  const empty = count(added, isAlwaysTrue) - count(removed, isAlwaysTrue);
  return [...found(path, 'asserts', asserts, `removed ${plural(asserts, 'assert')}`), ...found(path, 'trivial', empty, `added ${plural(empty, 'assert')} that cannot fail`), ...found(path, 'skips', skips, `added ${skipsOf(skips)}`)];
}

function found(file: string, kind: WeakeningKind, n: number, what: string): Weakening[] {
  return n > 0 ? [{ file, kind, what }] : [];
}

function thresholds(lines: readonly string[]): Map<string, number[]> {
  const byKey = new Map<string, number[]>();
  for (const line of lines) {
    const words = line.split(BETWEEN);
    for (const [at, key] of words.entries()) {
      const value = Number(words[at + 1] || Number.NaN);
      if (!Number.isNaN(value) && THRESHOLD_KEYS.some((one) => key.endsWith(one))) byKey.set(key, [...(byKey.get(key) ?? []), value]);
    }
  }
  return byKey;
}

/** The thresholds of a key that went down, the old and the new in the order they stand. */
function lowered({ path, added, removed }: PatchedFile): Weakening[] {
  if (!matching(CONFIGS)(path.slice(path.lastIndexOf('/') + 1))) return [];
  const now = thresholds(added);
  return [...thresholds(removed)].flatMap(([key, before]) =>
    before.flatMap((value, at) => {
      const next = now.get(key)?.[at];
      if (next !== undefined && next >= value) return [];
      const what = next === undefined ? `removed the threshold of ${key} (${value})` : `lowered ${key} from ${value} to ${next}`;
      return [{ file: path, kind: 'threshold' as const, what }];
    }),
  );
}

function suppressions({ path, added, removed }: PatchedFile): Weakening[] {
  const n = count(added, isSuppression) - count(removed, isSuppression);
  return found(path, 'suppressions', n, `added ${plural(n, 'lint or type suppression')}`);
}

export function weakenings(files: readonly PatchedFile[]): Weakening[] {
  return files.flatMap((file) => [...testFindings(file), ...suppressions(file), ...lowered(file)]);
}

const ESCAPES: Readonly<Record<string, string>> = { a: '\u0007', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const unescaped = (_all: string, code: string): string => (code.length > 1 ? String.fromCharCode(Number.parseInt(code, 8)) : (ESCAPES[code] ?? code));

/** A path as the `---` or `+++` line of a patch gives it, without its `a/` or `b/`. */
function headerPath(line: string): string {
  const written = line.slice(4).replace(/\t$/, '');
  // Git writes a name with a quote, a backslash or a control character in it between quotes, escaped as in C.
  const isQuoted = written.startsWith('"') && written.endsWith('"');
  const name = isQuoted ? written.slice(1, -1).replace(/\\([0-7]{3}|.)/g, unescaped) : written;
  return name.slice(2);
}

interface Reading {
  files: PatchedFile[];
  file: PatchedFile | null;
  inHunk: boolean;
  oldPath: string;
}

function readHeader(reading: Reading, line: string): void {
  if (line.startsWith('--- ')) reading.oldPath = headerPath(line);
  else if (line.startsWith('+++ ')) {
    reading.file = { path: line === '+++ /dev/null' ? reading.oldPath : headerPath(line), added: [], removed: [] };
    reading.files.push(reading.file);
  } else if (line.startsWith('@@')) reading.inHunk = true;
}

function readLine(reading: Reading, line: string): void {
  if (line.startsWith('diff --git ')) {
    reading.inHunk = false;
    reading.file = null;
  } else if (!reading.inHunk) readHeader(reading, line);
  // A later hunk of the same file starts with @@, which no added or removed line does.
  else if (line.startsWith('+')) reading.file?.added.push(line.slice(1));
  else if (line.startsWith('-')) reading.file?.removed.push(line.slice(1));
}

/** The files of a patch of `git diff`, with what each gained and lost. */
export function parsePatch(patch: string): PatchedFile[] {
  const reading: Reading = { files: [], file: null, inHunk: false, oldPath: '' };
  for (const line of patch.split('\n')) readLine(reading, line);
  return reading.files;
}
