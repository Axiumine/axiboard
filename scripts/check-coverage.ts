#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Test coverage per file, held at 100% for new code and ratcheted for the rest. Reads the two coverage summaries
 * `npm run test:coverage` writes (coverage/node: the node:test suite under c8, .c8rc.json; coverage/vitest: the
 * renderer's vitest suite, vitest.config.mts) and, for every file, takes the better of the two for each of lines,
 * branches and functions.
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
 *
 * Exit 0: no file over its count. 1: one over. 2: a summary or the baseline is missing or unreadable.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { byCodePoint, parseFlags, STDIO, type Flags, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_NAME = '.coverage-baseline.json';
const SUMMARIES = ['coverage/node/coverage-summary.json', 'coverage/vitest/coverage-summary.json'];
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

function readSummaries(root: string): Summary[] {
  return SUMMARIES.map((name) => {
    const path = join(root, name);
    if (!existsSync(path)) throw new Error(`${name} is missing: run npm run test:coverage first`);
    return JSON.parse(readFileSync(path, 'utf8')) as Summary;
  });
}

function isFiles(value: unknown): value is Record<string, Misses> {
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every(
    (entry) =>
      typeof entry === 'object' && entry !== null && METRICS.every((m) => Number.isInteger((entry as Misses)[m])),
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

function run(path: string, current: Files, flags: Flags, io: Io): number {
  if (flags.init) {
    if (existsSync(path) && !flags.force) {
      io.err(`coverage: ${BASELINE_NAME} exists: use --force to overwrite`);
      return 2;
    }
    writeCeilings(path, Object.fromEntries(Object.entries(current).filter(([, misses]) => !isFull(misses))));
    io.out(`coverage: wrote ${BASELINE_NAME}; ${totals(current)}`);
    return 0;
  }
  const ceilings = loadCeilings(path);
  const verdict = compare(current, ceilings);
  for (const line of verdict.over) io.err(line);
  if (verdict.over.length > 0) {
    io.err('coverage FAILED: a new file below 100% or a file with more uncovered than before (see above). coverage/ has the reports.');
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

function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): number {
  const { flags, unknown } = parseFlags(argv);
  if (flags === undefined) {
    io.err(`coverage: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    return run(join(root, BASELINE_NAME), mergeSummaries(root, readSummaries(root)), flags, io);
  } catch (error) {
    io.err(`coverage: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { compare, lowered, main, mergeSummaries, missed };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
