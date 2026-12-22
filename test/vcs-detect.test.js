// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { detectVcs } = require(srcPaths.file('src/main/vcs-detect'));
const { splitVcsId, hgProjectId } = require('../shared/src/vcs-id');

function folder(base, ...entries) {
  for (const entry of entries) fs.mkdirSync(path.join(base, entry), { recursive: true });
  return base;
}

function temp(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-vcs-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  return base;
}

test('the project folder counts only with a repository of its own', (t) => {
  const base = temp(t);
  folder(base, '.hg', 'project');
  assert.deepEqual(detectVcs(path.join(base, 'project'), []), { git: false, hg: false });
  assert.deepEqual(detectVcs(base, []), { git: false, hg: true });
  folder(base, '.git');
  assert.deepEqual(detectVcs(base, []), { git: true, hg: true });
});

test('an attached folder counts inside a repository or with one in it', (t) => {
  const base = temp(t);
  folder(base, 'mono/.git', 'mono/sub', 'many/one/.hg', 'deep/.hg', 'deep/sub', 'none');
  const at = (name) => ({ path: path.join(base, name) });
  assert.deepEqual(detectVcs(null, [at('mono/sub')]), { git: true, hg: false });
  assert.deepEqual(detectVcs('relative', [at('many')]), { git: false, hg: true });
  assert.deepEqual(detectVcs(undefined, [at('deep/sub')]), { git: false, hg: true });
  assert.deepEqual(detectVcs(undefined, [at('none'), at('missing')]), { git: false, hg: false });
});

test('a project id scoped to Mercurial reads back', () => {
  assert.equal(hgProjectId('p1'), 'hg:p1');
  assert.equal(hgProjectId('hg:p1'), 'hg:p1');
  assert.deepEqual(splitVcsId('hg:p1'), { vcs: 'hg', projectId: 'p1' });
  assert.deepEqual(splitVcsId('p1'), { vcs: 'git', projectId: 'p1' });
  assert.deepEqual(splitVcsId(undefined), { vcs: 'git', projectId: '' });
});
