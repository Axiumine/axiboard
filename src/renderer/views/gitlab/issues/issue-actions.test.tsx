// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open issue does to it: each thing a button or a menu offers is one change to GitLab and then the page
// read again.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/form-dialog', () => ({ confirmDestructive: vi.fn() }));

import { PATH, ctxOf, makeCtl, message, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { confirmDestructive } from '../../../ui/form-dialog';
import { comment, deleteComment, deleteIssue, react, saveText, saveTitle, setAssignees, setConfidential, setDueDate, setLabels, setLocked, setMilestone } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
let ctx: IssueCtx;
beforeEach(() => {
  world = setUpWorld();
  ctx = ctxOf(makeCtl());
  vi.mocked(confirmDestructive).mockResolvedValue(true);
});
afterEach(tearDownWorld);

/** What the last change asked of GitLab. */
const sent = (): Record<string, unknown> => unchecked<Record<string, unknown>>(world.api.editGitlabIssue.mock.lastCall?.[2]);

describe('text', () => {
  test('a new title is saved, and the edit is over', async () => {
    ctx.detail.editing = 'title';
    expect((await saveTitle(ctx, 'New')).ok).toBe(true);
    expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'title', title: 'New' });
    expect(ctx.detail.editing).toBeNull();
  });

  test("the description is saved as the issue's body, a note as the note it is", async () => {
    ctx.detail.editing = 'description';
    await saveText(ctx, ctx.head.message, 'Text');
    expect(sent()).toMatchObject({ kind: 'body', body: 'Text' });
    expect(ctx.detail.editing).toBeNull();
    ctx.detail.editing = '101';
    await saveText(ctx, message('101'), 'Edited');
    expect(sent()).toMatchObject({ kind: 'comment-edit', noteId: 101, body: 'Edited' });
  });

  test('a refused save leaves the edit open, and says why', async () => {
    ctx.detail.editing = 'title';
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    expect((await saveTitle(ctx, 'New')).error).toBe('No');
    expect(ctx.detail.editing).toBe('title');
    await saveText(ctx, message('101'), 'x');
    expect(ctx.detail.editing).toBe('title');
  });
});

describe('comments and reactions', () => {
  test('a comment is added; with close or reopen the issue is closed or reopened after it', async () => {
    await comment(ctx, 'Hello');
    expect(sent()).toMatchObject({ kind: 'comment', body: 'Hello' });
    await comment(ctx, 'Done', 'close');
    expect(callsOf(world.api.editGitlabIssue).map((call) => unchecked<{ kind: string }>(call[2]).kind)).toEqual(['comment', 'comment', 'close']);
    await comment(ctx, '  ', 'reopen');
    expect(sent()).toMatchObject({ kind: 'reopen' });
  });

  test('a comment that was refused does not close the issue, and nothing at all is told to write something', async () => {
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    expect(await comment(ctx, 'Hello', 'close')).toEqual({ error: 'No' });
    expect(world.api.editGitlabIssue).toHaveBeenCalledTimes(1);
    expect(await comment(ctx, '  ')).toEqual({ error: 'Write something first.' });
  });

  test('a reaction is given on the issue or on a note; one the account gave is taken back', async () => {
    await react(ctx, ctx.head.message, 'tada');
    expect(sent()).toMatchObject({ kind: 'react', name: 'tada' });
    expect(sent()).not.toHaveProperty('noteId');
    const mine = message('101', {
      reactions: [
        { name: 'tada', count: 2, mine: true, mineId: '55', users: ['ann', 'bob'] },
        { name: 'eyes', count: 1, mine: false, mineId: null, users: ['bob'] },
      ],
    });
    await react(ctx, mine, 'eyes');
    expect(sent()).toMatchObject({ kind: 'react', name: 'eyes', noteId: 101 });
    await react(ctx, mine, 'tada');
    expect(sent()).toMatchObject({ kind: 'unreact', awardId: 55, noteId: 101 });
    await react(ctx, { ...ctx.head.message, reactions: [{ name: 'tada', count: 1, mine: true, mineId: '9', users: ['ann'] }] }, 'tada');
    expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'unreact', awardId: 9 });
  });

  test('a note is deleted once it was asked, and not when the answer is no', async () => {
    await deleteComment(ctx, message('101'));
    expect(sent()).toMatchObject({ kind: 'comment-delete', noteId: 101 });
    vi.mocked(confirmDestructive).mockResolvedValue(false);
    expect(await deleteComment(ctx, message('102'))).toBeNull();
    expect(world.api.editGitlabIssue).toHaveBeenCalledTimes(1);
  });
});

describe('the sidebar', () => {
  test('only the labels that changed are sent, by name', async () => {
    expect(await setLabels(ctx, ['a', 'b'], ['b', 'a'])).toBeNull();
    await setLabels(ctx, ['a', 'b'], ['b', 'c']);
    expect(sent()).toMatchObject({ kind: 'labels', add: ['c'], remove: ['a'] });
  });

  test('the assignees are sent whole, when they changed', async () => {
    expect(await setAssignees(ctx, ['1', '2'], ['2', '1'])).toBeNull();
    await setAssignees(ctx, ['1'], ['1', '2']);
    expect(sent()).toMatchObject({ kind: 'assignees', assigneeIds: ['1', '2'] });
    await setAssignees(ctx, ['1'], []);
    expect(sent()).toMatchObject({ kind: 'assignees', assigneeIds: [] });
  });

  test('the milestone, the due date, the confidential mark and the lock', async () => {
    await setMilestone(ctx, { id: '5', number: 1, title: 'v1', dueOn: null, state: 'active' });
    expect(sent()).toMatchObject({ kind: 'milestone', milestoneId: '5' });
    await setMilestone(ctx, null);
    expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'milestone' });
    ctx.detail.editing = 'due';
    await setDueDate(ctx, '2027-01-02');
    expect(sent()).toMatchObject({ kind: 'due-date', dueDate: '2027-01-02' });
    expect(ctx.detail.editing).toBeNull();
    ctx.detail.editing = 'due';
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    await setDueDate(ctx, null);
    expect(sent()).toEqual({ remote: 'origin', number: 7, kind: 'due-date' });
    expect(ctx.detail.editing).toBe('due');
    world.api.editGitlabIssue.mockResolvedValue({ ok: true });
    await setConfidential(ctx, true);
    expect(sent()).toMatchObject({ kind: 'confidential', confidential: true });
    await setLocked(ctx, true);
    expect(sent()).toMatchObject({ kind: 'lock' });
    await setLocked(ctx, false);
    expect(sent()).toMatchObject({ kind: 'unlock' });
  });
});

describe('deleting the issue', () => {
  test('asks first; once it is done the issue is forgotten and the list shows', async () => {
    vi.mocked(confirmDestructive).mockResolvedValue(false);
    expect(await deleteIssue(ctx)).toBeNull();
    expect(world.api.editGitlabIssue).not.toHaveBeenCalled();
    vi.mocked(confirmDestructive).mockResolvedValue(true);
    ctx.ctl.data.view = { kind: 'issue', number: 7 };
    expect((await deleteIssue(ctx))?.ok).toBe(true);
    expect(sent()).toEqual({ remote: 'origin', kind: 'delete', number: 7, confirmed: true });
    expect(ctx.ctl.data.details.has(7)).toBe(false);
    expect(ctx.ctl.data.view).toEqual({ kind: 'list' });
  });

  test('a refusal keeps the issue and its page', async () => {
    world.api.editGitlabIssue.mockResolvedValue({ error: 'Only an owner' });
    expect((await deleteIssue(ctx))?.error).toBe('Only an owner');
    expect(ctx.ctl.data.details.has(7)).toBe(true);
    expect(PATH).toBeTruthy();
  });
});
