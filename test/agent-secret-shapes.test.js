// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The secrets known by their shape alone, and the code around them that stays (src/main/agents/secret-shapes.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { maskShapes } = require(paths.file('src/main/agents/secret-shapes.ts'));

const MADE_UP = 'a1B2'.repeat(9);
const key = (body) => `-----BEGIN RSA PRIVATE KEY-----\n${body}\n-----END RSA PRIVATE KEY-----`;

test('tokens of known services and private keys are replaced, and counted', () => {
  for (const token of [`ghp_${MADE_UP}`, `sk-proj-${MADE_UP}`, `glpat-${MADE_UP}`, `AKIA${'A1B2'.repeat(4)}`, `axb_${MADE_UP}`, `eyJ${MADE_UP}.${MADE_UP}`]) {
    assert.deepEqual(maskShapes(`run --with ${token} "${token}"`), { text: 'run --with *** "***"', masked: 2 }, token.slice(0, 6));
  }
  assert.deepEqual(maskShapes(`a\n${key('x'.repeat(80))}\nb`), { text: 'a\n*** private key ***\nb', masked: 1 });
});

test('code that names a secret, or only starts as one, is left to the letter', () => {
  for (const text of ['const token = process.env.API_TOKEN;\r\n', 'password = os.environ["DB_PASSWORD"]', 'type Key = { apiKey: string }', 'from huggingface_hub import hf_hub_download_file_now', 'npm_package_version_of_app', "grep -r '-----BEGIN RSA PRIVATE KEY-----' .", key('short'), 'form\ffeed\u001b[0m']) {
    assert.deepEqual(maskShapes(text), { text, masked: 0 });
  }
});
