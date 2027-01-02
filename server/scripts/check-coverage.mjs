#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test coverage per file: every file of src/ and scripts/ at 100% of its lines, branches and functions, with no list of
// what is let off. Reads the summary `c8` writes (coverage/coverage-summary.json, .c8rc.json). A file of types alone has
// no code to run, and is left out, of the lcov report too (coverage/lcov.info, which Qodana reads).
//
//   node scripts/check-coverage.mjs   (npm run test:coverage)
//
// Exit status: 0 every file at 100%, 1 one below, 2 nothing was measured.
import { transformSync } from 'esbuild';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** @type {readonly ('lines' | 'branches' | 'functions')[]} */
const METRICS = ['lines', 'branches', 'functions'];
const SUMMARY = join('coverage', 'coverage-summary.json');
const LCOV = join('coverage', 'lcov.info');
const END = 'end_of_record\n';
/** The folders that are measured, and in them what is code: not the tests beside it, nor declarations. */
const MEASURED = ['src', 'scripts'];
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const NOT_MEASURED = /\.(?:test|d)\.[cm]?[jt]sx?$/;

/** @typedef {Record<'lines' | 'branches' | 'functions', { total: number, covered: number }>} Entry */

/** Whether nothing of the file is left once its types are gone. */
export function typesOnly(/** @type {string} */ file) {
  if (!/\.(?:[cm]?ts|tsx)$/.test(file)) return false;
  const loader = file.endsWith('.tsx') ? 'tsx' : 'ts';
  return transformSync(readFileSync(file, 'utf8'), { loader, minify: true, legalComments: 'none' }).code.trim() === '';
}

/**
 * The files that leave something uncovered, with what.
 * @param {Record<string, Entry>} summary
 */
export function below(summary) {
  return Object.entries(summary)
    .filter(([file]) => file !== 'total')
    .map(([file, entry]) => ({ file, missed: METRICS.filter((metric) => entry[metric].covered < entry[metric].total).map((metric) => `${metric} ${entry[metric].total - entry[metric].covered}`) }))
    .filter(({ file, missed }) => missed.length > 0 && !typesOnly(file));
}

/**
 * The files of src/ and scripts/ that the summary does not name: what c8 was not told to read is not covered.
 * @param {string} root
 * @param {Record<string, unknown>} summary
 */
export function unmeasured(root, summary) {
  const files = MEASURED.filter((folder) => existsSync(join(root, folder))).flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' }).map((file) => join(root, folder, file)));
  return files.filter((file) => SOURCE.test(file) && !NOT_MEASURED.test(file) && !(file in summary) && !typesOnly(file));
}

/** Takes out of the lcov report the files of types alone: c8 lists every line of one no test loaded as not run. */
function leaveTypesOut(/** @type {string} */ root) {
  const path = join(root, LCOV);
  if (!existsSync(path)) return;
  const records = readFileSync(path, 'utf8').split(END);
  const code = records.filter((record) => {
    const file = /^SF:(.+)$/m.exec(record)?.[1];
    return file === undefined || !typesOnly(resolve(root, file));
  });
  writeFileSync(path, code.join(END));
}

/**
 * The lines of a file that the lcov report has as not run, or with a branch never taken: what a run on another computer
 * leaves is found without its report.
 * @param {string} root
 * @param {string} file
 */
function linesMissed(root, file) {
  const path = join(root, LCOV);
  const records = existsSync(path) ? readFileSync(path, 'utf8').split(END) : [];
  const record = records.find((one) => resolve(root, /^SF:(.+)$/m.exec(one)?.[1] ?? '') === file) ?? '';
  const lines = [...record.matchAll(/^(?:DA:(\d+),0|BRDA:(\d+),\d+,\d+,[0-])$/gm)].map((found) => Number(found[1] ?? found[2]));
  return [...new Set(lines)];
}

/**
 * Answers the exit status.
 * @param {string} root
 * @param {{ out?: (line: string) => void, err?: (line: string) => void }} [given]
 */
export function main(root, given = {}) {
  const { out = console.log, err = console.error } = given;
  const path = join(root, SUMMARY);
  const summary = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const measured = Object.keys(summary).filter((file) => file !== 'total').length;
  if (measured === 0) {
    err(`coverage: nothing was measured (${SUMMARY})`);
    return 2;
  }
  leaveTypesOut(root);
  const short = below(summary);
  const absent = unmeasured(root, summary);
  for (const { file, missed } of short) {
    const lines = linesMissed(root, file).join(', ');
    const where = lines && ` (line ${lines})`;
    err(`BELOW ${relative(root, file)}: uncovered ${missed.join(', ')}${where}`);
  }
  for (const file of absent) err(`NOT MEASURED ${relative(root, file)}: .c8rc.json does not read it`);
  if (short.length + absent.length > 0) {
    err(`coverage FAILED: ${short.length + absent.length} file(s) of server/ below 100% or not measured. coverage/ has the report.`);
    return 1;
  }
  out(`coverage ok: ${measured} files, every one at 100% lines, branches and functions`);
  return 0;
}

// Run, not imported.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(join(dirname(fileURLToPath(import.meta.url)), '..'));
}
