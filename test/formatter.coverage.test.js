// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// formatter.ts: a Prettier that throws, whatever it throws: the editor gets a short reason and the log the whole one.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createFormatter } = require(srcPaths.file('formatter'));

const FAILING_PRETTIER = `module.exports = {
  getFileInfo: async () => ({ ignored: false, inferredParser: 'babel' }),
  resolveConfig: async () => ({}),
  format: async (text) => {
    if (text === 'error') throw new Error('first line\\nsecond line');
    if (text === 'object') throw { message: 'from a plain object' };
    if (text === 'empty') throw new Error('');
    throw 'just text';
  },
};`;

async function formatWith(text) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-format-cov-')));
  const warned = [];
  try {
    fs.mkdirSync(path.join(dir, 'node_modules', 'prettier'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', 'prettier', 'package.json'), JSON.stringify({ name: 'prettier', main: 'index.js' }));
    fs.writeFileSync(path.join(dir, 'node_modules', 'prettier', 'index.js'), FAILING_PRETTIER);
    fs.writeFileSync(path.join(dir, 'a.js'), '');
    const formatter = createFormatter({ folderOf: (f) => (f.startsWith(dir) ? { projectId: 'p', folder: dir } : null), log: { warn: (message) => warned.push(message.replace(dir, '<dir>')) } });
    const result = await formatter.format({ filePath: path.join(dir, 'a.js'), text });
    return { result, warned };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a Prettier that throws an Error is answered with its first line, and logged', async () => {
  const { result, warned } = await formatWith('error');
  assert.deepEqual(result, { error: 'failed', message: 'first line' });
  assert.deepEqual(warned, ['[format] <dir>/a.js: first line\nsecond line']);
});

test('what is thrown that is not an Error is read for a message, or shown as it is', async () => {
  const object = await formatWith('object');
  assert.deepEqual(object.result, { error: 'failed', message: 'from a plain object' });
  assert.deepEqual(object.warned, ['[format] <dir>/a.js: from a plain object']);
  const text = await formatWith('anything else');
  assert.deepEqual(text.result, { error: 'failed', message: 'just text' });
  assert.deepEqual(text.warned, ['[format] <dir>/a.js: undefined']);
  const empty = await formatWith('empty');
  assert.equal(empty.result.error, 'failed');
  assert.equal(empty.result.message, 'Error');
});
