#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Write src/main/harnesses/commands/parser-hash.generated.json: for each CLI
// module of that folder (not index, markdown, types), the sha256 of
// markdown.<ext> + <cli>.<ext> + its parts, the <cli>-<part>.<ext> modules in
// the order of their names (.ts or .js, whichever exists), line endings
// aside. harnesses/commands/index.js reads it
// (parserHash), the command snapshot records it in each CLI's `parser` field.
//
//   node scripts/gen-parser-hash.mjs            write the file
//   node scripts/gen-parser-hash.mjs --check    only compare; exit 1 when stale
//
// After a change to markdown.ts or a CLI module: run this, then
//   node --import tsx scripts/build-command-catalog.mjs --rehash
// to carry the new hashes into the snapshot. No dependencies.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'main', 'harnesses', 'commands');
export const HASH_FILE = join(dir, 'parser-hash.generated.json');

const source = (/** @type {string} */ stem) => ['.ts', '.js'].map((ext) => join(dir, stem + ext)).find((f) => existsSync(f));
/** @type {(file: string | undefined) => string} */
const read = (file) => readFileSync(String(file), 'utf8').replace(/\r\n/g, '\n');

/** { <cli>: sha256(markdown + <cli> + its parts) } for every CLI module of the folder. */
export function computeParserHashes() {
  const markdown = read(source('markdown'));
  const stems = [
    ...new Set(
      readdirSync(dir)
        .filter((f) => /\.(ts|js)$/.test(f))
        .map((f) => f.replace(/\.(ts|js)$/, '')),
    ),
  ]
    .filter((cli) => !['index', 'markdown', 'types'].includes(cli))
    .sort();
  /** @type {Record<string, string>} */
  const hashes = {};
  for (const cli of stems.filter((stem) => !stem.includes('-'))) {
    const own = [cli, ...stems.filter((stem) => stem.startsWith(`${cli}-`))];
    hashes[cli] = createHash('sha256')
      .update(markdown + own.map((stem) => read(source(stem))).join(''))
      .digest('hex');
  }
  return hashes;
}

export const serialize = (/** @type {Record<string, string>} */ hashes) => `${JSON.stringify(hashes, null, 2)}\n`;

/**
 * The command line: write the file, or with --check only compare. Returns the exit code.
 * @param {string[]} args
 * @param {object} [options] Where the hashes are written and what is compared with them; the defaults are the real file and the real hashes.
 * @param {string} [options.hashFile] The file the hashes are in.
 * @param {string} [options.text] The hashes as the file should hold them.
 * @param {(line: string) => void} [options.log] Where the "Wrote" line goes.
 * @param {(line: string) => void} [options.error] Where the "stale" line goes.
 */
export function main(args, { hashFile = HASH_FILE, text = serialize(computeParserHashes()), log = console.log, error = console.error } = {}) {
  if (args.includes('--check')) {
    const now = existsSync(hashFile) ? readFileSync(hashFile, 'utf8') : '';
    if (now !== text) {
      error('parser-hash.generated.json is stale: run node scripts/gen-parser-hash.mjs');
      return 1;
    }
    return 0;
  }
  writeFileSync(hashFile, text);
  log(`Wrote ${hashFile}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
