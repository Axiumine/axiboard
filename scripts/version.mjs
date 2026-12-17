#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one version of the repository. Axiboard, Axiboard Mobile and Axiboard Remote are released together, by one
// tag, so every file that carries a version carries the same one.
//
//   node scripts/version.mjs 1.2.3     write it in all of them (npm run version:set -- 1.2.3)
//   node scripts/version.mjs --check   print it, or fail and say which file has another (release.yml)
//
// It needs no package and no type stripping: the release runs it before any install, on the runner's own Node.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /^\d+\.\d+\.\d+$/;

/** The files, each with the objects in it that hold a `version`. */
const manifest = (/** @type {any} */ json) => [json];
const lock = (/** @type {any} */ json) => [json, json.packages['']];
/** @type {ReadonlyArray<readonly [string, (json: any) => any[]]>} */
export const FILES = [
  ['package.json', manifest],
  ['package-lock.json', lock],
  ['companion/package.json', manifest],
  ['companion/package-lock.json', lock],
  ['companion/app.json', (/** @type {any} */ json) => [json.expo]],
  ['companion/desktop/package.json', manifest],
  ['companion/desktop/package-lock.json', lock],
];

/**
 * @param {string} root
 * @param {string} file
 */
const readJson = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

/**
 * Writes `version` in every file.
 * @param {string} version
 * @param {string} [root]
 */
export function setVersion(version, root = ROOT) {
  if (!VERSION.test(version)) throw new Error(`"${version}" is not MAJOR.MINOR.PATCH`); // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored digits and dots, nothing to backtrack
  for (const [file, holders] of FILES) {
    const json = readJson(root, file);
    for (const holder of holders(json)) holder.version = version;
    writeFileSync(join(root, file), `${JSON.stringify(json, null, 2)}\n`);
  }
}

/** The version of package.json; throws when another file has a different one. @param {string} [root] */
export function checkVersion(root = ROOT) {
  const { version } = readJson(root, 'package.json');
  const other = FILES.flatMap(([file, holders]) => {
    const found = holders(readJson(root, file)).find((holder) => holder.version !== version);
    return found ? [`${file} has ${found.version}`] : [];
  });
  if (other.length > 0) throw new Error(`package.json has ${version}, but ${other.join(', ')}: run npm run version:set -- ${version}`);
  return version;
}

/**
 * @param {readonly string[]} argv
 * @param {{ root?: string, out?: (line: string) => void, err?: (line: string) => void }} [io]
 */
export function main(argv, io = {}) {
  const { root = ROOT, out = console.log, err = console.error } = io;
  const [wanted] = argv;
  if (argv.length !== 1 || !wanted) {
    err('usage: node scripts/version.mjs <MAJOR.MINOR.PATCH> | --check');
    return 2;
  }
  try {
    if (wanted !== '--check') setVersion(wanted, root);
    out(checkVersion(root));
    return 0;
  } catch (error) {
    err(/** @type {Error} */ (error).message);
    return 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
