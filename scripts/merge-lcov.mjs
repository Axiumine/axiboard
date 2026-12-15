#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Merges the two lcov reports of `npm run test:coverage` (coverage/node: the node:test suite under c8, coverage/vitest:
// the renderer's vitest suite) into coverage/lcov.info, the file Qodana reads for the coverage of a JavaScript project.
//
//   node scripts/merge-lcov.mjs [report.info ...]     (npm run coverage:lcov)
//
// A file in both reports is covered where either report covers it: hit counts add up, lines, functions and branches are
// the union. Paths are made relative to the repository, with a forward slash, as Qodana wants them.
// Exit status: 0 written, 2 when no report could be read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const OUTPUT = join('coverage', 'lcov.info');
export const REPORTS = [join('coverage', 'node', 'lcov.info'), join('coverage', 'vitest', 'lcov.info')];

const emptyRecord = () => ({ da: new Map(), fn: new Map(), fnda: new Map(), brda: new Map() });

/** `count` of an lcov field: a number, or null for the branch that was never reached ("-"). */
const hits = (text) => (text === '-' ? null : Number(text));

/** Adds two hit counts; `a` is undefined for the first report that has the item, and a branch no report reached is null. */
function add(a, b) {
  if (a === undefined) return b;
  if (b === null) return a;
  return a === null ? b : a + b;
}

const FIELDS = {
  DA: (record, [line, count]) => record.da.set(line, add(record.da.get(line), hits(count))),
  FN: (record, [line, name]) => record.fn.set(name, line),
  FNDA: (record, [count, name]) => record.fnda.set(name, add(record.fnda.get(name), hits(count))),
  BRDA: (record, [line, block, branch, taken]) => {
    const key = `${line},${block},${branch}`;
    record.brda.set(key, add(record.brda.get(key), hits(taken)));
  },
};

/** The file of a `SF:` line, relative to `root` with forward slashes. */
export function normalize(file, root) {
  const inside = isAbsolute(file) ? relative(root, file) : file;
  return inside.split(sep).join('/');
}

/** Reads the text of an lcov report into `files` (a Map of file to record), adding to what is there. */
export function parseLcov(text, root, files = new Map()) {
  let record;
  for (const line of text.split('\n')) {
    const colon = line.indexOf(':');
    const name = colon < 0 ? line.trim() : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).trim();
    if (name === 'SF') {
      const file = normalize(value, root);
      record = files.get(file) ?? emptyRecord();
      files.set(file, record);
    } else if (name === 'end_of_record') {
      record = undefined;
    } else if (record !== undefined && name in FIELDS) {
      FIELDS[name](record, value.split(','));
    }
  }
  return files;
}

const count = (counts) => [...counts.values()].filter((taken) => taken !== null && taken > 0).length;
const shown = (taken) => (taken === null ? '-' : String(taken));
const numeric = (a, b) => Number(a) - Number(b);

/** Orders the keys "line,block,branch" by their numbers, one after the other. */
function byNumbers(a, b) {
  const left = a.split(',').map(Number);
  const right = b.split(',').map(Number);
  return left.reduce((order, part, index) => (order === 0 ? part - right[index] : order), 0);
}

/** The lines of one file's record, sorted so that equal input gives equal output. */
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

/** The text of the merged report, files in order of path. */
export function formatLcov(files) {
  const names = [...files.keys()].sort();
  return names.flatMap((file) => recordLines(file, files.get(file))).join('\n') + '\n';
}

/** Merges the reports that exist among `reports` (paths from `root`) into `output`. Answers how many it read. */
export function mergeReports({ root, reports, output }) {
  const present = reports.filter((report) => existsSync(resolve(root, report)));
  const files = new Map();
  for (const report of present) parseLcov(readFileSync(resolve(root, report), 'utf8'), root, files);
  if (present.length === 0) return 0;

  mkdirSync(dirname(resolve(root, output)), { recursive: true });
  writeFileSync(resolve(root, output), formatLcov(files));
  return present.length;
}

/** Answers the exit status. `given` is for tests: `root`, `log`. */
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
