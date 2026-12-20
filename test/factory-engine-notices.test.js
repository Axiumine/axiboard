// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory engine tells the user (src/main/factory/engine-notices.ts): the merge it made by itself, the merge it held
// back or could not make, a merge a person made, and the paths that count as tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');
const { testsAmong, mergedAloneText } = require('../src/main/factory/engine-notices');

const PR = { number: 7, url: 'https://example.test/pull/7' };
const MERGING = { stage: 'merging', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR };
const COMMIT = 'abcdef0123456789abcdef0123456789abcdef01';
const view = (state, over = {}) => ({ number: 7, url: PR.url, state, isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', ...over });

function rigWithMerge(answers) {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  const queue = [...answers];
  h.deps.github.prView = async () => (queue.length > 1 ? queue.shift() : queue[0]);
  return h;
}

/** The notice of a merge the engine makes, when git says `changes` and GitHub gives `mergeCommit`. */
async function mergedWith(changes, mergeCommit) {
  const h = rigWithMerge([view('OPEN'), view('OPEN'), view('OPEN'), view('MERGED', { mergeCommit })]);
  h.deps.gitOps.changes = typeof changes === 'function' ? changes : async () => changes;
  h.job({ ...MERGING, item: h.item('todo:t1') });
  await h.settle();
  const notices = h.notices();
  const job = h.get('001-job');
  h.cleanup();
  return { notices, job };
}

test('the merge the engine makes alone is told once, with the pull request, the tests and the revert by its short hash', async () => {
  const { notices, job } = await mergedWith([{ status: 'M', path: 'src/a.ts' }], COMMIT);
  assert.equal(job.stage, 'merged');
  assert.deepEqual(notices, [
    'merged-alone|Merged by itself into main: Item t1. Pull request #7. Nobody read it before it was merged. No test changed with it. To undo it, run git revert -m 1 abcdef0.',
  ]);
});

test('the notice counts the files of tests the change touched, and says when git could not tell', async () => {
  const one = await mergedWith([{ status: 'M', path: 'src/a.ts' }, { status: 'M', path: 'test/a.test.js' }], COMMIT);
  assert.match(one.notices[0], /Nobody read it before it was merged\. One test file changed with it\. To undo/);
  const two = await mergedWith([{ status: 'A', path: 'test/a.test.js' }, { status: 'D', path: 'src/b.spec.ts' }], COMMIT);
  assert.match(two.notices[0], /2 test files changed with it\./);
  const unknown = await mergedWith(async () => { throw new Error('git broke at /Users/me/repo'); }, COMMIT);
  assert.match(unknown.notices[0], /Whether a test changed with it could not be read\./);
  assert.doesNotMatch(unknown.notices[0], /Users/);
});

test('the words of the notice when the merge commit or the tests are not known: it says so instead of guessing, and leaves out a pull request it does not have', () => {
  const job = { baseBranch: 'main', item: { title: 'T' }, pr: PR };
  assert.equal(
    mergedAloneText(job, { commit: null, tests: null }),
    'Merged by itself into main: T. Pull request #7. Nobody read it before it was merged. Whether a test changed with it could not be read. To undo it, run git revert -m 1 on the merge commit of the pull request.',
  );
  assert.match(mergedAloneText({ ...job, pr: undefined }, { commit: COMMIT, tests: 0 }), /^Merged by itself into main: T\. Nobody read it/);
});

test('a pull request a person merged keeps the plain notice, and the one already merged when the step looks is not told as a merge made alone', async () => {
  const h = rigWithMerge([view('OPEN'), view('MERGED')]);
  h.job({ ...MERGING, item: h.item('todo:t1') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.deepEqual(h.notices(), ['merged|Merged: Item t1']);
  h.cleanup();
});

test('a merge that is held back says what to do: the notice carries the sentence the job carries', async () => {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
  h.state.preflight = () => ({ ok: true, local: false, maxLevel: 'pr', repo: h.state.repo, items: [] });
  h.deps.github.prView = async () => view('OPEN');
  h.job({ ...MERGING, item: h.item('todo:t1') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'pr-ready');
  assert.deepEqual(h.notices(), [
    'pr-ready|Pull request ready: Item t1. main does not require pull requests, so the engine leaves the merge to you. Turn on its protection on GitHub to let the factory merge alone.',
  ]);
  h.cleanup();
});

test('a merge that fails says what happened and what to do, and a plain pull request ready says nothing more', async () => {
  const h = rigWithMerge([view('OPEN')]);
  h.deps.gitOps.merge = async () => ({ ok: false, conflict: 'CONFLICT in a.ts' });
  h.job({ ...MERGING, item: h.item('todo:t1') });
  await h.settle();
  assert.deepEqual(h.notices(), [
    'needs-human|The merge needs you: Item t1. Merging main into the branch has conflicts. The details are in merge-conflict.log. Merge it yourself, or open the job and send it back.',
  ]);
  h.cleanup();
  const plain = createRig();
  plain.enable();
  plain.deps.github.prView = async () => view('OPEN');
  plain.job({ stage: 'approve', level: 'pr', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: PR, item: plain.item('todo:t2') });
  await plain.settle();
  assert.deepEqual(plain.notices(), ['pr-ready|Pull request ready: Item t2']);
  plain.cleanup();
});

test('paths of tests: folders and file names of the usual languages, and nothing that only looks like one', () => {
  const tests = [
    'test/a.js', 'tests/a.py', 'src/__tests__/a.ts', 'spec/a_spec.rb', 'e2e/login.ts', 'a/b/c.test.ts', 'a/b/c.spec.tsx', 'pkg/a_test.go',
    'pkg/test_a.py', 'Sources/Tests/AppTests.swift', 'app/src/test/java/FooTest.java', 'lib/a_spec.rb',
    'src/foo.tests.js', 'Foo.Tests/Bar.cs', 'pkg/a_tests.go', 'tests-e2e/a.ts', 'src/Foo.Spec.ts',
  ];
  assert.equal(testsAmong(tests), tests.length);
  const others = ['src/latest/a.ts', 'src/contest.ts', 'src/testing.ts', 'src/attest.js', 'README.md', 'src/protest/a.ts'];
  assert.equal(testsAmong(others), 0);
  assert.equal(testsAmong(['test/a.js', 'test/a.js']), 1, 'a path counts once');
});

test('documents and data under a folder of tests are not test files', () => {
  const docs = ['specs/auth-design.md', 'docs/ApiSpec.md', 'e2e/readme.md', 'test/fixtures/data.json', 'tests/notes.txt', 'spec/plan.png'];
  assert.equal(testsAmong(docs), 0);
});
