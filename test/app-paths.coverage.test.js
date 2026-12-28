// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app-paths.ts: the layout of the sources, of the build, and the data folder of a dev or test instance.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const appPaths = require(srcPaths.file('src/main/app-paths.ts'));

const ROOT = path.resolve(__dirname, '..');

test('from the sources, the module exports the layout of src/main', () => {
  assert.equal(appPaths.appRoot, ROOT);
  assert.equal(appPaths.isBuilt, false);
  assert.equal(appPaths.page('index.html'), path.join(ROOT, 'src', 'renderer', 'index.html'), 'a page is a Vite input');
  assert.equal(appPaths.page('palette.css'), path.join(ROOT, 'src', 'renderer', 'legacy', 'palette.css'));
  assert.equal(appPaths.preload(), path.join(ROOT, 'src', 'preload', 'index.ts'));
  assert.equal(appPaths.worker('scan-projects'), path.join(ROOT, 'src', 'workers', 'scan-projects.ts'));
  assert.equal(appPaths.worker('no-such-worker'), path.join(ROOT, 'src', 'workers', 'no-such-worker.js'), 'a worker that is not there: the .js name');
  assert.equal(appPaths.guardScript(), path.join(ROOT, 'agent-guard.js'));
  assert.equal(appPaths.ideBridgeScript(), path.join(ROOT, 'out', 'main', 'ide-bridge.js'));
  assert.equal(appPaths.asset('build', 'icon.png'), path.join(ROOT, 'build', 'icon.png'));
});

test('from the build, pages, preload and workers are in out/', () => {
  const root = path.join(os.tmpdir(), 'axiboard-paths-test');
  const built = appPaths.pathsFor(root, true);
  assert.equal(built.page('index.html'), path.join(root, 'out', 'renderer', 'index.html'));
  assert.equal(built.page('palette.css'), path.join(root, 'out', 'renderer', 'palette.css'));
  assert.equal(built.preload(), path.join(root, 'out', 'preload', 'index.js'));
  assert.equal(built.worker('scan-projects'), path.join(root, 'out', 'workers', 'scan-projects.js'));
  assert.equal(built.guardScript(), path.join(root, 'agent-guard.js'));
});

test('a worker of the sources is the .ts file, else the .js one, whichever is there', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-paths-'));
  try {
    fs.mkdirSync(path.join(root, 'src', 'workers'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'workers', 'old.js'), '');
    const sources = appPaths.pathsFor(root, false);
    assert.equal(sources.worker('old'), path.join(root, 'src', 'workers', 'old.js'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('applyDataDir points userData at AXIBOARD_DATA_DIR, and does nothing without it', () => {
  const calls = [];
  const app = { isPackaged: false, name: 'x', setPath: (name, value) => calls.push([name, value]), getPath: () => '' };
  const saved = process.env.AXIBOARD_DATA_DIR;
  try {
    delete process.env.AXIBOARD_DATA_DIR;
    appPaths.applyDataDir(app);
    assert.deepEqual(calls, []);
    process.env.AXIBOARD_DATA_DIR = path.join(os.tmpdir(), 'axiboard-dev-data');
    appPaths.applyDataDir(app);
    assert.deepEqual(calls, [['userData', path.join(os.tmpdir(), 'axiboard-dev-data', 'electron')]]);
  } finally {
    if (saved === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = saved;
  }
});

test("a window's icon is the app's, and a test package's is the yellow one", () => {
  assert.equal(appPaths.windowIcon('/opt/Axiboard/axiboard'), path.join(ROOT, 'build', 'icon.png'));
  assert.equal(appPaths.windowIcon('/opt/Axiboard-Test/axiboard-test'), path.join(ROOT, 'build', 'icon-test.png'));
  assert.equal(appPaths.windowIcon(), path.join(ROOT, 'build', 'icon.png'), 'this process is no test package');
  for (const file of ['icon.png', 'icon-test.png']) assert.ok(fs.existsSync(path.join(ROOT, 'build', file)), file);
});
