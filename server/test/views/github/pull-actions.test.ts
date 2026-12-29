// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Merge, draft, ready, close, reopen and change base (pull-actions.ts), with dialogs that answer from a script.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequestRepo } from '@axiboard/shared/remote/dto-review';
import { changeBase, changeState, copyAddress, mergePull, pullMenu, type PullContext } from '../../../src/views/github/pull-actions';
import { harness, type Harnessed, whileSending } from '../../support/forges';
import { aPull, aRepo, contextOf, HEAD_OID } from './pull-fixtures';

const OK = { 'run-pull-request-action': { ok: true }, 'edit-pull-request': { ok: true } };
const actionsOf = (h: Harnessed): unknown[] => h.link.callsOf('run-pull-request-action').map((params) => params[2]);

test('a blocked merge says why and asks nothing', async () => {
  const h = harness(OK);
  await mergePull(contextOf(h), aPull({ isDraft: true }));
  assert.deepEqual(h.notices, [{ text: 'Merge is off: A draft cannot be merged. Mark it ready for review first.', kind: 'error' }]);
  assert.equal(h.asked.length, 0);
});

test('a merge asks the method and the branch, then sends what was chosen', async () => {
  const h = harness(OK, ['squash', 'delete', true]);
  await mergePull(contextOf(h), aPull());
  assert.equal(h.asked[0]?.initial, 'squash');
  assert.equal(h.asked[1]?.initial, 'keep');
  assert.equal(h.asked[2]?.text, 'Squash and merge into main, then delete feature on GitHub.');
  assert.deepEqual(actionsOf(h), [{ number: 1, action: 'merge', method: 'squash', deleteBranch: true, headOid: HEAD_OID }]);
  assert.equal(h.sent[0]?.done, 'Merged pull request #1.');
});

test('without a default the first method is offered, and the habit of the repository first for the branch', async () => {
  const h = harness(OK, ['merge', 'keep', true]);
  await mergePull(contextOf(h, aRepo({ defaultMethod: null, deleteBranchOnMerge: true })), aPull({ checks: 'FAILURE' }));
  assert.equal(h.asked[0]?.initial, 'merge');
  assert.equal(h.asked[1]?.initial, 'delete');
  assert.equal(h.asked[2]?.text, 'Create a merge commit into main.\nIts checks failed.');
  assert.deepEqual(actionsOf(h), [{ number: 1, action: 'merge', method: 'merge', deleteBranch: false, headOid: HEAD_OID }]);
});

test('leaving any question of a merge sends nothing', async () => {
  for (const said of [[null], ['squash', null], ['squash', 'keep', false]]) {
    const h = harness(OK, said);
    await mergePull(contextOf(h), aPull());
    assert.equal(h.asked.length, said.length);
    assert.equal(h.link.calls.length, 0);
  }
});

test('a branch of a fork is not asked about', async () => {
  const h = harness(OK, ['squash', true]);
  await mergePull(contextOf(h), aPull({ crossRepository: true }));
  assert.equal(h.asked.length, 2);
  assert.deepEqual(actionsOf(h), [{ number: 1, action: 'merge', method: 'squash', deleteBranch: false, headOid: HEAD_OID }]);
});

test('a repository that is gone by the time of the question offers no method', async () => {
  const h = harness(OK, [null]);
  let reads = 0;
  const context: PullContext = {
    ...contextOf(h),
    get repo(): PullRequestRepo | undefined {
      reads += 1;
      return reads === 1 ? aRepo() : undefined;
    },
  };
  await mergePull(context, aPull());
  assert.deepEqual(h.asked[0]?.choices, []);
  assert.equal(h.asked[0].initial, undefined);
  assert.equal(h.link.calls.length, 0);
});

test('a change of state is asked first', async () => {
  const h = harness(OK, [true]);
  await changeState(contextOf(h), aPull(), 'draft');
  assert.equal(h.asked[0]?.title, 'Convert to draft');
  assert.match(h.asked[0].text ?? '', /#1 Add a thing\nfeature → main/);
  assert.deepEqual(actionsOf(h), [{ number: 1, action: 'draft' }]);
  assert.equal(h.sent[0]?.done, 'Convert to draft: done.');

  const no = harness(OK, [false]);
  await changeState(contextOf(no), aPull(), 'close');
  assert.equal(no.link.calls.length, 0);
});

test('change base needs the id of the pull request', async () => {
  const h = harness(OK);
  const pr = aPull();
  Reflect.deleteProperty(pr, 'id');
  await changeBase(contextOf(h), pr);
  assert.deepEqual(h.notices, [{ text: 'Your GitHub account cannot change this pull request.', kind: 'error' }]);
});

const BRANCHES = { ...OK, 'get-pull-request-branches': { ok: true, defaultBranch: 'dev', branches: ['main', 'feature', 'dev', 'next'] } };

test('change base finds branches and sends the chosen one', async () => {
  const h = harness(BRANCHES, [' de ', 'dev', true]);
  await changeBase(contextOf(h), aPull());
  assert.deepEqual(h.link.callsOf('get-pull-request-branches')[0]?.[2], { query: 'de' });
  assert.deepEqual(h.asked[1]?.choices, ['dev', 'next']);
  assert.deepEqual(h.link.callsOf('edit-pull-request')[0]?.[2], { kind: 'base', pullRequestId: 'PR_1', base: 'dev' });
  assert.equal(h.sent[0]?.done, 'The base is dev now.');
});

test('change base stops when a question is left', async () => {
  for (const said of [[null], ['', null], ['', 'dev', false]]) {
    const h = harness(BRANCHES, said);
    await changeBase(contextOf(h), aPull());
    assert.equal(h.asked.length, said.length);
    assert.equal(h.link.callsOf('edit-pull-request').length, 0);
  }
});

test('branches that cannot be read are said', async () => {
  const h = harness({ 'get-pull-request-branches': { ok: false, error: 'nope' } }, ['']);
  await changeBase(contextOf(h), aPull());
  assert.deepEqual(h.link.callsOf('get-pull-request-branches')[0]?.[2], {});
  assert.deepEqual(h.notices, [{ text: 'nope', kind: 'error' }]);
  assert.equal(h.asked.length, 1);
});

test('the address is copied, or its absence said', () => {
  const h = harness();
  copyAddress(h, aPull());
  copyAddress(h, { url: '' });
  assert.deepEqual(h.copied, ['https://example.test/o/r/pull/1']);
  assert.deepEqual(h.notices, [{ text: 'GitHub gave no web address.', kind: 'error' }]);
});

test('the menu of an open one offers merge, the extras, change base, the states and the address', async () => {
  const h = harness(OK, [null]);
  await pullMenu(contextOf(h), aPull(), [{ title: 'Extra', run: () => undefined }]);
  assert.equal(h.asked[0]?.title, 'Pull request #1');
  assert.deepEqual(h.asked[0].titles, ['Merge…', 'Extra', 'Change base…', 'Convert to draft…', 'Close pull request…', 'Copy the address']);
});

test('each entry of the menu does its thing', async () => {
  const merge = harness(OK, ['0', null]);
  await pullMenu(contextOf(merge), aPull());
  assert.equal(merge.asked[1]?.title, 'Merge method');

  const base = harness(OK, ['1', null]);
  await pullMenu(contextOf(base), aPull());
  assert.equal(base.asked[1]?.title, 'Change base of #1');

  const draft = harness(OK, ['2', false]);
  await pullMenu(contextOf(draft), aPull());
  assert.equal(draft.asked[1]?.title, 'Convert to draft');

  const copy = harness(OK, ['4']);
  await pullMenu(contextOf(copy), aPull());
  assert.equal(copy.copied.length, 1);
});

test('the extras of the menu run', async () => {
  const h = harness(OK, ['1']);
  let ran = 0;
  const run = (): void => {
    ran += 1;
  };
  await pullMenu(contextOf(h), aPull(), [{ title: 'Extra', run }]);
  assert.equal(ran, 1);
});

test('a closed one is reopened, a merged one only gives its address', async () => {
  const closed = harness(OK, ['0', true]);
  await pullMenu(contextOf(closed), aPull({ state: 'CLOSED' }));
  assert.deepEqual(closed.asked[0]?.titles, ['Reopen pull request…', 'Copy the address']);
  assert.deepEqual(actionsOf(closed), [{ number: 1, action: 'reopen' }]);

  const merged = harness(OK, [null]);
  await pullMenu(contextOf(merged), aPull({ state: 'MERGED' }));
  assert.deepEqual(merged.asked[0]?.titles, ['Copy the address']);
});

test('while a change is on its way no new base is looked for', async () => {
  const h = harness(OK);
  await changeBase(whileSending(contextOf(h)), aPull());
  assert.deepEqual([h.asked, h.link.calls], [[], []]);
});
