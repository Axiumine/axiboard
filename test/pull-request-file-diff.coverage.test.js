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
  pr.init({
    git,
    runGh: async () => {
      throw Object.assign(new Error('gh is gone'), { code: 'gh-failed' });
    },
  });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'gh is gone', code: 'gh-failed' });
  pr.init({ git, runGh: async () => ({ code: 0, stderr: '', stdout: '<html>not json</html>' }) });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), {
    error: 'gh answered with something that is not GitHub data',
    code: 'gh-failed',
  });
});

test('a diff that git cannot make is a failure with its reason, and the folder it used is removed', async (t) => {
  pr.init({
    git,
    runGh: async (args) => (args[3].includes('/git/commits/') ? { code: 0, stderr: '', stdout: JSON.stringify({ parent: PARENT }) } : file('one\n')),
  });
  const mkdtemp = t.mock.method(fs.promises, 'mkdtemp', async () => {
    throw new Error('no space left on device');
  });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'no space left on device', code: 'git-failed' });
  mkdtemp.mock.mockImplementation(async () => {
    throw Object.assign(Object.create(null), { toString: () => 'plain' });
  });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: SHA, path: 'a.txt' }), { error: 'plain', code: 'git-failed' });
});

test('the largest text the contents API gives is a megabyte', () => {
  assert.equal(fileDiff.MAX_TEXT_BYTES, 1024 * 1024);
  assert.equal(fileDiff.validPath('a/b.txt'), 'a/b.txt');
  assert.equal(fileDiff.validPath('../b.txt'), null);
  assert.equal(fileDiff.validPath(''), null);
});

const BASE = 'c'.repeat(40);
const HEAD = 'd'.repeat(40);
const REPO = 'repos/acme/widgets';
const ok = (value) => ({ code: 0, stderr: '', stdout: JSON.stringify(value) });

/** gh stand-in: an endpoint without an answer is a 404. */
function setup(answers) {
  pr.init({
    git,
    runGh: async (args) => answers[args[3]] || { code: 1, stdout: '', stderr: `gh: Not Found (HTTP 404) ${args[3]}` },
  });
}

test('a pull request whose commits, comparison or merge base GitHub does not give is a failure of the file diff', async () => {
  const unknown = 'GitHub did not say which commits the pull request compares';
  for (const answer of [
    { base: BASE, head: 'main' },
    { base: 'main', head: HEAD },
  ]) {
    setup({ [`${REPO}/pulls/7`]: ok(answer) });
    assert.deepEqual(await fileDiff.textDiff(DIR, { number: 7, path: 'a.txt' }), { error: unknown, code: 'gh-failed' });
  }
  setup({ [`${REPO}/pulls/7`]: ok({ base: BASE, head: HEAD }) });
  assert.equal((await fileDiff.textDiff(DIR, { number: 7, path: 'a.txt' })).code, 'not-found');
  setup({ [`${REPO}/pulls/7`]: ok({ base: BASE, head: HEAD }), [`${REPO}/compare/${BASE}...${HEAD}?per_page=1&page=2`]: ok({ base: null }) });
  assert.deepEqual(await fileDiff.textDiff(DIR, { number: 7, path: 'a.txt' }), { error: "GitHub did not give the pull request's merge base", code: 'gh-failed' });
});

test('a folder with no GitHub remote has no file diff, and a version GitHub does not have is a failure of it', async () => {
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] }, runGh: async () => ok({}) });
  assert.equal((await fileDiff.textDiff(DIR, { sha: HEAD, path: 'a.txt' })).code, 'no-github-remote');
  // A deleted file reads only its old version; a modified one fails when its new version is gone.
  setup({ [`${REPO}/git/commits/${HEAD}`]: ok({ parent: BASE }), [`${REPO}/contents/a.txt?ref=${BASE}`]: file('one\n') });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: HEAD, path: 'a.txt', status: 'deleted' }), { ok: true, patch: '@@ -1 +0,0 @@\n-one' });
  assert.equal((await fileDiff.textDiff(DIR, { sha: HEAD, path: 'a.txt', status: 'modified' })).code, 'not-found');
});

test('an answer of null for a file is not a file, and its diff is shown as binary', async () => {
  setup({ [`${REPO}/git/commits/${HEAD}`]: ok({ parent: BASE }), [`${REPO}/contents/a.txt?ref=${BASE}`]: ok(null), [`${REPO}/contents/a.txt?ref=${HEAD}`]: file('one\n') });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: HEAD, path: 'a.txt' }), { ok: true, binary: true });
});

test('a file whose size GitHub does not say is too large to compare', async () => {
  setup({ [`${REPO}/git/commits/${HEAD}`]: ok({ parent: BASE }), [`${REPO}/contents/a.txt?ref=${BASE}`]: ok({ type: 'file', encoding: 'base64', content: '' }), [`${REPO}/contents/a.txt?ref=${HEAD}`]: file('one\n') });
  assert.deepEqual(await fileDiff.textDiff(DIR, { sha: HEAD, path: 'a.txt' }), { ok: true, tooLarge: true });
});
