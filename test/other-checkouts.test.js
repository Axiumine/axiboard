// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session in a linked worktree is not handed the other checkouts of its repository.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { withoutOtherCheckouts } = require(srcPaths.file('other-checkouts'));

/** A repository, two linked worktrees, another repository, a submodule and plain folders, as git lays them out. */
function layout(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'checkouts-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = (...parts) => {
    const d = path.join(base, ...parts);
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  const file = (at, text) => fs.writeFileSync(at, text);
  const app = dir('app');
  dir('app', '.git');
  const linked = (name) => {
    const admin = dir('app', '.git', 'worktrees', name);
    file(path.join(admin, 'commondir'), '../..\n');
    const top = dir('app.worktrees', name);
    file(path.join(top, '.git'), `gitdir: ${admin}\n`);
    return top;
  };
  const lib = dir('lib');
  dir('lib', '.git');
  const sub = dir('sub');
  dir('modules', 'sub');
  file(path.join(sub, '.git'), 'gitdir: ../modules/sub\n');
  const odd = dir('odd');
  file(path.join(odd, '.git'), 'not a pointer\n');
  return { app, one: linked('one'), two: linked('two'), lib, sub, odd, workspace: base, inner: dir('app.worktrees', 'one', 'src') };
}

test('from a linked worktree, or a folder inside it, the other checkouts of its repository are left out', (t) => {
  const at = layout(t);
  const folders = [at.app, at.one, at.two, at.lib, at.sub, at.odd, at.workspace, path.join(at.workspace, 'gone')];
  const kept = [at.one, at.lib, at.sub, at.odd, at.workspace, path.join(at.workspace, 'gone')];
  assert.deepEqual(withoutOtherCheckouts(at.one, folders), kept);
  assert.deepEqual(withoutOtherCheckouts(at.inner, folders), kept);
});

test('from the main checkout, a submodule or a plain folder, nothing is left out', (t) => {
  const at = layout(t);
  const folders = [at.app, at.one, at.two];
  for (const cwd of [at.app, at.sub, at.odd, at.workspace]) assert.deepEqual(withoutOtherCheckouts(cwd, folders), folders);
});
