#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Makes the raw V8 coverage of a test run (the files c8 leaves in coverage/node/tmp) safe and small to report.
//
//   node scripts/dedupe-v8-coverage.mjs [folder]     (npm run test:coverage, between the run and `c8 report`)
//
// It works on one raw file at a time (the node suite leaves about 2,500 of them, 3.1 GB together: loaded all at once they
// do not fit in the heap of a runner), in two steps.
//
// 1. Foreign scripts. Every process also reports Node's own modules (`node:fs`, `node:internal/...`) and the packages of
//    node_modules: about three quarters of the raw data, and none of it can be a file of this repository, which is all c8
//    reports. They are taken out, with their source maps.
// 2. Other forms of a file. The run loads one file in more than one form: as CommonJS and as an ES module through tsx, bundled by esbuild, run as a
//    script. V8 names each of them by the file's path. c8 merges the files by that name, then reads every range through the
//    one source map it keeps for the name, so the ranges of the other forms land on the wrong lines of the source and a covered
//    file shows comments and type declarations as uncovered. Per file, only the form that exercised the most functions stays;
//    the others are taken out of every process's report (and their source maps with them).
// Exit status: 0 done, 2 when the folder has no report.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_DIR = join('coverage', 'node', 'tmp');

/** @typedef {{ ranges: { endOffset: number, count: number }[] }} FunctionCoverage */
/** @typedef {{ url: string, functions: FunctionCoverage[] }} Script */
/** @typedef {{ result: Script[], 'source-map-cache'?: Record<string, unknown> }} RawReport */
/** The forms of one file, by size: in how many processes each ran and how much of it. @typedef {Map<number, { processes: number, weight: number }>} Sizes */
/** @typedef {Map<string, Sizes>} Forms */

/** The length of the code a script holds: the form of the file it is. */
export const sizeOf = (/** @type {Script} */ script) => script.functions.at(0)?.ranges.at(0)?.endOffset ?? 0;

/** How much of the script ran: the functions with a range that was executed. */
export const weightOf = (/** @type {Script} */ script) => script.functions.filter((fn) => fn.ranges.some((range) => range.count > 0)).length;

/**
 * Adds the script to what is known of its file: per size, in how many processes it ran and how much of it.
 * @param {Forms} forms
 * @param {Script} script
 */
function tally(forms, script) {
  /** @type {Sizes} */
  const sizes = forms.get(script.url) ?? new Map();
  const seen = sizes.get(sizeOf(script)) ?? { processes: 0, weight: 0 };
  seen.processes += 1;
  seen.weight += weightOf(script);
  sizes.set(sizeOf(script), seen);
  forms.set(script.url, sizes);
}

/**
 * The size of the form that stays, per file: the one that ran most, then the one of most processes, then the longest.
 * @param {Forms} forms
 */
export function winners(forms) {
  /** @type {Map<string, number>} */
  const best = new Map();
  for (const [url, sizes] of forms) {
    const order = [...sizes].sort(([sizeA, a], [sizeB, b]) => b.weight - a.weight || b.processes - a.processes || sizeB - sizeA);
    best.set(url, order[0][0]);
  }
  return best;
}

/** The raw reports of `dir`: their names. */
const reportNames = (/** @type {string} */ dir) => readdirSync(dir).filter((name) => name.endsWith('.json'));

/** @type {(dir: string, name: string) => RawReport} */
const readReport = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));

/** Whether a script is not a file of this repository for sure: a module of Node itself (`node:fs`) or a package in node_modules. */
export const isForeign = (/** @type {Script} */ script) => script.url.startsWith('node:') || script.url.includes('/node_modules/');

/**
 * Writes `report` back with the scripts of `kept` only, and the source maps of those.
 * @param {string} dir
 * @param {string} name
 * @param {RawReport} report
 * @param {Script[]} kept
 */
function rewrite(dir, name, report, kept) {
  const cache = report['source-map-cache'] ?? {};
  const stays = new Set(kept);
  for (const script of report.result) if (!stays.has(script)) delete cache[script.url];
  writeFileSync(join(dir, name), JSON.stringify({ ...report, result: kept, 'source-map-cache': cache }));
}

/**
 * Takes the scripts `keep` refuses out of each report of `dir`, one report at a time. Answers how many it took out.
 * @param {string} dir
 * @param {(script: Script) => boolean} keep
 */
function filterReports(dir, keep) {
  let dropped = 0;
  for (const name of reportNames(dir)) {
    const report = readReport(dir, name);
    const kept = report.result.filter(keep);
    if (kept.length === report.result.length) continue;
    dropped += report.result.length - kept.length;
    rewrite(dir, name, report, kept);
  }
  return dropped;
}

/** Takes the scripts of Node itself and of node_modules out of every report of `dir`. Answers how many scripts it took out. */
export const prune = (/** @type {string} */ dir) => filterReports(dir, (script) => !isForeign(script));

/**
 * Rewrites the reports of `dir` so that each file is in one form only. Answers how many scripts it took out.
 * @param {string} dir
 */
export function dedupe(dir) {
  /** @type {Forms} */
  const forms = new Map();
  for (const name of reportNames(dir)) for (const script of readReport(dir, name).result) tally(forms, script);
  const best = winners(forms);
  return filterReports(dir, (script) => best.get(script.url) === sizeOf(script));
}

/**
 * Answers the exit status. `given` is for tests: `log`, `cwd`.
 * @param {string[]} argv
 * @param {{ log?: (line: string) => void, cwd?: string }} [given]
 */
export function main(argv, given = {}) {
  const { log = console.error, cwd = process.cwd() } = given;
  const dir = argv.at(0) ?? join(cwd, DEFAULT_DIR);
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    names = [];
  }
  if (!names.some((name) => name.endsWith('.json'))) {
    log(`dedupe-v8-coverage: no V8 report in ${dir}: run the tests under c8 first`);
    return 2;
  }
  log(`dedupe-v8-coverage: ${prune(dir)} script(s) of Node and of node_modules, then ${dedupe(dir)} of another form, taken out of ${dir}`);
  return 0;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
