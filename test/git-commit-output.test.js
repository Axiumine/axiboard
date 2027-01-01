// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a commit's hooks print while they run, as the commit dialog of Axiboard Server shows it.
const srcPaths = require('../testing/paths');
const { haveGit, run, makeRepo, rmrf } = require('./helpers/git-actions-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const git = require(srcPaths.file('git'));
const { heardLines } = require(srcPaths.file('heard-lines'));

test('the lines of a piece are told one at a time, the last one without its new line too', () => {
  const told = [];
  const heard = heardLines((line) => told.push(line));
  heard('one\r\ntwo  \rthree\n\n   \n');
  heard(Buffer.from('Password: '));
  assert.deepEqual(told, ['one', 'two', 'three', 'Password:']);
  assert.doesNotThrow(() => heardLines(undefined)('nobody hears this'));
});

test('of a long piece only the last lines are told', () => {
  const told = [];
  heardLines((line) => told.push(line))(Array.from({ length: 500 }, (_, at) => `line ${at}`).join('\n'));
  assert.deepEqual([told.length, told[0], told.at(-1)], [20, 'line 480', 'line 499']);
});

test('a commit tells what its hooks print, on both outputs', { skip: (!haveGit && 'git is not installed') || (process.platform === 'win32' && 'the hook is a shell script') }, async () => {
  const repo = await makeRepo();
  try {
    const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
    fs.writeFileSync(hook, '#!/bin/sh\necho "checking the files"\necho "one warning" >&2\n', { mode: 0o755 });
    // A hooks folder set for the whole computer would take this one's place.
    await git.run(['config', 'core.hooksPath', path.join(repo, '.git', 'hooks')], repo);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    await git.run(['add', 'a.txt'], repo);
    const told = [];
    await run('commitStaged', repo, { message: 'add a' }, { onProgress: (line) => told.push(line) });
    assert.ok(told.includes('checking the files'), told.join('|'));
    assert.ok(told.includes('one warning'), told.join('|'));
  } finally {
    rmrf(repo);
  }
});
