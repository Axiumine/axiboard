// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of a merge request, asked through dialogs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MergeRequestHead } from '@axiboard/shared/remote/dto-gitlab';
import type { MrContext } from '../../../src/views/gitlab/mr-actions';
import { candidates, editLabels, editMilestone, editPeople, offeredOf } from '../../../src/views/gitlab/mr-sides';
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

test('where GitLab has more than it gives, a name is asked for first', async () => {
  const some = (_project: unknown, _folder: unknown, params: unknown): unknown => ({ ok: true, more: true, kind: 'users', items: field(params, 'query') ? [{ id: 9, username: 'zed', name: 'Zed', avatar: null }] : ITEMS['users'] });
  const found = set([' ze '], mrHead(), some);
  assert.deepEqual(await offeredOf(found.context, 'users', 'Assignees'), [{ id: '9', title: 'zed', detail: 'Zed' }]);
  assert.deepEqual(found.h.link.callsOf('get-gitlab-merge-request-candidates').at(-1)?.[2], { kind: 'users', query: 'ze' });
  const first = set([''], mrHead(), some);
  assert.equal((await offeredOf(first.context, 'users', 'Assignees'))?.length, 2);
  for (const edit of [(context: MrContext) => editPeople(context, 'assignees'), editLabels]) {
    const left = set([null], mrHead(), some);
    await edit(left.context);
    assert.deepEqual(edits(left.h), []);
  }
});

test('a sidebar that cannot read its choices says why', async () => {
  const { h, context } = set([], mrHead(), { ok: false, code: 'forbidden', error: 'no' });
  await editPeople(context, 'assignees');
  await editLabels(context);
  await editMilestone(context);
  assert.equal(h.notices.length, 3);
  assert.deepEqual(h.notices[0], { text: 'Not allowed: no', kind: 'error' });
});
