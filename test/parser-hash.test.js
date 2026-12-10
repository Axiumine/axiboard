// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// harnesses/commands/parser-hash.generated.json holds the hash of each CLI's
// parser (markdown + its module); the command snapshot records it. Both must
// follow the sources.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const srcPaths = require('../testing/paths');

const ROOT = path.resolve(__dirname, '..');
const HASH_FILE = path.join(path.dirname(srcPaths.file('harnesses/commands')), 'commands', 'parser-hash.generated.json');

test('parser-hash.generated.json matches the parser sources', async () => {
  const { computeParserHashes, serialize } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'gen-parser-hash.mjs')).href);
  const expected = computeParserHashes();
  const stale = 'the parser changed: run `node scripts/gen-parser-hash.mjs`, then `node --import tsx scripts/build-command-catalog.mjs --rehash`';
  assert.equal(fs.readFileSync(HASH_FILE, 'utf8'), serialize(expected), stale);
  assert.deepEqual(Object.keys(expected).sort(), ['claude', 'codex', 'opencode']);
});

test('parserHash reads the generated file, and the snapshot carries the same hashes', () => {
  const catalog = require(srcPaths.file('harnesses/commands'));
  const hashes = JSON.parse(fs.readFileSync(HASH_FILE, 'utf8'));
  const snapshot = JSON.parse(fs.readFileSync(srcPaths.file('public/command-catalog.generated.json'), 'utf8'));
  for (const cli of catalog.catalogClis()) {
    assert.match(hashes[cli], /^[0-9a-f]{64}$/, cli);
    assert.equal(catalog.parserHash(cli), hashes[cli], cli);
    assert.equal(snapshot.clis[cli].parser, hashes[cli],
      `${cli}: the snapshot's parser hash is stale: run \`node --import tsx scripts/build-command-catalog.mjs --rehash\``);
  }
});
