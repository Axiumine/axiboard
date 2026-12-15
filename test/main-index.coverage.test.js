// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's entry (src/main/index.ts): a test package gets its own data folder before main starts.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

const entry = srcPaths.file('index');
const mainFile = srcPaths.file('main');
const realExecPath = process.execPath;
const realDataDir = process.env.AXIBOARD_DATA_DIR;

afterEach(() => {
  process.execPath = realExecPath;
  if (realDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR;
  else process.env.AXIBOARD_DATA_DIR = realDataDir;
  delete require.cache[entry];
  delete require.cache[mainFile];
  mock.restoreAll();
});

/**
 * Loads the entry with `main` replaced by a stand-in: reading its exports is what `require('./main')` does, so the
 * getter notes the data folder the entry has set by then.
 */
function loadEntry(execPath) {
  process.execPath = execPath;
  const seen = [];
  const stand = { id: mainFile, filename: mainFile, loaded: true, children: [], paths: [] };
  Object.defineProperty(stand, 'exports', { get() { seen.push(process.env.AXIBOARD_DATA_DIR); return {}; } });
  require.cache[mainFile] = stand;
  require(entry);
  return seen;
}

test('a test package starts main with the data folder of its own', () => {
  delete process.env.AXIBOARD_DATA_DIR;
  mock.method(os, 'homedir', () => '/home/someone');
  const seen = loadEntry(path.join('/opt', 'Axiboard-Test', 'axiboard-test'));
  assert.deepEqual(seen, [path.join('/home/someone', '.axiboard-test')]);
});

test('the production app starts main without touching the data folder', () => {
  delete process.env.AXIBOARD_DATA_DIR;
  const seen = loadEntry(path.join('/opt', 'Axiboard', 'axiboard'));
  assert.deepEqual(seen, [undefined]);
});
