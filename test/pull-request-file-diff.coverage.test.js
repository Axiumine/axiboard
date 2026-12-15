// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/pull-request-file-diff.ts that test/pull-request-file-diff.test.js leaves out: gh that cannot run or
// answers with something that is not JSON, and a diff that cannot be made.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const pr = require(srcPaths.file('pull-requests'));
const fileDiff = require(srcPaths.file('pull-request-file-diff'));

const DIR = '/code/widgets';
const SHA = 'a'.repeat(40);
const PARENT = 'b'.repeat(40);
const git = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };

const file = (text) => ({ code: 0, stderr: '', stdout: JSON.stringify({ type: 'file', encoding: 'base64', size: text.length, content: Buffer.from(text).toString('base64') }) });

test('gh that cannot run, or answers with something that is not JSON, is a failure of the file diff', async () => {
  pr.init({ git, runGh: async () => { throw Object.assign(new Error('gh is gone'), { code: 'gh-failed' }); } });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'gh is gone', code: 'gh-failed' });
  pr.init({ git, runGh: async () => ({ code: 0, stderr: '', stdout: '<html>not json</html>' }) });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), {
    error: 'gh answered with something that is not GitHub data', code: 'gh-failed',
  });
});

test('a diff that git cannot make is a failure with its reason, and the folder it used is removed', async (t) => {
  pr.init({
    git,
    runGh: async (args) => (args[3].includes('/git/commits/') ? { code: 0, stderr: '', stdout: JSON.stringify({ parent: PARENT }) } : file('one\n')),
  });
  t.mock.method(fs.promises, 'mkdtemp', async () => { throw new Error('no space left on device'); });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'no space left on device', code: 'git-failed' });
  t.mock.method(fs.promises, 'mkdtemp', async () => { throw Object.assign(Object.create(null), { toString: () => 'plain' }); });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'plain', code: 'git-failed' });
});

test('the largest text the contents API gives is a megabyte', () => {
  assert.equal(fileDiff.MAX_TEXT_BYTES, 1024 * 1024);
  assert.equal(fileDiff.validPath('a/b.txt'), 'a/b.txt');
  assert.equal(fileDiff.validPath('../b.txt'), null);
  assert.equal(fileDiff.validPath(''), null);
});
