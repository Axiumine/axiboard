#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Checks what an installed app reads to update itself: the latest*.yml that electron-builder writes beside the packages,
// each with the version, and the name and SHA-512 of every file. The release workflow runs it after each build.
//
//   node scripts/check-update-feed.mjs [folder]     (dist by default)
//
// Exit status: 0 fine, 1 a problem (each on a line of its own, as an error of GitHub Actions).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { load } from 'js-yaml';
import pkg from '../package.json' with { type: 'json' };

/** What the updater of each system looks for: the end of the name of each file it can install. */
const KINDS = new Map([
  ['latest-mac.yml', ['-arm64.zip', '-x64.zip']],
  ['latest.yml', ['-x64.exe', '-arm64.exe']],
  ['latest-linux.yml', ['.AppImage', '.deb', '.pacman']],
]);

/** @param {string} dir @returns {string[]} */
const feedsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => /^latest.*\.yml$/.test(name)) : []);

/** @param {string} file */
async function sha512(file) {
  const hash = createHash('sha512');
  await pipeline(createReadStream(file), hash);
  return hash.digest('base64');
}

/**
 * What is wrong with one feed.
 * @param {string} dir
 * @param {string} feed
 * @param {string} version
 * @returns {Promise<string[]>}
 */
async function problemsOf(dir, feed, version) {
  const kinds = KINDS.get(feed);
  if (!kinds) return [`${feed} is the feed of no system the app is built for`];
  const info = /** @type {{ version: string, files: { url: string, sha512: string }[] }} */ (load(readFileSync(join(dir, feed), 'utf8')));
  const problems = info.version === version ? [] : [`${feed} is of version ${info.version}, not ${version}`];
  for (const file of info.files) {
    if (!existsSync(join(dir, file.url))) problems.push(`${feed} names ${file.url}, which is not there`);
    else if (await sha512(join(dir, file.url)) !== file.sha512) problems.push(`${file.url} is not the file ${feed} describes (its SHA-512 differs)`);
  }
  for (const kind of kinds) if (!info.files.some(({ url }) => url.endsWith(kind))) problems.push(`${feed} has no ${kind}`);
  return problems;
}

/**
 * @param {string} dir
 * @param {string} version
 * @returns {Promise<string[]>}
 */
export async function feedProblems(dir, version) {
  const feeds = feedsIn(dir);
  if (feeds.length === 0) return [`no latest*.yml in ${dir}: installed apps would not find this version`];
  return (await Promise.all(feeds.map((feed) => problemsOf(dir, feed, version)))).flat();
}

/**
 * @param {string[]} argv
 * @param {{ write?: (line: string) => unknown, version?: string, cwd?: string }} [given]
 * @returns {Promise<number>}
 */
export async function main(argv, { write = (line) => process.stdout.write(line), version = pkg.version, cwd = process.cwd() } = {}) {
  const dir = argv[0] ?? join(cwd, 'dist');
  const problems = await feedProblems(dir, version);
  for (const problem of problems) write(`::error::${problem}\n`);
  if (problems.length > 0) return 1;
  for (const feed of feedsIn(dir)) write(`${feed}: the files are those it describes\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
