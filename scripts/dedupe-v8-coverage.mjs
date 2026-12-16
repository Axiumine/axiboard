#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Makes the raw V8 coverage of a test run (the files c8 leaves in coverage/node/tmp) safe to report.
//
//   node scripts/dedupe-v8-coverage.mjs [folder]     (npm run test:coverage, between the run and `c8 report`)
//
// The run loads one file in more than one form: as CommonJS and as an ES module through tsx, bundled by esbuild, run as a
// script. V8 names each of them by the file's path. c8 merges the files by that name, then reads every range through the
// one source map it keeps for the name, so the ranges of the other forms land on the wrong lines of the source and a covered
// file shows comments and type declarations as uncovered. Per file, only the form that exercised the most functions stays;
// the others are taken out of every process's report (and their source maps with them).
// Exit status: 0 done, 2 when the folder has no report.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_DIR = join('coverage', 'node', 'tmp');

/** The length of the code a script holds: the form of the file it is. */
export const sizeOf = (script) => script.functions.at(0)?.ranges.at(0)?.endOffset ?? 0;

/** How much of the script ran: the functions with a range that was executed. */
export const weightOf = (script) => script.functions.filter((fn) => fn.ranges.some((range) => range.count > 0)).length;

/** Adds the script to what is known of its file: per size, in how many processes it ran and how much of it. */
function tally(forms, script) {
  const sizes = forms.get(script.url) ?? new Map();
  const seen = sizes.get(sizeOf(script)) ?? { processes: 0, weight: 0 };
  seen.processes += 1;
  seen.weight += weightOf(script);
  sizes.set(sizeOf(script), seen);
  forms.set(script.url, sizes);
}

/** The size of the form that stays, per file: the one that ran most, then the one of most processes, then the longest. */
export function winners(forms) {
  const best = new Map();
  for (const [url, sizes] of forms) {
    const order = [...sizes].sort(([sizeA, a], [sizeB, b]) => b.weight - a.weight || b.processes - a.processes || sizeB - sizeA);
    best.set(url, order[0][0]);
  }
  return best;
}

/** Rewrites the reports of `dir` so that each file is in one form only. Answers how many scripts it took out. */
export function dedupe(dir) {
  const reports = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => ({ name, report: JSON.parse(readFileSync(join(dir, name), 'utf8')) }));
  const forms = new Map();
  for (const { report } of reports) for (const script of report.result) tally(forms, script);
  const best = winners(forms);

  let dropped = 0;
  for (const { name, report } of reports) {
    const kept = report.result.filter((script) => best.get(script.url) === sizeOf(script));
    if (kept.length === report.result.length) continue;
    const cache = report['source-map-cache'] ?? {};
    for (const script of report.result) if (!kept.includes(script)) delete cache[script.url];
    dropped += report.result.length - kept.length;
    writeFileSync(join(dir, name), JSON.stringify({ ...report, result: kept, 'source-map-cache': cache }));
  }
  return dropped;
}

/** Answers the exit status. `given` is for tests: `log`, `cwd`. */
export function main(argv, given = {}) {
  const { log = console.error, cwd = process.cwd() } = given;
  const dir = argv.at(0) ?? join(cwd, DEFAULT_DIR);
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
  log(`dedupe-v8-coverage: ${dedupe(dir)} script(s) of another form taken out of ${dir}`);
  return 0;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
