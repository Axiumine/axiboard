// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// new-project-model.js: the folders the New project dialog creates a project with.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const model = require(srcPaths.file('public/new-project-model'));

/** A row of the dialog, with every repository found inside it ticked. */
function row(folderPath, extra = {}) {
  const found = extra.found || [];
  return {
    path: folderPath,
    mode: 'in-place',
    branch: '',
    envFiles: [],
    copyEnv: new Set(),
    found,
    foundSelected: new Set(found.map((r) => r.path)),
    ...extra,
  };
}

const lib = { path: '/code/app/libs/core', rel: 'libs/core', kind: 'submodule' };
const tool = { path: '/code/app/tool', rel: 'tool', kind: 'clone' };

test('the ticked repositories follow their folder and are set up as it is', () => {
  const first = row('/code/app', { mode: 'worktree', branch: 'topic', found: [lib, tool] });
  first.foundSelected.delete(tool.path);
  const folders = model.projectFolders([first, row('/code/docs')]);
  assert.deepEqual(
    folders.map((f) => [f.path, f.mode, f.branch, f.nested]),
    [
      ['/code/app', 'worktree', 'topic', false],
      ['/code/app/libs/core', 'worktree', 'topic', true],
      ['/code/docs', 'in-place', '', false],
    ],
  );
});

test('a repository also added as a folder of its own is taken once, as that folder', () => {
  const folders = [row('/code/app', { found: [lib, tool] }), row(lib.path, { mode: 'worktree' })];
  assert.deepEqual(model.foundRepos(folders[0], folders), [tool]);
  assert.deepEqual(
    model.projectFolders(folders).map((f) => [f.path, f.mode]),
    [
      ['/code/app', 'in-place'],
      [tool.path, 'in-place'],
      [lib.path, 'worktree'],
    ],
  );
});

test('a repository inside gets the environment files ticked for it, relative to it', () => {
  const first = row('/code/app', {
    mode: 'worktree',
    found: [lib],
    envFiles: ['.env', 'libs/core/.env', 'libs/core/.env.local', 'libs/core-two/.env'],
    copyEnv: new Set(['.env', 'libs/core/.env', 'libs/core-two/.env']),
  });
  const [app, core] = model.projectFolders([first]);
  assert.deepEqual(app.copyEnv, ['.env', 'libs/core/.env', 'libs/core-two/.env']);
  assert.deepEqual(core.copyEnv, ['.env']);
  assert.deepEqual(model.envFilesInside(['libs\\core\\sub\\.env'], 'libs/core'), ['sub\\.env']);
});

test('folder names are made distinct, whatever the case', () => {
  assert.deepEqual(model.uniqueNames(['core', 'Core', 'core', 'core-2', 'web']), ['core', 'Core-2', 'core-3', 'core-2-2', 'web']);
});

test('the window loads the model before the dialog', () => {
  // R23a took the helper scripts' tags off the page (its islands bundle publishes their globals, in their tags' order):
  // the page's scripts as the test harnesses still run them (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withRemovedTags(fs.readFileSync(srcPaths.file('public/index.html'), 'utf8'), 'index');
  const at = html.indexOf('new-project-model.js');
  // The project page is TypeScript now (R20b, installed by the islands bundle): while projects-view.js is a tag, the
  // model comes before it; without it, the model has to be there before the app shell boots the page
  // (R22a: the shell boots at DOMContentLoaded, after every classic script, so the model only has to be a tag of the body).
  assert.ok(at >= 0 && at < html.indexOf(html.includes('"projects-view.js"') ? '"projects-view.js"' : '</body>'));
});
