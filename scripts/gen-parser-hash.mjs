#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Write src/main/harnesses/commands/parser-hash.generated.json: for each CLI
// module of that folder (not index, markdown, types), the sha256 of
// markdown.<ext> + <cli>.<ext> (.ts or .js, whichever exists), line endings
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

const source = (stem) => ['.ts', '.js'].map((ext) => join(dir, stem + ext)).find((f) => existsSync(f));
const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** { <cli>: sha256(markdown + <cli>) } for every CLI module of the folder. */
export function computeParserHashes() {
  const markdown = read(source('markdown'));
  const clis = [...new Set(readdirSync(dir).filter((f) => /\.(ts|js)$/.test(f)).map((f) => f.replace(/\.(ts|js)$/, '')))]
    .filter((cli) => !['index', 'markdown', 'types'].includes(cli))
    .sort();
  const hashes = {};
  for (const cli of clis) hashes[cli] = createHash('sha256').update(String(markdown + read(source(cli)))).digest('hex');
  return hashes;
}

export const serialize = (hashes) => `${JSON.stringify(hashes, null, 2)}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = serialize(computeParserHashes());
  if (process.argv.includes('--check')) {
    const now = existsSync(HASH_FILE) ? readFileSync(HASH_FILE, 'utf8') : '';
    if (now !== text) {
      console.error('parser-hash.generated.json is stale: run node scripts/gen-parser-hash.mjs');
      process.exit(1);
    }
  } else {
    writeFileSync(HASH_FILE, text);
    console.log(`Wrote ${HASH_FILE}`);
  }
}
