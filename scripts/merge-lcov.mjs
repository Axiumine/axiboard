#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Merges the lcov reports of `npm run test:coverage` (coverage/node: the node:test suite under c8, coverage/vitest:
// the renderer's vitest suite, and server/coverage: the same command in server/, when it ran there) into
// coverage/lcov.info, the file Qodana reads for the coverage of a JavaScript project.
//
//   node scripts/merge-lcov.mjs [report.info ...]     (npm run coverage:lcov)
//
// A file in both reports is covered where either report covers it: hit counts add up. The LAST report decides which lines,
// functions and branches the file has: vitest lists the executable lines of the source, c8 also its comments, blank lines
// and the wrapper esbuild adds around a renderer file. A file c8 lists as not loaded at all (one `(empty-report)`
// function, every line unhit) gives way to the other report's data. Paths are made relative to the repository, with a
// forward slash, as Qodana wants them.
// Exit status: 0 written, 2 when no report could be read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const OUTPUT = join('coverage', 'lcov.info');
export const REPORTS = [join('coverage', 'node', 'lcov.info'), join('coverage', 'vitest', 'lcov.info'), join('server', 'coverage', 'lcov.info')];

/** The folder the relative paths of a report start from: server/ writes them from its own. */
const folderOf = (/** @type {string} */ report) => (report.startsWith(`server${sep}`) ? 'server' : '');

/**
 * A file of a report, by lcov's items: line, function name or "line,block,branch" to a hit count (null: a branch never reached).
 * @typedef {{ da: Map<string, number | null>, fn: Map<string, string>, fnda: Map<string, number | null>, brda: Map<string, number | null>, unloaded: boolean }} LcovRecord
 */
/** @typedef {Map<string, LcovRecord>} LcovFiles */

/** @returns {LcovRecord} */
const emptyRecord = () => ({ da: new Map(), fn: new Map(), fnda: new Map(), brda: new Map(), unloaded: false });

/** `count` of an lcov field: a number, or null for the branch that was never reached ("-"). */
const hits = (/** @type {string} */ text) => (text === '-' ? null : Number(text));

/**
 * Adds two hit counts; `a` is undefined for the first report that has the item, and a branch no report reached is null.
 * @param {number | null | undefined} a
 * @param {number | null} b
 * @returns {number | null}
 */
function add(a, b) {
  if (a === undefined) return b;
  if (b === null) return a;
  return a === null ? b : a + b;
}

// Line 1 of a first-party file is its licence header (test/license-headers.test.js), or the `#!` line before it: never code.
// What a report lists there is what esbuild puts ahead of a compiled file (the `__copyProps` and `get` helpers, a branch).
const NOT_CODE = '1';
/** c8 (`all: true`) writes a file no test loaded as one function with this name, and EVERY line of the file as unhit. */
const UNLOADED = '(empty-report)';

/** @type {Record<string, (record: LcovRecord, parts: string[]) => void>} */
const FIELDS = {
  DA: (record, [line, count]) => {
    if (line !== NOT_CODE) record.da.set(line, add(record.da.get(line), hits(count)));
  },
  FN: (record, [line, name]) => {
    if (name === UNLOADED) record.unloaded = true;
    else if (line !== NOT_CODE) record.fn.set(name, line);
  },
  FNDA: (record, [count, name]) => {
    if (record.fn.has(name)) record.fnda.set(name, add(record.fnda.get(name), hits(count)));
  },
  BRDA: (record, [line, block, branch, taken]) => {
    const key = `${line},${block},${branch}`;
    if (line !== NOT_CODE) record.brda.set(key, add(record.brda.get(key), hits(taken)));
  },
};

/**
 * The file of a `SF:` line, relative to `root` with forward slashes.
 * @param {string} file
 * @param {string} root
 * @param {string} [folder] where a relative path starts from, under `root`
 */
export function normalize(file, root, folder = '') {
  const inside = isAbsolute(file) ? relative(root, file) : join(folder, file);
  return inside.split(sep).join('/');
}

const isEmptyReport = (/** @type {LcovRecord} */ record) => record.unloaded;

/**
 * Two records of one file: the later one decides which lines, functions and branches exist, the earlier one only adds its
 * hits to those. Two readers list a file differently: vitest lists the executable lines of the source it ran, c8 the lines
 * of the code it ran, which for a renderer file is the CommonJS wrapper esbuild made of it (a `DA:1`, `get`, `__name`
 * that are no line of the source). The vitest report comes last, so the figure is the one of the source.
 * @param {LcovRecord} base
 * @param {LcovRecord} top
 */
function overlay(base, top) {
  const merged = emptyRecord();
  for (const [line, hit] of top.da) merged.da.set(line, add(base.da.get(line), hit));
  for (const [name, line] of top.fn) {
    merged.fn.set(name, line);
    merged.fnda.set(name, add(base.fnda.get(name), top.fnda.get(name) ?? 0));
  }
  for (const [key, taken] of top.brda) merged.brda.set(key, add(base.brda.get(key), taken));
  return merged;
}

/**
 * Keeps `record` among `files`. An empty report counts comments, imports and blank lines as unhit, which the other
 * reader never lists: it gives way to a report with data, in either order.
 * @param {LcovFiles} files
 * @param {string} file
 * @param {LcovRecord} record
 */
function store(files, file, record) {
  const kept = files.get(file);
  if (kept === undefined || isEmptyReport(kept)) files.set(file, record);
  else if (!isEmptyReport(record)) files.set(file, overlay(kept, record));
}

/**
 * The field and the value of a line of a report: `SF:src/a.ts` is `['SF', 'src/a.ts']`, `end_of_record` has no value.
 * @param {string} line
 */
function splitLine(line) {
  const colon = line.indexOf(':');
  return colon < 0 ? [line.trim(), ''] : [line.slice(0, colon), line.slice(colon + 1).trim()];
}

/**
 * Reads the text of an lcov report into `files` (a Map of file to record), adding to what is there.
 * @param {string} text
 * @param {string} root
 * @param {LcovFiles} [files]
 * @param {string} [folder] where the report's relative paths start from
 */
export function parseLcov(text, root, files = new Map(), folder = '') {
  let file = '';
  /** @type {LcovRecord | undefined} */
  let record;
  for (const line of text.split('\n')) {
    const [name, value] = splitLine(line);
    if (name === 'SF') {
      file = normalize(value, root, folder);
      record = emptyRecord();
    } else if (name === 'end_of_record') {
      if (record !== undefined) store(files, file, record);
      record = undefined;
    } else if (record !== undefined && name in FIELDS) {
      FIELDS[name](record, value.split(','));
    }
  }
  if (record !== undefined) store(files, file, record);
  return files;
}

const count = (/** @type {Map<string, number | null>} */ counts) => [...counts.values()].filter((taken) => taken !== null && taken > 0).length;
const shown = (/** @type {number | null} */ taken) => (taken === null ? '-' : String(taken));
const numeric = (/** @type {string} */ a, /** @type {string} */ b) => Number(a) - Number(b);

/**
 * Orders the keys "line,block,branch" by their numbers, one after the other.
 * @param {string} a
 * @param {string} b
 */
function byNumbers(a, b) {
  const left = a.split(',').map(Number);
  const right = b.split(',').map(Number);
  return left.reduce((order, part, index) => (order === 0 ? part - right[index] : order), 0);
}

/**
 * The lines of one file's record, sorted so that equal input gives equal output.
 * @param {string} file
 * @param {LcovRecord} record
 */
function recordLines(file, record) {
  const functions = [...record.fn.entries()].sort(([, a], [, b]) => numeric(a, b));
  const lines = [...record.da.entries()].sort(([a], [b]) => numeric(a, b));
  const branches = [...record.brda.entries()].sort(([a], [b]) => byNumbers(a, b));

  return [
    'TN:',
    `SF:${file}`,
    ...functions.map(([name, line]) => `FN:${line},${name}`),
    ...functions.map(([name]) => `FNDA:${shown(record.fnda.get(name) ?? 0)},${name}`),
    `FNF:${functions.length}`,
    `FNH:${count(record.fnda)}`,
    ...branches.map(([key, taken]) => `BRDA:${key},${shown(taken)}`),
    `BRF:${branches.length}`,
    `BRH:${count(record.brda)}`,
    ...lines.map(([line, hit]) => `DA:${line},${shown(hit)}`),
    `LF:${lines.length}`,
    `LH:${count(record.da)}`,
    'end_of_record',
  ];
}

/**
 * The text of the merged report, files in order of path.
 * @param {LcovFiles} files
 */
export function formatLcov(files) {
  const records = [...files].sort(([a], [b]) => Number(a > b) - Number(a < b));
  return records.flatMap(([file, record]) => recordLines(file, record)).join('\n') + '\n';
}

/**
 * Merges the reports that exist among `reports` (paths from `root`) into `output`. Answers how many it read.
 * @param {{ root: string, reports: string[], output: string }} options
 */
export function mergeReports({ root, reports, output }) {
  const present = reports.filter((report) => existsSync(resolve(root, report)));
  /** @type {LcovFiles} */
  const files = new Map();
  for (const report of present) parseLcov(readFileSync(resolve(root, report), 'utf8'), root, files, folderOf(report));
  if (present.length === 0) return 0;

  mkdirSync(dirname(resolve(root, output)), { recursive: true });
  writeFileSync(resolve(root, output), formatLcov(files));
  return present.length;
}

/**
 * Answers the exit status. `given` is for tests: `root`, `log`.
 * @param {string[]} argv
 * @param {{ root?: string, log?: (line: string) => void }} [given]
 */
export function main(argv, given = {}) {
  const { root = process.cwd(), log = console.error } = given;
  const reports = argv.length > 0 ? argv : REPORTS;
  const read = mergeReports({ root, reports, output: OUTPUT });
  if (read === 0) {
    log(`merge-lcov: none of ${reports.join(', ')} exists: run npm run test:coverage first`);
    return 2;
  }

  log(`merge-lcov: ${read} report${read === 1 ? '' : 's'} merged into ${OUTPUT}`);
  return 0;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
