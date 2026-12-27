#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/*
 * Test coverage per file: every file at 100% of its lines, branches and functions. Reads the two coverage summaries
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
 * Coverage is measured in CI, on Linux: a Mac takes other platform branches.
 *
 *   node scripts/check-coverage.ts   check (npm run coverage:check)
 *
 * Exit 0: every file at 100%. 1: one below. 2: a summary is missing or unreadable, or an argument was given.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { byCodePoint, STDIO, type Io } from './gates/ratchet.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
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
  return new Map(
    ran.map(([file, detail]): [string, Misses] => {
      const lines = sourceLines(file);
      return [file, { lines: 0, branches: loaderBranches(detail, lines), functions: loaderFunctions(detail, lines) }];
    }),
  );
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

const show = (misses: Misses): string => METRICS.map((m) => `${m} ${String(misses[m])}`).join(', ');

/** The check: a line for each file that leaves something uncovered. */
function check(current: Files, io: Io): number {
  const files = Object.entries(current);
  const short = files.filter(([, misses]) => !isFull(misses));
  for (const [file, misses] of short) io.err(`BELOW ${file}: uncovered ${show(misses)}`);
  if (short.length > 0) {
    io.err(`coverage FAILED: ${String(short.length)} file(s) below 100% (see above). coverage/ has the reports.`);
    return 1;
  }
  io.out(`coverage ok: ${String(files.length)} files, every one at 100% lines, branches and functions`);
  return 0;
}

function main(argv: readonly string[], io: Io = STDIO, root: string = ROOT): number {
  const unknown = argv.at(0);
  if (unknown !== undefined) {
    io.err(`coverage: unknown argument: ${unknown}`);
    return 2;
  }
  try {
    return check(measured(root), io);
  } catch (error) {
    io.err(`coverage: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

export { loaderNoise, main, mergeSummaries, missed, withoutNoise };

const entry = process.argv.at(1);
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
