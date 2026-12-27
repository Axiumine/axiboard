// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// detail.tsx, the dialogs and the popover: Delete comment, Review changes, Change base, the sidebar
// pickers; then what the Commits and Checks tabs read (a commit's files, a job's log, a re-run) and
// the Viewed boxes of Files changed.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prChangeBaseDialog, prdDeleteDialog, prdLoadCommitFiles, prdLoadLog, prdOpenSidePicker, prdRerun, prdReviewDialog, prdToggleViewed } from './detail';
import { closeOpenSidePicker } from './side-picker';
import { clickOn, comment, conversationEntry, editsOf, listPr, one, openDetail, optionsOf, settle } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { instance } from '../../../../testing/must';
import { fieldsOf } from '../../../common/unknown-values';

let open: Opened | null = null;
afterEach(() => {
  closeOpenSidePicker();
  open?.cleanup();
  open = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const press = (selector: string): Promise<void> => clickOn(one(selector));
const dialogError = (): string | null | undefined => document.querySelector('.gg-dialog-error')?.textContent;

describe('Delete comment', () => {
  const message = comment({ author: 'dev-two' });

  test('deletes the comment through GitHub, takes the dialog away and reads the conversation again', async () => {
    open = openDetail({ render: false, api: { editPullRequest: { ok: true, message: 'Deleted.' }, getPullRequestConversation: { ok: true } } });
    prdDeleteDialog(open.ctx, message);
    await press('.gg-dialog-primary');
    expect(editsOf(open)).toEqual([{ kind: 'comment-delete', type: 'issue', id: 'IC_1' }]);
    expect(document.querySelector('.gg-dialog')).toBeNull();
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Deleted.' });
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
  });

  test('a refusal stays in the dialog, with its words or the default', async () => {
    open = openDetail({ render: false, api: { editPullRequest: { ok: false } } });
    prdDeleteDialog(open.ctx, message);
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('GitHub did not delete it.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'gone already' });
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('gone already');
    expect(document.querySelector('.gg-dialog')).not.toBeNull();
  });
});

describe('Review changes', () => {
  test('sends the text and the kind of review with the pending review of the head, and takes the dialog away', async () => {
    open = openDetail({ render: false, conversation: conversationEntry({}, { pendingReviewId: 'PRR_9' }), api: { editPullRequest: { ok: true, message: 'Reviewed.' } } });
    prdReviewDialog(open.ctx);
    expect(document.querySelector('.gg-dialog h3')?.textContent).toBe('Review #7');
    expect(document.activeElement?.id).toBe('pr-review-body');
    fireEvent.change(one('#pr-review-body'), { target: { value: 'Ship it' } });
    await clickOn(one('input[value="APPROVE"]'));
    await press('.gg-dialog-primary');
    expect(editsOf(open)).toEqual([{ kind: 'review', pullRequestId: 'PR_7', event: 'APPROVE', body: 'Ship it', pendingReviewId: 'PRR_9' }]);
    expect(document.querySelector('.gg-dialog')).toBeNull();
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Reviewed.' });
  });

  test('an empty text sends no body; a refusal is shown, with its words or the default', async () => {
    open = openDetail({ render: false, api: { editPullRequest: { ok: false } } });
    prdReviewDialog(open.ctx);
    await press('.gg-dialog-primary');
    expect(editsOf(open)).toEqual([{ kind: 'review', pullRequestId: 'PR_7', event: 'COMMENT' }]);
    expect(dialogError()).toBe('GitHub did not take the review.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'stale head' });
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('stale head');
  });

  test('with no conversation read the pull request of the list gives the id, and without one it asks to read the conversation', async () => {
    open = openDetail({ render: false, conversation: null });
    prdReviewDialog(open.ctx);
    await press('.gg-dialog-primary');
    expect(editsOf(open)).toEqual([{ kind: 'review', pullRequestId: 'PR_7', event: 'COMMENT' }]);
    closeAll();
    open.ctx.pr = listPr({ id: undefined });
    prdReviewDialog(open.ctx);
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('Read the conversation first: open the Conversation tab.');
  });

  test("one's own pull request cannot be approved or sent back: those choices are off", () => {
    open = openDetail({ render: false, conversation: conversationEntry({}, { mine: true }) });
    prdReviewDialog(open.ctx);
    expect([...document.querySelectorAll<HTMLInputElement>('.pr-review-event input')].map((i) => i.disabled)).toEqual([false, true, true]);
    closeAll();
    open.ctx.d.conversation = null;
    open.ctx.pr = listPr({ viewerDidAuthor: true });
    prdReviewDialog(open.ctx);
    expect([...document.querySelectorAll<HTMLInputElement>('.pr-review-event input')].map((i) => i.disabled)).toEqual([false, true, true]);
  });
});

function closeAll(): void {
  for (const cancel of document.querySelectorAll<HTMLElement>('.gg-dialog-cancel'))
    act(() => {
      cancel.click();
    });
}

describe('Change base', () => {
  const branches = { ok: true, branches: ['main', 'develop', 'feature/widgets', 'release'], defaultBranch: 'release' };

  async function openBase(extra: Record<string, unknown> = {}): Promise<Opened> {
    const o = openDetail({ render: false, api: { getPullRequestBranches: branches, ...extra } });
    prChangeBaseDialog(o.project, o.state, '/work/demo-repo', o.pr);
    await settle();
    return o;
  }

  test('lists the branches (default first, not the head or the base) and asks for them with the remote of the repository', async () => {
    open = openDetail({
      render: false,
      api: { getPullRequestBranches: branches },
      state: (_s, data) => {
        data.remote = 'upstream';
      },
    });
    prChangeBaseDialog(open.project, open.state, '/work/demo-repo', open.pr);
    await settle();
    expect(open.state.dialogOpen).toBe(true);
    expect([...document.querySelectorAll('.pr-base-option')].map((b) => b.getAttribute('data-branch'))).toEqual(['release', 'develop']);
    expect(open.api.getPullRequestBranches).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { remote: 'upstream', query: null });
  });

  test('Choose a branch comes first; Cancel puts the dialog flag back', async () => {
    open = await openBase();
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('Choose a branch.');
    expect(open.api.editPullRequest).not.toHaveBeenCalled();
    await press('.gg-dialog-cancel');
    expect(document.querySelector('.gg-dialog')).toBeNull();
    expect(open.state.dialogOpen).toBe(false);
  });

  test('a refusal stays in the dialog, with its words or the default', async () => {
    open = await openBase({ editPullRequest: { ok: false } });
    await press('.pr-base-option[data-branch="develop"]');
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('GitHub did not change the base.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'base is protected' });
    await press('.gg-dialog-primary');
    expect(dialogError()).toBe('base is protected');
    expect(open.state.dialogOpen).toBe(true);
  });

  test('changing the base drops what was read for the old one (files, the tabs) and reads the list again', async () => {
    open = await openBase({ editPullRequest: { ok: true, message: 'Base is develop now.' } });
    open.data.files.set(`7@${'a'.repeat(40)}`, { files: [] });
    open.data.files.set(`70@${'a'.repeat(40)}`, { files: [] });
    await press('.pr-base-option[data-branch="develop"]');
    await press('.gg-dialog-primary');
    expect(editsOf(open)).toEqual([{ kind: 'base', pullRequestId: 'PR_7', base: 'develop' }]);
    expect(document.querySelector('.gg-dialog')).toBeNull();
    expect(open.state.dialogOpen).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Base is develop now.' });
    expect([...open.data.files.keys()]).toEqual([`70@${'a'.repeat(40)}`]);
    expect(open.data.detail.has(7)).toBe(false);
    expect(open.api.getPullRequests).toHaveBeenCalledTimes(1);
  });
});

describe('the sidebar pickers', () => {
  const head = {
    labels: [{ id: 'L_1', name: 'enhancement', color: '84b6eb' }],
    assignees: [{ id: 'U_1', login: 'dev-one' }],
    reviewers: [
      { kind: 'user', login: 'dev-two', state: 'REQUESTED' },
      { kind: 'team', login: 'org/core', state: 'REQUESTED' },
      { kind: 'team', login: 'org/old', state: 'COMMENTED' },
    ],
  };
  const candidates = (items: Record<string, unknown>[]) => ({ getPullRequestCandidates: { ok: true, items } });

  async function pick(side: string, api: Record<string, unknown>, change: string[], conversation = conversationEntry({}, head)): Promise<Opened> {
    const o = openDetail({ render: false, conversation, api });
    const button = document.createElement('button');
    document.body.appendChild(button);
    prdOpenSidePicker(o.ctx, side, button);
    await settle();
    for (const key of change) await clickOn(one(`input[data-key="${key}"]`));
    await act(async () => {
      closeOpenSidePicker();
      await Promise.resolve();
    });
    await settle();
    return o;
  }

  test("labels: asks for the repository's labels and saves what was added and removed", async () => {
    open = await pick(
      'labels',
      candidates([
        { id: 'L_1', name: 'enhancement' },
        { id: 'L_2', name: 'bug' },
      ]),
      ['L_2', 'L_1'],
    );
    expect(open.api.getPullRequestCandidates).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { kind: 'labels', query: null });
    expect(editsOf(open)).toEqual([{ kind: 'labels', pullRequestId: 'PR_7', add: ['L_2'], remove: ['L_1'] }]);
    expect(open.api.getPullRequests).not.toHaveBeenCalled();
  });

  test('assignees: asks for users and keys the choices by id', async () => {
    open = await pick(
      'assignees',
      candidates([
        { id: 'U_1', login: 'dev-one' },
        { id: 'U_2', login: 'dev-three' },
      ]),
      ['U_2'],
    );
    expect(open.api.getPullRequestCandidates).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { kind: 'users', query: null });
    expect(editsOf(open)).toEqual([{ kind: 'assignees', pullRequestId: 'PR_7', add: ['U_2'], remove: [] }]);
  });

  test('reviewers: keyed by login, teams being asked for are kept, and the list is read again', async () => {
    open = await pick('reviewers', { ...candidates([{ login: 'dev-two' }, { login: 'dev-four' }]), editPullRequest: { ok: true, message: 'Requested.' } }, ['dev-four']);
    expect(editsOf(open)).toEqual([{ kind: 'reviewers', pullRequestId: 'PR_7', users: ['dev-two', 'dev-four'], teams: ['org/core'] }]);
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Requested.' });
    expect(open.api.getPullRequests).toHaveBeenCalledTimes(1);
  });

  test('nothing changed saves nothing; a refusal goes to the notice', async () => {
    open = await pick('labels', candidates([{ id: 'L_1', name: 'enhancement' }]), []);
    expect(open.api.editPullRequest).not.toHaveBeenCalled();
    closeOpenSidePicker();
    open.cleanup();
    open = await pick('labels', { ...candidates([{ id: 'L_2', name: 'bug' }]), editPullRequest: { ok: false } }, ['L_2']);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub did not take the change.' });
    closeOpenSidePicker();
    open.cleanup();
    open = await pick('labels', { ...candidates([{ id: 'L_2', name: 'bug' }]), editPullRequest: { ok: false, error: 'no right' } }, ['L_2']);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'no right' });
  });

  test('a conversation with no lists of its own still opens; one not read yet does not open anything; a second click closes it', async () => {
    open = openDetail({ render: false, conversation: conversationEntry({}, { labels: undefined, assignees: undefined, reviewers: undefined }), api: candidates([]) });
    const button = document.createElement('button');
    document.body.appendChild(button);
    for (const side of ['labels', 'assignees', 'reviewers']) {
      prdOpenSidePicker(open.ctx, side, button);
      await settle();
      expect(document.querySelectorAll('.pr-side-menu')).toHaveLength(1);
      prdOpenSidePicker(open.ctx, side, button);
      expect(document.querySelector('.pr-side-menu')).toBeNull();
    }
    open.ctx.d.conversation = null;
    prdOpenSidePicker(open.ctx, 'labels', button);
    expect(document.querySelector('.pr-side-menu')).toBeNull();
  });

  test('typing in the filter asks for that text', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    open = openDetail({ render: false, conversation: conversationEntry({}, head), api: candidates([]) });
    prdOpenSidePicker(open.ctx, 'labels', document.body.appendChild(document.createElement('button')));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const input = instance(one('.pr-side-search'), HTMLInputElement);
    await act(async () => {
      fireEvent.input(input, { target: { value: 'bug' } });
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(optionsOf(open.api.getPullRequestCandidates)).toEqual([
      { kind: 'labels', query: null },
      { kind: 'labels', query: 'bug' },
    ]);
  });
});

describe('what the Commits and Checks tabs read', () => {
  test("a commit's files: asked once while loading, kept, with the truncation; a failure keeps its words or the default", async () => {
    open = openDetail({ render: false, api: { getPullRequestCommitFiles: { ok: true, files: [{ path: 'a.js' }], truncated: true } } });
    const first = prdLoadCommitFiles(open.ctx, 'abc');
    await prdLoadCommitFiles(open.ctx, 'abc');
    expect(open.d.commitFiles.get('abc')).toEqual({ loading: true });
    await first;
    expect(open.api.getPullRequestCommitFiles).toHaveBeenCalledTimes(1);
    expect(open.api.getPullRequestCommitFiles).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { sha: 'abc' });
    expect(open.d.commitFiles.get('abc')).toEqual({ files: [{ path: 'a.js' }], truncated: true });
    open.api.getPullRequestCommitFiles.mockResolvedValueOnce({ ok: true });
    await prdLoadCommitFiles(open.ctx, 'def');
    expect(open.d.commitFiles.get('def')).toEqual({ files: [], truncated: false });
    open.api.getPullRequestCommitFiles.mockResolvedValueOnce({ ok: false });
    await prdLoadCommitFiles(open.ctx, 'ghi');
    expect(open.d.commitFiles.get('ghi')).toEqual({ error: "The commit's files could not be read." });
    open.api.getPullRequestCommitFiles.mockResolvedValueOnce({ ok: false, error: 'HTTP 500' });
    await prdLoadCommitFiles(open.ctx, 'jkl');
    expect(open.d.commitFiles.get('jkl')).toEqual({ error: 'HTTP 500' });
  });

  test("a commit's files read for what was replaced meanwhile are dropped", async () => {
    open = openDetail({ render: false, api: { getPullRequestCommitFiles: { ok: true, files: [] } } });
    const pending = prdLoadCommitFiles(open.ctx, 'abc');
    open.d.commitFiles.delete('abc');
    await pending;
    expect(open.d.commitFiles.has('abc')).toBe(false);
  });

  test("a job's log: its text and truncation, the default words of a failure, and nothing for a log asked for again", async () => {
    open = openDetail({ render: false, api: { getPullRequestJobLog: { ok: true, text: 'line 1', truncated: true } } });
    await prdLoadLog(open.ctx, 501);
    expect(open.api.getPullRequestJobLog).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { jobId: 501 });
    expect(open.d.logs.get(501)).toEqual({ text: 'line 1', truncated: true });
    open.api.getPullRequestJobLog.mockResolvedValueOnce({ ok: true });
    await prdLoadLog(open.ctx, 502);
    expect(open.d.logs.get(502)).toEqual({ text: '', truncated: false });
    open.api.getPullRequestJobLog.mockResolvedValueOnce({ ok: false });
    await prdLoadLog(open.ctx, 503);
    expect(open.d.logs.get(503)).toEqual({ error: 'The log could not be read.' });
    open.api.getPullRequestJobLog.mockResolvedValueOnce({ ok: false, error: 'expired' });
    await prdLoadLog(open.ctx, 504);
    expect(open.d.logs.get(504)).toEqual({ error: 'expired' });
    const pending = prdLoadLog(open.ctx, 505);
    open.d.logs.set(505, { text: 'newer' });
    await pending;
    expect(open.d.logs.get(505)).toEqual({ text: 'newer' });
  });

  test('a re-run that GitHub took is said, and the checks are read again 3 seconds later; a refusal is said and is false', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    open = openDetail({ render: false, checks: null, api: { editPullRequest: { ok: true, message: 'Started.' }, getPullRequestChecks: { ok: true, checks: [] } } });
    expect(await prdRerun(open.ctx, { kind: 'rerun', runId: 900 })).toBe(true);
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Started.' });
    expect(open.api.getPullRequestChecks).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(open.api.getPullRequestChecks).toHaveBeenCalledTimes(1);
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    expect(await prdRerun(open.ctx, { kind: 'rerun' })).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub did not start it again.' });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'too old' });
    expect(await prdRerun(open.ctx, { kind: 'rerun' })).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'too old' });
  });
});

describe('Viewed boxes', () => {
  test('a viewed file shows at once, closes its diff, and is asked of GitHub; unviewed does the reverse', async () => {
    open = openDetail({ render: false, viewed: { map: { 'b.js': 'VIEWED' }, loadedAt: 1 } });
    const paths = new Set(['a.js', 'b.js']);
    const pending = prdToggleViewed(open.ctx, { path: 'a.js' }, true, paths);
    expect(open.d.viewed?.map).toEqual({ 'b.js': 'VIEWED', 'a.js': 'VIEWED' });
    expect([...paths]).toEqual(['b.js']);
    await pending;
    await prdToggleViewed(open.ctx, { path: 'b.js' }, false);
    expect(open.d.viewed?.map).toEqual({ 'a.js': 'VIEWED' });
    await prdToggleViewed(open.ctx, { path: 'c.js' }, true, null);
    expect(editsOf(open)).toEqual([
      { kind: 'viewed', pullRequestId: 'PR_7', path: 'a.js' },
      { kind: 'unviewed', pullRequestId: 'PR_7', path: 'b.js' },
      { kind: 'viewed', pullRequestId: 'PR_7', path: 'c.js' },
    ]);
  });

  test('with no map read yet one is made; a refusal puts back what was there, or nothing, and says why', async () => {
    open = openDetail({ render: false, viewed: null, api: { editPullRequest: { ok: false } } });
    fieldsOf(open.d).viewed = null;
    await prdToggleViewed(open.ctx, { path: 'a.js' }, true);
    expect(open.d.viewed?.map).toEqual({});
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub did not take it.' });
    open.d.viewed = { map: { 'a.js': 'DISMISSED' } };
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'no' });
    await prdToggleViewed(open.ctx, { path: 'a.js' }, false);
    expect(open.d.viewed.map).toEqual({ 'a.js': 'DISMISSED' });
    expect(open.state.notice).toEqual({ kind: 'error', text: 'no' });
  });
});
