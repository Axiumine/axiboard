#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Test coverage per file, held at 100% for new code and ratcheted for the rest. Reads the two coverage summaries
 * `npm run test:coverage` writes (coverage/node: the node:test suite under c8, .c8rc.json; coverage/vitest: the
 * renderer's vitest suite, vitest.config.mts) and, for every file, takes the better of the two for each of lines,
 * branches and functions.
 *
 * The node suite runs through tsx, which puts esbuild's helpers (__copyProps, __toESM...) at the top of every file it
 * turns to CommonJS; V8 counts their branches, mapped to line 1 of the file (or, in a file with no `export` statement
 * of its own that imports a default or a namespace, to its first import), as never taken, and they are not code of
 * ours. They are taken off a file that ran (coverage/node/coverage-final.json, from c8's json reporter).
 *
 * What is held is the number of uncovered lines, branches and functions of each file, not a percentage: V8 counts
 * some branches only when the code around them has run in a given way, so a file's total moves a little from one run
 * to the next while what is left uncovered does not (60 branches with 8 uncovered on one run, 58 with 8 on the next).
 *
 * - A file that is not in .coverage-baseline.json must have nothing uncovered: every new file is at 100%.
 * - A file in the baseline may not have more uncovered than it lists. The baseline lists only files that were below
 *   100% when this gate came; --update-baseline lowers the counts to today's and drops the files that reached 100%
 *   (from then on they are held there like a new file) and the files that are gone. It never adds a file.
 *
 * Coverage is measured in CI, on Linux: a Mac takes other platform branches.
 *
 *   node scripts/check-coverage.ts                    check (npm run coverage:check)
 *   node scripts/check-coverage.ts --update-baseline  lower the counts
 *   node scripts/check-coverage.ts --init [--force]   write the counts from today's values
 *   node scripts/check-coverage.ts --strict           no baseline: every file at 100% (npm run coverage:strict; the release)
 *
 * With no file in the baseline the gate is strict by itself; --strict is that, whatever the baseline lists.
 *
 * Exit 0: no file over its count. 1: one over. 2: a summary or the baseline is missing or unreadable.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { byCodePoint, parseFlags, STDIO, type Flags, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_NAME = '.coverage-baseline.json';
const NODE_SUMMARY = 'coverage/node/coverage-summary.json';
const VITEST_SUMMARY = 'coverage/vitest/coverage-summary.json';
const NODE_DETAIL = 'coverage/node/coverage-final.json';
/** What esbuild's CommonJS output defines at the top of a file (tsx). */
const LOADER_HELPERS = new Set(['__defProp', '__getOwnPropDesc', '__getOwnPropNames', '__hasOwnProp', '__export', '__copyProps', '__toCommonJS', '__toESM', '__create', '__getProtoOf', '__reExport', '__name']);
const METRICS = ['lines', 'branches', 'functions'] as const;

type Metric = (typeof METRICS)[number];
/** What is uncovered of each metric: a number of lines, branches, functions. */
type Misses = Readonly<Record<Metric, number>>;
type Files = Readonly<Record<string, Misses>>;

interface Count {
  readonly total: number;
  readonly covered: number;
}

type Summary = Readonly<Record<string, Readonly<Record<Metric, Count>>>>;

/** What c8 writes of a file in coverage-final.json (istanbul): the hit counts and where each branch and function is. */
interface Detail {
  readonly s: Readonly<Record<string, number>>;
  readonly b: Readonly<Record<string, readonly number[]>>;
  readonly branchMap: Readonly<Record<string, { readonly locations: readonly { readonly start: { readonly line: number } }[] }>>;
  readonly f: Readonly<Record<string, number>>;
  readonly fnMap: Readonly<Record<string, { readonly name: string; readonly loc: { readonly start: { readonly line: number } } }>>;
}

const NONE: Misses = { lines: 0, branches: 0, functions: 0 };

/** What a metric leaves uncovered. */
const missed = (count: Count): number => Math.max(count.total - count.covered, 0);

const missesOf = (entry: Readonly<Record<Metric, Count>>): Misses => ({
  lines: missed(entry.lines),
  branches: missed(entry.branches),
  functions: missed(entry.functions),
});

const fewest = (a: Misses, b: Misses): Misses => ({
  lines: Math.min(a.lines, b.lines),
  branches: Math.min(a.branches, b.branches),
  functions: Math.min(a.functions, b.functions),
});

const isFull = (misses: Misses): boolean => METRICS.every((metric) => misses[metric] === 0);

/** Every file of the summaries, by its path from `root`, with the fewest misses of each metric over the summaries. */
function mergeSummaries(root: string, summaries: readonly Summary[]): Record<string, Misses> {
  const files = new Map<string, Misses>();
  for (const summary of summaries) {
    for (const [file, entry] of Object.entries(summary)) {
      if (file === 'total') continue;
      const path = relative(root, file).split('\\').join('/');
      const seen = files.get(path);
      files.set(path, seen ? fewest(seen, missesOf(entry)) : missesOf(entry));
    }
  }
  return Object.fromEntries([...files].sort(([a], [b]) => byCodePoint(a, b)));
}

function readSummary(root: string, name: string): Summary {
  const path = join(root, name);
  if (!existsSync(path)) throw new Error(`${name} is missing: run npm run test:coverage first`);
  return JSON.parse(readFileSync(path, 'utf8')) as Summary;
}

/** The lines of a source file, or none when it is gone (a path in the report of another computer). */
function sourceLines(file: string): readonly string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
}

/**
 * Whether esbuild's helpers are mapped to this line of a file: line 1, or, in a file that has no `export` statement of its
 * own but imports a default or a namespace, its first import (an import has no branch of ours, so what is counted there is
 * the helper's).
 */
function loaderLine(lines: readonly string[], line: number): boolean {
  return line === 1 || (lines.at(line - 1) ?? '').startsWith('import ');
}

/** The branches the loader put at its lines of a file, which never run. */
function loaderBranches(detail: Detail, lines: readonly string[]): number {
  const maps = new Map(Object.entries(detail.branchMap));
  return Object.entries(detail.b).reduce((sum, [id, counts]) => {
    const locations = maps.get(id)?.locations ?? [];
    return sum + counts.filter((count, i) => count === 0 && loaderLine(lines, locations.at(i)?.start.line ?? 0)).length;
  }, 0);
}

/** The helper functions of the loader that never ran: the named ones, and the `get` of `__copyProps` (unnamed in the source). */
function loaderFunctions(detail: Detail, lines: readonly string[]): number {
  const fns = new Map(Object.entries(detail.fnMap));
  const isHelper = (id: string): boolean => {
    const fn = fns.get(id);
    return fn !== undefined && (LOADER_HELPERS.has(fn.name) || (fn.name === 'get' && loaderLine(lines, fn.loc.start.line)));
  };
  return Object.entries(detail.f).filter(([id, count]) => count === 0 && isHelper(id)).length;
}

/** For each file of the node suite that ran: the loader's branches and functions that did not (see the head of this file). */
function loaderNoise(root: string): ReadonlyMap<string, Misses> {
  const path = join(root, NODE_DETAIL);
  if (!existsSync(path)) return new Map();
  const details = JSON.parse(readFileSync(path, 'utf8')) as Record<string, Detail>;
  const ran = Object.entries(details).filter(([, detail]) => Object.values(detail.s).some((count) => count > 0));
  return new Map(ran.map(([file, detail]): [string, Misses] => {
    const lines = sourceLines(file);
    return [file, { lines: 0, branches: loaderBranches(detail, lines), functions: loaderFunctions(detail, lines) }];
  }));
}

const shrunk = (count: Count, noise: number): Count => ({ total: Math.max(count.total - noise, count.covered), covered: count.covered });

/** The summary with the loader's branches and functions taken off the totals of the files that ran. */
function withoutNoise(summary: Summary, noise: ReadonlyMap<string, Misses>): Summary {
  return Object.fromEntries(
    Object.entries(summary).map(([file, entry]) => {
      const found = noise.get(file);
      return [file, found === undefined ? entry : { ...entry, branches: shrunk(entry.branches, found.branches), functions: shrunk(entry.functions, found.functions) }];
    }),
  );
}

/** Every file's misses over the two suites, the node one without the loader's. */
function measured(root: string): Record<string, Misses> {
  const node = withoutNoise(readSummary(root, NODE_SUMMARY), loaderNoise(root));
  return mergeSummaries(root, [node, readSummary(root, VITEST_SUMMARY)]);
}

function isFiles(value: unknown): value is Record<string, Misses> {
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every(
    (entry: unknown) =>
      typeof entry === 'object' && entry !== null && METRICS.every((m) => Number.isInteger(Reflect.get(entry, m))),
  );
}

function loadCeilings(path: string): Record<string, Misses> {
  if (!existsSync(path)) return {};
  const files = (JSON.parse(readFileSync(path, 'utf8')) as { files?: unknown }).files;
  if (!isFiles(files)) throw new Error(`${BASELINE_NAME} is not a valid coverage baseline`);
  return { ...files };
}

function writeCeilings(path: string, files: Files): void {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => byCodePoint(a, b)));
  writeFileSync(path, `${JSON.stringify({ version: 2, files: sorted }, null, 2)}\n`, 'utf8');
}

const show = (misses: Misses): string => METRICS.map((m) => `${m} ${String(misses[m])}`).join(', ');

interface Verdict {
  readonly over: readonly string[];
  readonly better: readonly string[];
}

function compare(current: Files, ceilings: Files): Verdict {
  const known = new Map(Object.entries(ceilings));
  const over: string[] = [];
  const better: string[] = [];
  for (const [file, now] of Object.entries(current)) {
    const ceiling = known.get(file) ?? NONE;
    if (METRICS.some((metric) => now[metric] > ceiling[metric])) {
      over.push(`${known.has(file) ? 'MORE' : 'NEW '}  ${file}: uncovered ${show(now)} (allowed: ${show(ceiling)})`);
    } else if (METRICS.some((metric) => now[metric] < ceiling[metric])) {
      better.push(`better: ${file}: uncovered ${show(now)}`);
    }
  }
  return { over, better };
}

/** The counts lowered to `current`; files at 100% or gone dropped; nothing is ever added. */
function lowered(current: Files, ceilings: Files): Record<string, Misses> {
  const now = new Map(Object.entries(current));
  return Object.fromEntries(
    Object.entries(ceilings).flatMap(([file, ceiling]) => {
      const value = now.get(file);
      if (value === undefined) return [];
      const next = fewest(ceiling, value);
      return isFull(next) ? [] : [[file, next]];
    }),
  );
}

function totals(current: Files): string {
  const values = Object.values(current);
  const sum = (metric: Metric): number => values.reduce((all, misses) => all + misses[metric], 0);
  const full = values.filter(isFull).length;
  const sums = METRICS.map((m) => `${m} ${String(sum(m))}`).join(', ');
  return `${String(values.length)} files, ${String(full)} at 100%; uncovered ${sums}`;
}

/** --init: the baseline from today's values; it exists already, only --force replaces it. */
function runInit(path: string, current: Files, flags: Flags, io: Io): number {
  if (existsSync(path) && !flags.force) {
    io.err(`coverage: ${BASELINE_NAME} exists: use --force to overwrite`);
    return 2;
  }
  writeCeilings(path, Object.fromEntries(Object.entries(current).filter(([, misses]) => !isFull(misses))));
  io.out(`coverage: wrote ${BASELINE_NAME}; ${totals(current)}`);
  return 0;
}

/** What a failed check says: strict, every file below 100%; else the files over their count. */
function failure(strict: boolean, over: number): string {
  if (strict) return `coverage FAILED (strict): ${String(over)} file(s) below 100% (see above). coverage/ has the reports.`;
  return 'coverage FAILED: a new file below 100% or a file with more uncovered than before (see above). coverage/ has the reports.';
}

/** The check; strict reads no baseline. */
function runCheck(path: string, current: Files, mode: { flags: Flags; strict: boolean }, io: Io): number {
  const { flags, strict } = mode;
  const ceilings = strict ? {} : loadCeilings(path);
  const verdict = compare(current, ceilings);
  for (const line of verdict.over) io.err(line);
  if (verdict.over.length > 0) {
    io.err(failure(strict, verdict.over.length));
    return 1;
  }
  if (flags.update) {
    writeCeilings(path, lowered(current, ceilings));
    io.out(`coverage: ${BASELINE_NAME} updated`);
  } else if (verdict.better.length > 0) {
    io.out(`coverage: ${String(verdict.better.length)} file(s) better than the baseline (run --update-baseline to lock it in)`);
  }
  io.out(`coverage ok: ${totals(current)}`);
  return 0;
}

function run(path: string, current: Files, mode: { flags: Flags; strict: boolean }, io: Io): number {
  const { flags, strict } = mode;
  if (strict && (flags.init || flags.update)) {
    io.err('coverage: --strict reads no baseline: it cannot go with --init or --update-baseline');
    return 2;
  }
  return flags.init ? runInit(path, current, flags, io) : runCheck(path, current, mode, io);
}

function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): number {
  const { flags, unknown } = parseFlags(argv.filter((arg) => arg !== '--strict'));
  if (flags === undefined) {
    io.err(`coverage: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    return run(join(root, BASELINE_NAME), measured(root), { flags, strict: argv.includes('--strict') }, io);
  } catch (error) {
    io.err(`coverage: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { compare, loaderNoise, lowered, main, mergeSummaries, missed, withoutNoise };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
