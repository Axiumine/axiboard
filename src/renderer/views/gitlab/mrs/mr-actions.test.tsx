// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page of an open merge request does to it: each action is one change to GitLab, then the page read again.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/form-dialog', () => ({ confirmDestructive: vi.fn() }));

import { confirmDestructive } from '../../../ui/form-dialog';
import { PATH, approvals, ctxOf, head, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { approve, canApprove, close, comment, deleteNote, merge, rebase, reopen, reply, saveDescription, saveNote, saveTitle, setLabels, setMilestone, setPeople, setResolved, toggleDraft, unapprove } from './mr-actions';
import type { MrCtx } from './mr-actions';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';
import { must } from '../../../../../testing/must';

let world: World;
let ctx: MrCtx;
beforeEach(() => {
  world = setUpWorld();
  world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head(), timeline: { items: [], truncated: false, error: null } });
  ctx = ctxOf(makeCtl().ctl);
});
afterEach(tearDownWorld);

const edited = (): Record<string, unknown> => unchecked<Record<string, unknown>>(must(world.api.editGitlabMergeRequest.mock.lastCall)[2]);

describe('texts', () => {
  test('the title, the description and a note are saved, and the edit is over', async () => {
    ctx.detail.editing = 'title';
    expect((await saveTitle(ctx, 'New')).ok).toBe(true);
    expect([edited(), ctx.detail.editing]).toEqual([{ remote: 'origin', iid: 12, kind: 'title', title: 'New' }, null]);
    ctx.detail.editing = 'description';
    await saveDescription(ctx, 'Text');
    expect(edited()).toMatchObject({ kind: 'description', description: 'Text' });
    expect(ctx.detail.editing).toBeNull();
    ctx.detail.editing = 'note:5';
    await saveNote(ctx, 5, 'Fixed');
    expect(edited()).toMatchObject({ kind: 'note-edit', noteId: 5, body: 'Fixed' });
    expect(ctx.detail.editing).toBeNull();
  });

  test('a refusal leaves the edit open', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValue({ error: 'Nope' });
    ctx.detail.editing = 'title';
    expect((await saveTitle(ctx, 'x')).error).toBe('Nope');
    await saveDescription(ctx, 'x');
    await saveNote(ctx, 1, 'x');
    await reply(ctx, 'aa11bb22', 'x');
    expect(ctx.detail.editing).toBe('title');
  });

  test('a note is deleted after asking, and not when asked not to', async () => {
    vi.mocked(confirmDestructive).mockResolvedValueOnce(false);
    expect(await deleteNote(ctx, 5)).toBeNull();
    expect(world.api.editGitlabMergeRequest).not.toHaveBeenCalled();
    vi.mocked(confirmDestructive).mockResolvedValueOnce(true);
    await deleteNote(ctx, 5);
    expect(edited()).toMatchObject({ kind: 'note-delete', noteId: 5, confirmed: true });
  });
});

describe('comments and threads', () => {
  test('a comment is added; with close or reopen the merge request changes at the same time', async () => {
    await comment(ctx, 'Looks good');
    expect(edited()).toMatchObject({ kind: 'comment', body: 'Looks good' });
    await comment(ctx, 'Done', 'close');
    expect(callsOf(world.api.editGitlabMergeRequest).map((call) => unchecked<{ kind: string }>(call[2]).kind)).toEqual(['comment', 'comment', 'close']);
    await comment(ctx, '  ', 'reopen');
    expect(edited()).toMatchObject({ kind: 'reopen' });
  });

  test('a comment that is refused does not go on to close, and nothing to say is told so', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValue({ error: 'Nope' });
    expect((await comment(ctx, 'x', 'close')).error).toBe('Nope');
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledTimes(1);
    expect(await comment(ctx, '   ')).toEqual({ error: 'Write something first.' });
  });

  test('a reply ends the edit; a thread is resolved or opened again', async () => {
    ctx.detail.editing = 'reply:aa11bb22';
    await reply(ctx, 'aa11bb22', 'Thanks');
    expect([edited(), ctx.detail.editing]).toEqual([{ remote: 'origin', iid: 12, kind: 'reply', discussionId: 'aa11bb22', body: 'Thanks' }, null]);
    await setResolved(ctx, 'aa11bb22', true);
    expect(edited()).toMatchObject({ kind: 'resolve', discussionId: 'aa11bb22' });
    await setResolved(ctx, 'aa11bb22', false);
    expect(edited()).toMatchObject({ kind: 'unresolve' });
  });
});

describe('the state', () => {
  test('draft is toggled from the title the page shows', async () => {
    await toggleDraft(ctx);
    expect(edited()).toMatchObject({ kind: 'draft', title: 'Merge request 12', draft: true });
    ctx = ctxOf(makeCtl().ctl, { head: { draft: true } });
    await toggleDraft(ctx);
    expect(edited()).toMatchObject({ draft: false });
  });

  test('close, reopen, rebase and revoking an approval', async () => {
    await close(ctx);
    await reopen(ctx);
    await rebase(ctx);
    await unapprove(ctx);
    expect(callsOf(world.api.editGitlabMergeRequest).map((call) => unchecked<{ kind: string }>(call[2]).kind)).toEqual(['close', 'reopen', 'rebase', 'unapprove']);
  });

  test('approving and merging are for the commit the page was read at, when it knows it', async () => {
    await approve(ctx);
    expect(edited()).toMatchObject({ kind: 'approve', sha: 'a'.repeat(40) });
    await merge(ctx, { squash: true, removeSourceBranch: false, whenPipelineSucceeds: true });
    expect(edited()).toMatchObject({ kind: 'merge', squash: true, removeSourceBranch: false, whenPipelineSucceeds: true, sha: 'a'.repeat(40) });
    ctx = ctxOf(makeCtl().ctl, { head: { sha: '' } });
    await approve(ctx);
    expect(edited()).toEqual({ remote: 'origin', iid: 12, kind: 'approve' });
    await merge(ctx, { squash: false, removeSourceBranch: false, whenPipelineSucceeds: false });
    expect(edited()).not.toHaveProperty('sha');
  });

  const asIs = { squash: false, removeSourceBranch: false, whenPipelineSucceeds: false };

  test('a rule with no pass asks first: a no sends nothing, a yes is recorded and merges', async () => {
    world.api.checkAgentLanding.mockResolvedValue({ ok: false, reason: 'No pass.' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(await merge(ctx, asIs)).toEqual({ ok: false, error: 'Not merged: the review is missing.' });
    expect(world.api.editGitlabMergeRequest).not.toHaveBeenCalled();
    expect((await merge(ctx, asIs)).ok).toBe(true);
    expect(confirm).toHaveBeenLastCalledWith('No pass.\n\nMerge it anyway?');
    expect(world.api.allowAgentLanding).toHaveBeenCalledWith({ projectId: 'p1', folderPath: PATH, commit: 'a'.repeat(40) });
    expect(edited()).toMatchObject({ kind: 'merge', sha: 'a'.repeat(40) });
  });

  test('where a rule asks and the page knows no commit, the head is read, asked about and merged', async () => {
    world.api.checkAgentLanding.mockResolvedValueOnce({ ok: false, reason: 'x', needsCommit: true }).mockResolvedValueOnce({ ok: true });
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head({ sha: 'b'.repeat(40) }) });
    ctx = ctxOf(makeCtl().ctl, { head: { sha: '' } });
    await merge(ctx, asIs);
    expect(world.api.checkAgentLanding).toHaveBeenLastCalledWith({ projectId: 'p1', folderPath: PATH, commit: 'b'.repeat(40) });
    expect(edited()).toMatchObject({ kind: 'merge', sha: 'b'.repeat(40) });
  });

  test('a head that cannot be read, or a check that cannot be made, merges nothing', async () => {
    world.api.checkAgentLanding.mockResolvedValueOnce({ ok: false, reason: 'x', needsCommit: true });
    world.api.getGitlabMergeRequest.mockResolvedValue({ error: 'Offline' });
    ctx = ctxOf(makeCtl().ctl, { head: { sha: '' } });
    expect((await merge(ctx, asIs)).error).toBe('Not merged: the last commit could not be read. Reload the page and try again.');
    world.api.checkAgentLanding.mockResolvedValueOnce({ error: 'git could not read it.' });
    expect((await merge(ctx, asIs)).error).toBe('git could not read it.');
    expect(world.api.editGitlabMergeRequest).not.toHaveBeenCalled();
  });

  test('who may approve: an open merge request GitLab says the user may approve, once', () => {
    expect(canApprove(head(), approvals())).toBe(true);
    expect(canApprove(head(), approvals({ userHasApproved: true }))).toBe(false);
    expect(canApprove(head(), approvals({ userCanApprove: false }))).toBe(false);
    expect(canApprove(head(), null)).toBe(false);
    expect(canApprove(head({ state: 'merged' }), approvals())).toBe(false);
  });
});

describe('the sidebar', () => {
  test('people are set by number, with none as an empty list', async () => {
    await setPeople(ctx, 'assignees', [{ id: 7, username: 'ann', name: '', avatar: null }]);
    expect(edited()).toMatchObject({ kind: 'assignees', userIds: [7] });
    await setPeople(ctx, 'reviewers', []);
    expect(edited()).toMatchObject({ kind: 'reviewers', userIds: [] });
  });

  test('labels send only what changed, and nothing at all when nothing did', async () => {
    const bug = { name: 'bug', color: '', description: '' };
    const ui = { name: 'ui', color: '', description: '' };
    expect(await setLabels(ctx, [bug], [bug])).toBeNull();
    expect(world.api.editGitlabMergeRequest).not.toHaveBeenCalled();
    await setLabels(ctx, [bug], [ui]);
    expect(edited()).toMatchObject({ kind: 'labels', add: ['ui'], remove: ['bug'] });
  });

  test('a milestone is set by its number, or taken away with 0', async () => {
    await setMilestone(ctx, { id: 4, iid: 1, title: '1.0', state: 'active', dueDate: null });
    expect(edited()).toMatchObject({ kind: 'milestone', milestoneId: 4 });
    await setMilestone(ctx, null);
    expect(edited()).toMatchObject({ milestoneId: 0 });
    expect(world.api.getGitlabMergeRequest).toHaveBeenCalledWith('p1', PATH, expect.objectContaining({ part: 'overview' }));
  });
});
