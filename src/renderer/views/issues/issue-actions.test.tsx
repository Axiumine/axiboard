// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open issue does to it: the params each action sends to editIssue, and what follows.
// Run: npx vitest run src/renderer/views/issues/issue-actions.test.tsx
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./issue-controller', () => ({ change: vi.fn(), changeIssue: vi.fn() }));
vi.mock('../../ui/form-dialog', () => ({ confirmDestructive: vi.fn() }));

import { confirmDestructive } from '../../ui/form-dialog';
import type { IssuesController } from './controller';
import { comment, deleteComment, deleteIssue, hideComment, lock, pin, react, saveText, saveTitle, setIds, setMilestone, showComment, unlock } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { change, changeIssue } from './issue-controller';
import { issueDetail, issuesRepoData } from './model';
import type { IssueHead, Message } from './model';
import { partly } from '../../../../testing/stand-in';

const PATH = '/code/widgets';
const changeIssueMock = vi.mocked(changeIssue);
const changeMock = vi.mocked(change);
const confirmMock = vi.mocked(confirmDestructive);

const ctl = { bump: vi.fn(), go: vi.fn(), repoData: vi.fn() };
const data = issuesRepoData(null);
const ctx: IssueCtx = { ctl: partly<IssuesController>(ctl), path: PATH, number: 7, detail: issueDetail(), head: partly<IssueHead>({ id: 'I_7' }) };
const message = (id: string): Message => partly<Message>({ id });

/** The params the last change was sent. */
const sent = (): unknown => changeIssueMock.mock.lastCall?.[3];

beforeEach(() => {
  vi.resetAllMocks();
  ctl.repoData.mockReturnValue(data);
  data.details.clear();
  ctx.detail = issueDetail();
  changeIssueMock.mockResolvedValue({ ok: true });
  changeMock.mockResolvedValue({ ok: true });
  confirmMock.mockResolvedValue(true);
});

describe('every change goes to the open issue', () => {
  test('through changeIssue, with the controller, the folder and the number', async () => {
    await showComment(ctx, message('C1'));
    expect(changeIssueMock).toHaveBeenCalledWith(ctx.ctl, PATH, 7, { kind: 'comment-unhide', id: 'C1' });
  });
});

describe('the title and the texts', () => {
  test('saveTitle sends the title, and ends the edit when it went through', async () => {
    ctx.detail.editing = 'title';
    expect(await saveTitle(ctx, 'New title')).toEqual({ ok: true });
    expect(sent()).toEqual({ kind: 'title', issueId: 'I_7', title: 'New title' });
    expect(ctx.detail.editing).toBeNull();
    expect(ctl.bump).toHaveBeenCalledTimes(1);
  });

  test('saveTitle that failed leaves the title being edited and answers the error', async () => {
    changeIssueMock.mockResolvedValue({ error: 'No' });
    ctx.detail.editing = 'title';
    expect(await saveTitle(ctx, 'New title')).toEqual({ error: 'No' });
    expect(ctx.detail.editing).toBe('title');
    expect(ctl.bump).not.toHaveBeenCalled();
  });

  test('saveText on the issue\'s own message edits its description', async () => {
    ctx.detail.editing = 'description';
    await saveText(ctx, message('I_7'), 'The text');
    expect(sent()).toEqual({ kind: 'body', issueId: 'I_7', body: 'The text' });
    expect(ctx.detail.editing).toBeNull();
    expect(ctl.bump).toHaveBeenCalledTimes(1);
  });

  test('saveText on a comment edits that comment', async () => {
    ctx.detail.editing = 'C1';
    await saveText(ctx, message('C1'), 'The text');
    expect(sent()).toEqual({ kind: 'comment-edit', type: 'issue', id: 'C1', body: 'The text' });
    expect(ctx.detail.editing).toBeNull();
  });

  test('saveText that failed keeps the edit', async () => {
    changeIssueMock.mockResolvedValue({ error: 'No' });
    ctx.detail.editing = 'C1';
    expect(await saveText(ctx, message('C1'), 'x')).toEqual({ error: 'No' });
    expect(ctx.detail.editing).toBe('C1');
    expect(ctl.bump).not.toHaveBeenCalled();
  });
});

describe('reactions and hidden comments', () => {
  test('react adds a reaction, and unreact takes one of mine away', async () => {
    await react(ctx, 'C1', 'HEART', false);
    expect(sent()).toEqual({ kind: 'react', subjectId: 'C1', content: 'HEART' });
    await react(ctx, 'C1', 'HEART', true);
    expect(sent()).toEqual({ kind: 'unreact', subjectId: 'C1', content: 'HEART' });
  });

  test('a comment is hidden with a reason, and shown again', async () => {
    await hideComment(ctx, message('C1'), 'SPAM');
    expect(sent()).toEqual({ kind: 'comment-hide', id: 'C1', reason: 'SPAM' });
    await showComment(ctx, message('C1'));
    expect(sent()).toEqual({ kind: 'comment-unhide', id: 'C1' });
  });

  test('deleting a comment asks first, and sends nothing when it is cancelled', async () => {
    confirmMock.mockResolvedValue(false);
    expect(await deleteComment(ctx, message('C1'))).toBeNull();
    expect(confirmMock).toHaveBeenCalledWith('Delete this comment? It cannot be undone.');
    expect(changeIssueMock).not.toHaveBeenCalled();
  });

  test('a confirmed delete of a comment is sent', async () => {
    expect(await deleteComment(ctx, message('C1'))).toEqual({ ok: true });
    expect(sent()).toEqual({ kind: 'comment-delete', type: 'issue', id: 'C1' });
  });
});

describe('comment', () => {
  test('a comment on its own is added', async () => {
    expect(await comment(ctx, 'Thanks')).toEqual({ ok: true });
    expect(changeIssueMock).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({ kind: 'comment', issueId: 'I_7', body: 'Thanks' });
  });

  test.each([
    ['close', { kind: 'close', issueId: 'I_7', reason: 'COMPLETED' }],
    ['not-planned', { kind: 'close', issueId: 'I_7', reason: 'NOT_PLANNED' }],
    ['reopen', { kind: 'reopen', issueId: 'I_7' }],
  ] as const)('a comment with %s is added, then the issue is changed', async (then, params) => {
    await comment(ctx, 'Done', then);
    expect(changeIssueMock).toHaveBeenCalledTimes(2);
    expect(changeIssueMock).toHaveBeenNthCalledWith(1, ctx.ctl, PATH, 7, { kind: 'comment', issueId: 'I_7', body: 'Done' });
    expect(sent()).toEqual(params);
  });

  test('a comment that failed stops there: the issue is not changed', async () => {
    changeIssueMock.mockResolvedValueOnce({ error: 'Locked' });
    expect(await comment(ctx, 'Done', 'close')).toEqual({ error: 'Locked' });
    expect(changeIssueMock).toHaveBeenCalledTimes(1);
  });

  test.each([[''], ['   \n']])('without text (%j) the issue alone is closed or reopened, and a comment is not made', async (text) => {
    await comment(ctx, text, 'reopen');
    expect(sent()).toEqual({ kind: 'reopen', issueId: 'I_7' });
    await comment(ctx, text, 'not-planned');
    expect(sent()).toEqual({ kind: 'close', issueId: 'I_7', reason: 'NOT_PLANNED' });
    expect(changeIssueMock).toHaveBeenCalledTimes(2);
  });

  test.each([[''], ['  ']])('without text (%j) and with nothing else to do it asks for something', async (text) => {
    expect(await comment(ctx, text)).toEqual({ error: 'Write something first.' });
    expect(await comment(ctx, text, null)).toEqual({ error: 'Write something first.' });
    expect(changeIssueMock).not.toHaveBeenCalled();
  });
});

describe('labels and people', () => {
  test('sends only the difference: what is added and what is removed', async () => {
    await setIds(ctx, 'labels', ['a', 'b'], ['b', 'c']);
    expect(sent()).toEqual({ kind: 'labels', issueId: 'I_7', add: ['c'], remove: ['a'] });
  });

  test('works for the assignees, with only additions or only removals', async () => {
    await setIds(ctx, 'assignees', [], ['u1']);
    expect(sent()).toEqual({ kind: 'assignees', issueId: 'I_7', add: ['u1'], remove: [] });
    await setIds(ctx, 'assignees', ['u1', 'u2'], ['u2']);
    expect(sent()).toEqual({ kind: 'assignees', issueId: 'I_7', add: [], remove: ['u1'] });
  });

  test('sends nothing, and answers null, when the choice is what was held', async () => {
    expect(await setIds(ctx, 'labels', ['a', 'b'], ['b', 'a'])).toBeNull();
    expect(await setIds(ctx, 'labels', [], [])).toBeNull();
    expect(changeIssueMock).not.toHaveBeenCalled();
  });

  test('answers what the change answered when there was one', async () => {
    changeIssueMock.mockResolvedValue({ error: 'No' });
    expect(await setIds(ctx, 'labels', [], ['a'])).toEqual({ error: 'No' });
  });
});

describe('milestone, lock and pin', () => {
  test('a milestone is set by its id, and taken off by naming none', async () => {
    await setMilestone(ctx, { id: 'M1', number: 1, title: 'v1' });
    expect(sent()).toEqual({ kind: 'milestone', issueId: 'I_7', milestoneId: 'M1' });
    await setMilestone(ctx, null);
    expect(sent()).toEqual({ kind: 'milestone', issueId: 'I_7' });
  });

  test('a lock names its reason only when there is one', async () => {
    await lock(ctx, 'SPAM');
    expect(sent()).toEqual({ kind: 'lock', issueId: 'I_7', reason: 'SPAM' });
    await lock(ctx, null);
    expect(sent()).toEqual({ kind: 'lock', issueId: 'I_7' });
    await lock(ctx, '');
    expect(sent()).toEqual({ kind: 'lock', issueId: 'I_7' });
  });

  test('unlock', async () => {
    await unlock(ctx);
    expect(sent()).toEqual({ kind: 'unlock', issueId: 'I_7' });
  });

  test('pin pins an issue that is not pinned and unpins one that is', async () => {
    await pin(ctx, false);
    expect(sent()).toEqual({ kind: 'pin', issueId: 'I_7' });
    await pin(ctx, true);
    expect(sent()).toEqual({ kind: 'unpin', issueId: 'I_7' });
  });
});

describe('deleteIssue', () => {
  test('asks first, naming the issue, and does nothing when it is cancelled', async () => {
    confirmMock.mockResolvedValue(false);
    data.details.set(7, issueDetail());
    expect(await deleteIssue(ctx)).toBeNull();
    expect(confirmMock).toHaveBeenCalledWith('Delete issue #7? It goes from GitHub for good, with its comments.');
    expect(changeMock).not.toHaveBeenCalled();
    expect(data.details.has(7)).toBe(true);
    expect(ctl.go).not.toHaveBeenCalled();
  });

  test('a confirmed delete is sent as confirmed, then the page is dropped and the list shown', async () => {
    data.details.set(7, issueDetail());
    data.details.set(8, issueDetail());
    expect(await deleteIssue(ctx)).toEqual({ ok: true });
    expect(changeMock).toHaveBeenCalledWith(ctx.ctl, PATH, { kind: 'delete', issueId: 'I_7', confirmed: true });
    expect([...data.details.keys()]).toEqual([8]);
    expect(ctl.go).toHaveBeenCalledWith(PATH, { kind: 'list' });
  });

  test('one that failed keeps the page and stays on it', async () => {
    changeMock.mockResolvedValue({ error: 'No' });
    data.details.set(7, issueDetail());
    expect(await deleteIssue(ctx)).toEqual({ error: 'No' });
    expect(data.details.has(7)).toBe(true);
    expect(ctl.go).not.toHaveBeenCalled();
  });
});
