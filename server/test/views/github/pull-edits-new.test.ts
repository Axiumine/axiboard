// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Update branch and a new pull request (pull-edits.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newPull, updateBranch } from '../../../src/views/github/pull-edits';
import { harness, type Said } from '../../support/forges';
import { contextOf, editsOf, messageContextOf, HEAD_OID } from './pull-fixtures';

const OK = { 'edit-pull-request': { ok: true } };
const BRANCHES = { ...OK, 'get-pull-request-branches': { ok: true, defaultBranch: 'main', branches: ['main', 'feat'] } };

test('update branch with a merge commit', async () => {
  const h = harness(OK, ['MERGE', true]);
  await updateBranch(messageContextOf(h));
  assert.equal(h.asked[1]?.title, 'Update with merge commit');
  assert.equal(h.asked[1].text, 'The latest changes from main go into feature, on GitHub.');
  assert.deepEqual(editsOf(h), [{ kind: 'update-branch', pullRequestId: 'PR_H', headOid: HEAD_OID, method: 'MERGE' }]);
});

test('update branch with a rebase, not confirmed, and left', async () => {
  const no = harness(OK, ['REBASE', false]);
  await updateBranch(messageContextOf(no));
  assert.equal(no.asked[1]?.title, 'Update with rebase');
  assert.equal(no.link.calls.length, 0);

  const left = harness(OK, [null]);
  await updateBranch(messageContextOf(left));
  assert.equal(left.asked.length, 1);
});

test('a new pull request asks the branches, the title, the words and its kind', async () => {
  const h = harness(BRANCHES, ['', 'feat', ' ma ', 'main', ' Title ', 'Body', 'ready']);
  await newPull(contextOf(h));
  const found = h.link.callsOf('get-pull-request-branches');
  assert.deepEqual([found[0]?.[2], found[1]?.[2]], [{}, { query: 'ma' }]);
  assert.equal(h.asked[1]?.initial, 'main');
  // The branch it goes into unless another is picked is said before anything is typed.
  assert.deepEqual([h.asked[0]?.text, h.asked[2]?.text, h.asked[3]?.initial], ['Find a branch', 'Find a branch. Empty lists them, main selected.', 'main']);
  assert.equal(h.asked[4]?.text, 'Title (feat → main)');
  assert.deepEqual(editsOf(h), [{ kind: 'create', head: 'feat', base: 'main', title: 'Title', body: 'Body', draft: false }]);
  assert.equal(h.sent[0]?.done, 'Pull request created.');
});

test('from a branch’s menu the request goes into the one named there, else into the repository’s default, which is read', async () => {
  const usual = harness(BRANCHES, ['', 'main', 'Title', '', 'ready']);
  await newPull(contextOf(usual), { head: 'feat' });
  assert.equal(usual.asked[0]?.text, 'Find a branch. Empty lists them, main selected.');
  assert.equal(usual.link.callsOf('get-pull-request-branches').length, 2);
  assert.deepEqual(editsOf(usual), [{ kind: 'create', head: 'feat', base: 'main', title: 'Title', body: '', draft: false }]);

  const named = harness(BRANCHES, ['', null]);
  await newPull(contextOf(named), { head: 'feat', base: 'dev' });
  assert.deepEqual([named.asked[0]?.text, named.asked[1]?.initial], ['Find a branch. Empty lists them, dev selected.', 'dev']);
  assert.equal(named.link.callsOf('get-pull-request-branches').length, 1);

  const none = harness({ 'get-pull-request-branches': { ok: true } }, [null]);
  await newPull(contextOf(none), { head: 'feat' });
  assert.equal(none.asked[0]?.text, 'Find a branch');
});

test('a new pull request may be a draft', async () => {
  const h = harness(BRANCHES, ['', 'feat', '', 'main', 'Title', '', 'draft']);
  await newPull(contextOf(h));
  assert.deepEqual(editsOf(h), [{ kind: 'create', head: 'feat', base: 'main', title: 'Title', body: '', draft: true }]);
});

test('leaving a question of a new pull request sends nothing', async () => {
  const scripts: Said[][] = [[null], ['', null], ['', 'feat', null], ['', 'feat', '', null], ['', 'feat', '', 'main', null], ['', 'feat', '', 'main', 'Title', null], ['', 'feat', '', 'main', 'Title', 'Body', null]];
  for (const said of scripts) {
    const h = harness(BRANCHES, said);
    await newPull(contextOf(h));
    assert.equal(h.asked.length, said.length);
    assert.equal(h.link.callsOf('edit-pull-request').length, 0);
  }
});

test('the same branch twice and a bad title are refused', async () => {
  const same = harness(BRANCHES, ['', 'main', '', 'main']);
  await newPull(contextOf(same));
  assert.deepEqual(same.notices, [{ text: 'Choose two different branches.', kind: 'error' }]);

  const bad = harness(BRANCHES, ['', 'feat', '', 'main', '  ']);
  await newPull(contextOf(bad));
  assert.deepEqual(bad.notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);
});

test('a repository that names no branch offers none', async () => {
  const h = harness({ 'get-pull-request-branches': { ok: true } }, ['', null]);
  await newPull(contextOf(h));
  assert.deepEqual(h.asked[1]?.choices, []);
  assert.equal(h.asked[1].initial, undefined);
});

test('branches that cannot be read are said', async () => {
  const h = harness({ 'get-pull-request-branches': { ok: false } }, ['']);
  await newPull(contextOf(h));
  assert.deepEqual(h.notices, [{ text: 'The branches could not be read.', kind: 'error' }]);
});
