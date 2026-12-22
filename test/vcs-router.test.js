// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { routeByVcs, PROJECT_CALLS } = require(srcPaths.file('src/main/vcs-router'));

/** A side that answers with its name and what it was given. */
function side(name, over = {}) {
  const calls = [...PROJECT_CALLS, 'folderGitStatus', 'folderGitInfo'];
  return { ...Object.fromEntries(calls.map((call) => [call, (...args) => ({ name, call, args })])), ...over };
}

test('a plain project id is Git\'s, a scoped one Mercurial\'s with its own id', () => {
  const routed = routeByVcs(side('git'), side('hg'));
  for (const call of PROJECT_CALLS) {
    assert.deepEqual(routed[call]('p1', '/r'), { name: 'git', call, args: ['p1', '/r'] });
    assert.deepEqual(routed[call]('hg:p1', '/r'), { name: 'hg', call, args: ['p1', '/r'] });
  }
});

test('a folder that is no Git repository is asked of Mercurial', async () => {
  const git = side('git', { folderGitInfo: async (folder) => (folder === '/g' ? { git: true } : { git: false }) });
  const hg = side('hg', { folderGitInfo: async () => ({ git: true, branch: 'default' }) });
  const routed = routeByVcs(git, hg);
  assert.deepEqual(await routed.folderGitInfo('/g'), { git: true });
  assert.deepEqual(await routed.folderGitInfo('/h'), { git: true, branch: 'default' });
});

test('the folders of a project answer together, and a Mercurial tab asks only Mercurial', async () => {
  const git = side('git', { folderGitStatus: async () => ({ ok: true, byPath: { '/g': { git: true }, '/h': { git: false } } }) });
  const hg = side('hg', { folderGitInfo: async () => ({ git: true, branch: 'default' }) });
  const routed = routeByVcs(git, hg);
  assert.deepEqual(await routed.folderGitStatus('p1'), { ok: true, byPath: { '/g': { git: true }, '/h': { git: true, branch: 'default' } } });
  assert.deepEqual(routed.folderGitStatus('hg:p1', {}), { name: 'hg', call: 'folderGitStatus', args: ['p1', {}] });
});
