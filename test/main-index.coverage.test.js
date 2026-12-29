// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's entry (src/main/index.ts): a test package gets its own data folder before main starts, and what
// the entry module (app/entry.ts, tested on its own) is given is the real app, dialog, log and process.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const entry = srcPaths.file('index');
const mainFile = srcPaths.file('main');
const entryModule = srcPaths.file('src/main/app/entry.ts');
const electronFile = require.resolve('electron');
const realExecPath = process.execPath;
const realDataDir = process.env.AXIBOARD_DATA_DIR;

afterEach(() => {
  process.execPath = realExecPath;
  if (realDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR;
  else process.env.AXIBOARD_DATA_DIR = realDataDir;
  delete require.cache[entry];
  delete require.cache[mainFile];
  delete require.cache[entryModule];
  delete require.cache[electronFile];
  mock.restoreAll();
});

const standIn = (file, exports) => ({ id: file, filename: file, loaded: true, children: [], paths: [], exports });

/**
 * Loads the entry with `electron` and the entry module replaced by stand-ins, and `main` too: reading its exports is
 * what `require('./main')` does, so the getter notes the data folder the entry has set by then. Gives back what the
 * entry module was handed, and the data folders seen.
 */
function loadEntry(execPath) {
  process.execPath = execPath;
  const seen = [];
  const handed = [];
  const stand = { id: mainFile, filename: mainFile, loaded: true, children: [], paths: [] };
  Object.defineProperty(stand, 'exports', {
    get() {
      seen.push(process.env.AXIBOARD_DATA_DIR);
      return {};
    },
  });
  require.cache[mainFile] = stand;
  require.cache[electronFile] = standIn(electronFile, { app: { name: 'the app' }, dialog: { name: 'the dialog' } });
  require.cache[entryModule] = standIn(entryModule, {
    runEntry: (deps) => {
      handed.push(deps);
      deps.loadMain();
    },
  });
  require(entry);
  return { seen, handed };
}

test('a test package starts main with the data folder of its own', () => {
  delete process.env.AXIBOARD_DATA_DIR;
  mock.method(os, 'homedir', () => '/home/someone');
  const { seen } = loadEntry(path.join('/opt', 'Axiboard-Test', 'axiboard-test'));
  assert.deepEqual(seen, [path.join('/home/someone', '.axiboard-test')]);
});

test('the production app starts main without touching the data folder', () => {
  delete process.env.AXIBOARD_DATA_DIR;
  const { seen } = loadEntry(path.join('/opt', 'Axiboard', 'axiboard'));
  assert.deepEqual(seen, [undefined]);
});

test('the entry module gets the app, the dialog, the log and the process, and loads main', () => {
  delete process.env.AXIBOARD_DATA_DIR;
  const { handed, seen } = loadEntry(path.join('/opt', 'Axiboard', 'axiboard'));
  assert.equal(handed.length, 1);
  assert.deepEqual([handed[0].app, handed[0].dialog], [{ name: 'the app' }, { name: 'the dialog' }]);
  assert.equal(handed[0].process, process);
  assert.equal(handed[0].log, require('electron-log'));
  assert.equal(seen.length, 1, 'main was loaded');
});

test('the entry module takes the data folder as the desktop app', (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-index-'));
  process.env.AXIBOARD_DATA_DIR = data;
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const before = process.listeners('exit');
  const { handed } = loadEntry(path.join('/opt', 'Axiboard', 'axiboard'));
  assert.equal(handed[0].holdData(), null);
  const [file] = fs.readdirSync(path.join(data, 'running'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'running', file), 'utf8')).app, 'desktop');
  const [release] = process.listeners('exit').filter((listener) => !before.includes(listener));
  process.removeListener('exit', release);
  release();
});
