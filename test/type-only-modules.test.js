// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A module of types alone is code that does nothing: the phone, the main
// process and the renderer import its types and nothing of it reaches them at
// run time. Node's own type stripping loads it here, as it is on disk, with no
// transpiler in between, and finds nothing to export.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

// What Node adds to the namespace of a module it reads as CommonJS: the module itself, not a name the file exports.
const NODE_OWN = ['default', 'module.exports'];

/** The names a module of `file` exports, as Node loads it alone, without what the test run loads into every process. */
function exportsOf(file) {
  const url = pathToFileURL(path.join(ROOT, file)).href;
  const script = `import(${JSON.stringify(url)}).then(ns => console.log(JSON.stringify(Object.keys(ns).filter(name => !${JSON.stringify(NODE_OWN)}.includes(name)))))`;
  const run = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, env: { ...process.env, NODE_OPTIONS: '' }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test('the plan\'s row types, which only db.ts and plan-store.ts read, export no value', () => {
  assert.deepEqual(exportsOf('src/main/plan-types.ts'), []);
});

test('the phone\'s data types, which the remote API and the phone share, export no value', () => {
  assert.deepEqual(exportsOf('shared/src/remote/dto.ts'), []);
});
