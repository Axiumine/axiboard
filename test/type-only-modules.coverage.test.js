// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone's other data-type modules, which hold types alone: like remote/dto.ts, each is loaded
// as it is on disk with Node's own type stripping and exports nothing.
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

for (const [what, file] of [
  ['the Actions, Task Manager and tasks answers', 'shared/src/remote/dto-actions.ts'],
  ['the file and folder answers', 'shared/src/remote/dto-files.ts'],
  ['the Git answers', 'shared/src/remote/dto-git.ts'],
  ['the review answers', 'shared/src/remote/dto-review.ts'],
]) {
  test(`${what} (${path.basename(file)}) export no value`, () => {
    assert.deepEqual(exportsOf(file), []);
  });
}
