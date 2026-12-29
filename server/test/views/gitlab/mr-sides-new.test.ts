// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request and a new merge request, asked through dialogs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MergeRequestHead } from '@axiboard/shared/remote/dto-gitlab';
import type { MrContext } from '../../../src/views/gitlab/mr-actions';
import { newMergeRequest } from '../../../src/views/gitlab/mr-new';
import { candidates, editLabels, editMilestone, editPeople } from '../../../src/views/gitlab/mr-sides';
import { harness, type Harnessed, type Said } from '../../support/forges';
import { field, mrHead, person } from './fixtures';

const DONE = '\u0000done';

const ITEMS: Record<string, unknown[]> = {
  users: [
    { id: 1, username: 'ann', name: 'Ann', avatar: null },
    { id: 2, username: 'bob', name: 'Bob', avatar: null },
  ],
  labels: [{ name: 'bug' }, { name: 'feature' }],
  milestones: [
    { id: 3, title: 'v1' },
    { id: 4, title: 'v2' },
  ],
  branches: [
    { name: 'main', default: true },
    { name: 'feature-1', default: false },
  ],
};

const listed = (_project: unknown, _folder: unknown, params: unknown): unknown => {
  const kind = field(params, 'kind');
  return { ok: true, more: false, kind, items: ITEMS[String(kind)] };
};

function set(said: readonly Said[], head: MergeRequestHead = mrHead(), read: unknown = listed): { h: Harnessed; context: MrContext } {
  const h = harness({ 'edit-gitlab-merge-request': { ok: true }, 'get-gitlab-merge-request-candidates': read }, said);
  return { h, context: { ...h, head, approvals: null } };
}

const edits = (h: Harnessed): unknown[] => h.link.callsOf('edit-gitlab-merge-request').map((params) => params[2]);
const BUG = { name: 'bug', color: '', description: '' };
const MILESTONE = { id: 3, iid: 1, title: 'v1', state: 'active', dueDate: null };

test('the choices of each kind are named, people and milestones by id', async () => {
  const { context, h } = set([]);
  assert.deepEqual(await candidates(context, 'users'), [
    { id: '1', title: 'ann', detail: 'Ann' },
    { id: '2', title: 'bob', detail: 'Bob' },
  ]);
  assert.deepEqual(await candidates(context, 'labels'), [
    { id: 'bug', title: 'bug' },
    { id: 'feature', title: 'feature' },
  ]);
  assert.deepEqual(await candidates(context, 'milestones'), [
    { id: '3', title: 'v1' },
    { id: '4', title: 'v2' },
  ]);
  assert.deepEqual(await candidates(context, 'branches', 'fe'), [
    { id: 'main', title: 'main', detail: 'default' },
    { id: 'feature-1', title: 'feature-1' },
  ]);
  assert.deepEqual(h.link.callsOf('get-gitlab-merge-request-candidates').at(-1)?.[2], { kind: 'branches', query: 'fe' });
  const none = set([], mrHead(), { ok: true });
  assert.deepEqual(await candidates(none.context, 'labels'), []);
});

test('assignees are saved only when the choice changed', async () => {
  const head = mrHead({ assignees: [person(1, 'ann')] });
  const added = set(['2', DONE], head);
  await editPeople(added.context, 'assignees');
  assert.equal(added.h.asked[0]?.title, 'Assignees');
  assert.deepEqual(edits(added.h), [{ kind: 'assignees', iid: 7, userIds: [1, 2] }]);
  const swapped = set(['1', '2', DONE], head);
  await editPeople(swapped.context, 'assignees');
  assert.deepEqual(edits(swapped.h), [{ kind: 'assignees', iid: 7, userIds: [2] }]);
  for (const said of [[DONE], [null]]) {
    const same = set(said, head);
    await editPeople(same.context, 'assignees');
    assert.deepEqual(edits(same.h), []);
  }
  const reviewers = set(['2', DONE]);
  await editPeople(reviewers.context, 'reviewers');
  assert.equal(reviewers.h.asked[0]?.title, 'Reviewers');
  assert.deepEqual(edits(reviewers.h), [{ kind: 'reviewers', iid: 7, userIds: [2] }]);
});

test('labels are sent as what is added and what is taken off', async () => {
  const head = mrHead({ labels: [BUG] });
  const added = set(['feature', DONE], head);
  await editLabels(added.context);
  assert.deepEqual(edits(added.h), [{ kind: 'labels', iid: 7, add: ['feature'], remove: [] }]);
  const removed = set(['bug', DONE], head);
  await editLabels(removed.context);
  assert.deepEqual(edits(removed.h), [{ kind: 'labels', iid: 7, add: [], remove: ['bug'] }]);
  for (const said of [[DONE], [null]]) {
    const same = set(said, head);
    await editLabels(same.context);
    assert.deepEqual(edits(same.h), []);
  }
});

test('the milestone is changed to another one, or none', async () => {
  const head = mrHead({ milestone: MILESTONE });
  const changed = set(['4'], head);
  await editMilestone(changed.context);
  assert.equal(changed.h.asked[0]?.initial, '3');
  assert.deepEqual(changed.h.asked[0].choices, ['0', '3', '4']);
  assert.deepEqual(edits(changed.h), [{ kind: 'milestone', iid: 7, milestoneId: 4 }]);
  for (const said of [['3'], [null]]) {
    const same = set(said, head);
    await editMilestone(same.context);
    assert.deepEqual(edits(same.h), []);
  }
  const without = set(['0']);
  await editMilestone(without.context);
  assert.equal(without.h.asked[0]?.initial, '0');
  assert.deepEqual(edits(without.h), []);
});

test('a sidebar that cannot read its choices says why', async () => {
  const { h, context } = set([], mrHead(), { ok: false, code: 'forbidden', error: 'no' });
  await editPeople(context, 'assignees');
  await editLabels(context);
  await editMilestone(context);
  assert.equal(h.notices.length, 3);
  assert.deepEqual(h.notices[0], { text: 'Not allowed: no', kind: 'error' });
});

const WRITTEN = ['fe', 'feature-1', '', 'main', ' Title ', 'Desc'] as const;

test('a new merge request is asked a question at a time, ready or draft', async () => {
  for (const [kind, draft] of [
    ['draft', true],
    ['ready', false],
  ] as const) {
    const { h, context } = set([...WRITTEN, kind]);
    await newMergeRequest(context);
    assert.equal(h.asked[1]?.initial, 'main');
    assert.equal(h.asked[4]?.text, 'Title (feature-1 → main)');
    assert.deepEqual(edits(h), [{ kind: 'create', sourceBranch: 'feature-1', targetBranch: 'main', title: 'Title', description: 'Desc', draft }]);
  }
});

test('leaving any question sends nothing', async () => {
  const left: Said[][] = [[null], ['', null], ['', 'feature-1', null], ['', 'feature-1', '', null], [...WRITTEN.slice(0, 4), null], [...WRITTEN.slice(0, 5), null], [...WRITTEN, null]];
  for (const said of left) {
    const { h, context } = set(said);
    await newMergeRequest(context);
    assert.deepEqual(edits(h), [], JSON.stringify(said));
    assert.deepEqual(h.notices, []);
  }
});

test('the two branches must differ, and the title must say something', async () => {
  const same = set(['', 'main', '', 'main', 'T']);
  await newMergeRequest(same.context);
  assert.deepEqual(same.h.notices, [{ text: 'The source and the target branch must differ.', kind: 'error' }]);
  const blank = set(['', 'feature-1', '', 'main', ' ']);
  await newMergeRequest(blank.context);
  assert.deepEqual(blank.h.notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);
  assert.deepEqual(edits(blank.h), []);
});

test('branches with no default give no first choice, and a failed read says why', async () => {
  const read = (_project: unknown, _folder: unknown, params: unknown): unknown => ({ ok: true, more: false, kind: field(params, 'kind'), items: [{ name: 'a', default: false }] });
  const bare = set(['', null], mrHead(), read);
  await newMergeRequest(bare.context);
  assert.equal(bare.h.asked[1]?.initial, undefined);
  const failed = set([''], mrHead(), { ok: false, code: 'network' });
  await newMergeRequest(failed.context);
  assert.deepEqual(failed.h.notices, [{ text: 'Cannot reach GitLab: GitLab did not answer', kind: 'error' }]);
});
