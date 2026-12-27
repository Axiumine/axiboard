// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// detail.tsx, what the conversation does: the props of every editor (composer, reply, edit), the "…"
// menu of a message, a change from a button, a reaction, and the rest of the timeline.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prdCloseEditor, prdEditorProps, prdFocusEditor, prdLoadMoreTimeline, prdMessageMenuItems, prdSimpleChange, prdToggleReaction } from './detail';
import type { DetailCtx } from './detail';
import type { PrMessage } from './conversation';
import { pageDeps } from './page-deps';
import { comment, conversationEntry, editsOf, one, openDetail, settle, thread } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { instance } from '../../../../testing/must';
import { fieldsOf } from '../../../common/unknown-values';

let open: Opened | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
  vi.restoreAllMocks();
});

const msg = (extra: Record<string, unknown> = {}): PrMessage => comment(extra);
type Ui = { setError: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> };
const ui = (): Ui => ({ setError: vi.fn(), clear: vi.fn() });
type Action = (act: string, text: string, ui: Ui) => Promise<void>;
const action = (props: ReturnType<typeof prdEditorProps>): Action => unchecked<Action>(props.onAction);

describe('the composer', () => {
  test('previews the text through GitHub, and keeps the drafts of the repository', async () => {
    open = openDetail({ render: false, api: { renderPullRequestMarkdown: { ok: true, html: '<p>hi</p>' } } });
    const props = prdEditorProps(open.ctx, 'composer:7');
    expect(props.drafts).toBe(open.data.drafts);
    expect(await props.preview?.('hi')).toEqual({ ok: true, html: '<p>hi</p>' });
    expect(open.api.renderPullRequestMarkdown).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { text: 'hi' });
  });

  test('Comment asks for text, says what GitHub refused, and on success clears the editor and reads the conversation again', async () => {
    open = openDetail({ render: false, api: { getPullRequestConversation: { ok: true, pr: { id: 'PR_7' } } } });
    const run = action(prdEditorProps(open.ctx, 'composer:7'));
    const empty = ui();
    await run('comment', '  ', empty);
    expect(empty.setError).toHaveBeenCalledWith('Write a comment first.');
    expect(open.api.editPullRequest).not.toHaveBeenCalled();
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    const refused = ui();
    await run('comment', 'text', refused);
    expect(refused.setError).toHaveBeenCalledWith('GitHub did not take the comment.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'locked' });
    const locked = ui();
    await run('comment', 'text', locked);
    expect(locked.setError).toHaveBeenCalledWith('locked');
    open.data.drafts.set('composer:7', 'text');
    const done = ui();
    await run('comment', 'text', done);
    expect(done.clear).toHaveBeenCalled();
    expect(open.data.drafts.has('composer:7')).toBe(false);
    expect(editsOf(open).at(-1)).toEqual({ kind: 'comment', pullRequestId: 'PR_7', body: 'text' });
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
  });

  test('Close with no text asks to confirm; with text it comments first and then closes', async () => {
    open = openDetail({ render: false });
    const run = action(prdEditorProps(open.ctx, 'composer:7'));
    await run('close', '', ui());
    expect(open.api.runPullRequestAction).not.toHaveBeenCalled();
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'locked' });
    const stopped = ui();
    await run('close', 'bye', stopped);
    expect(stopped.setError).toHaveBeenCalledWith('locked');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    const stopped2 = ui();
    await run('close', 'bye', stopped2);
    expect(stopped2.setError).toHaveBeenCalledWith('GitHub did not take the comment.');
    open.api.runPullRequestAction.mockResolvedValueOnce({ ok: false });
    const refused = ui();
    await run('close', 'bye', refused);
    expect(refused.setError).toHaveBeenCalledWith('GitHub did not do it.');
    open.api.runPullRequestAction.mockResolvedValueOnce({ ok: false, error: 'checks running' });
    const refused2 = ui();
    await run('close', 'bye', refused2);
    expect(refused2.setError).toHaveBeenCalledWith('checks running');
    open.data.drafts.set('composer:7', 'bye');
    open.api.runPullRequestAction.mockResolvedValueOnce({ ok: true, message: 'Closed it.' });
    await run('close', 'bye', ui());
    expect(open.data.drafts.has('composer:7')).toBe(false);
    expect(open.api.runPullRequestAction).toHaveBeenLastCalledWith(open.project.id, '/work/demo-repo', { number: 7, action: 'close' });
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Closed it.' });
  });

  test("Reopen needs no text; the answer's own words are shown when GitHub refuses", async () => {
    open = openDetail({ render: false });
    const run = action(prdEditorProps(open.ctx, 'composer:7'));
    open.api.runPullRequestAction.mockResolvedValueOnce({ ok: false, error: 'merge conflict' });
    const refused = ui();
    await run('reopen', '', refused);
    expect(refused.setError).toHaveBeenCalledWith('merge conflict');
    await run('reopen', '', ui());
    expect(open.api.editPullRequest).not.toHaveBeenCalled();
    expect(open.api.runPullRequestAction).toHaveBeenLastCalledWith(open.project.id, '/work/demo-repo', { number: 7, action: 'reopen' });
  });

  test('with no conversation read the pull request id is missing from the comment', async () => {
    open = openDetail({ render: false, conversation: null });
    await action(prdEditorProps(open.ctx, 'composer:7'))('comment', 'x', ui());
    expect(editsOf(open)).toEqual([{ kind: 'comment', pullRequestId: undefined, body: 'x' }]);
  });
});

describe('a reply and an edit', () => {
  test('a reply asks for text, shows what was refused, and on success closes its editor', async () => {
    open = openDetail({ render: false });
    const props = prdEditorProps(open.ctx, 'reply:PRRT_1');
    expect(props.focus).toBe(false);
    const run = action(props);
    const empty = ui();
    await run('reply', '', empty);
    expect(empty.setError).toHaveBeenCalledWith('Write a reply first.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    const refused = ui();
    await run('reply', 'text', refused);
    expect(refused.setError).toHaveBeenCalledWith('GitHub did not take the reply.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'resolved' });
    const resolved = ui();
    await run('reply', 'text', resolved);
    expect(resolved.setError).toHaveBeenCalledWith('resolved');
    open.d.editors.add('reply:PRRT_1');
    open.data.drafts.set('reply:PRRT_1', 'text');
    await run('reply', 'text', ui());
    expect(open.d.editors.has('reply:PRRT_1')).toBe(false);
    expect(open.data.drafts.has('reply:PRRT_1')).toBe(false);
    expect(editsOf(open).at(-1)).toEqual({ kind: 'thread-reply', threadId: 'PRRT_1', body: 'text' });
  });

  test('Cancel takes the editor away and paints the pull request again', () => {
    open = openDetail({ render: false });
    open.d.editors.add('reply:PRRT_1');
    open.data.drafts.set('reply:PRRT_1', 'draft');
    const before = open.d.paint;
    prdEditorProps(open.ctx, 'reply:PRRT_1').onCancel?.();
    expect(open.d.editors.has('reply:PRRT_1')).toBe(false);
    expect(open.data.drafts.has('reply:PRRT_1')).toBe(false);
    expect(open.d.paint).toBe(before + 1);
  });

  test('the edit of the description, of a comment and of a review comment change what GitHub holds, and report a refusal', async () => {
    open = openDetail({ render: false });
    const description = action(prdEditorProps(open.ctx, 'edit:description', msg({ kind: 'description', id: 'PR_7' })));
    const refused = ui();
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    await description('save', 'new body', refused);
    expect(refused.setError).toHaveBeenCalledWith('GitHub did not take the change.');
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'too long' });
    const long = ui();
    await description('save', 'new body', long);
    expect(long.setError).toHaveBeenCalledWith('too long');
    await description('save', 'new body', ui());
    await action(prdEditorProps(open.ctx, 'edit:IC_1', msg()))('save', 'edited', ui());
    await action(prdEditorProps(open.ctx, 'edit:PRRC_1', msg({ kind: 'review-comment', id: 'PRRC_1' })))('save', 'again', ui());
    expect(editsOf(open).slice(-3)).toEqual([
      { kind: 'body', pullRequestId: 'PR_7', body: 'new body' },
      { kind: 'comment-edit', type: 'issue', id: 'IC_1', body: 'edited' },
      { kind: 'comment-edit', type: 'review-comment', id: 'PRRC_1', body: 'again' },
    ]);
    await settle();
    expect(open.api.getPullRequests).not.toHaveBeenCalled();
    expect(open.d.editors.size).toBe(0);
  });

  test('a key that is no composer or reply and has no message has nothing to give', () => {
    open = openDetail({ render: false });
    expect(prdEditorProps(open.ctx, 'edit:IC_1')).toEqual({});
  });

  test('closing an editor forgets its draft', () => {
    open = openDetail({ render: false });
    open.d.editors.add('k');
    open.data.drafts.set('k', 'x');
    prdCloseEditor(open.ctx, 'k');
    expect(open.d.editors.has('k')).toBe(false);
    expect(open.data.drafts.has('k')).toBe(false);
  });

  test('focusing an editor puts the cursor at the end of its text; with no such editor nothing happens', () => {
    open = openDetail({ render: false });
    open.detail.innerHTML = '<div class="pr-editor" data-editor="other"><textarea>no</textarea></div><div class="pr-editor" data-editor="composer:7"><textarea>hello</textarea></div>';
    prdFocusEditor(open.ctx, 'composer:7');
    const area = instance(one('[data-editor="composer:7"] textarea'), HTMLTextAreaElement);
    expect(document.activeElement).toBe(area);
    expect(area.selectionStart).toBe(5);
    prdFocusEditor(open.ctx, 'missing');
    expect(document.activeElement).toBe(area);
    open.body.remove();
    prdFocusEditor(open.ctx, 'composer:7');
  });
});

describe('the menu of a message', () => {
  const labels = (items: Record<string, unknown>[]) => items.map((item) => (item.sep ? '-' : item.label));
  const click = (items: Record<string, unknown>[], label: string) => unchecked<() => unknown>(items.find((item) => item.label === label)?.onClick)();

  test('a comment one can change has every entry, with the danger one after a separator', () => {
    open = openDetail({ render: false });
    const items = prdMessageMenuItems(open.ctx, msg());
    expect(labels(items)).toEqual(['Copy link', 'Quote reply', 'Edit', 'Hide', 'Open on GitHub', '-', 'Delete…']);
    expect(items.find((item) => item.label === 'Delete…')?.danger).toBe(true);
    expect(unchecked<{ label: string }[]>(items.find((item) => item.label === 'Hide')?.submenu).map((i) => i.label)).toEqual(['Outdated', 'Resolved', 'Duplicate', 'Off-topic', 'Spam', 'Abuse']);
  });

  test("the description has Edit description, never Hide or Delete, and its link is the pull request's", () => {
    open = openDetail({ render: false });
    const items = prdMessageMenuItems(open.ctx, msg({ kind: 'description', id: 'PR_7', url: undefined }));
    expect(labels(items)).toEqual(['Copy link', 'Quote reply', 'Edit description', 'Open on GitHub']);
    click(items, 'Copy link');
    expect(open.api.writeClipboard).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7');
    click(items, 'Open on GitHub');
    expect(open.api.openExternal).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7');
  });

  test("the description falls back to the list's url when the conversation has none", () => {
    open = openDetail({ render: false, conversation: conversationEntry({}, { url: undefined }) });
    const items = prdMessageMenuItems(open.ctx, msg({ kind: 'description', url: undefined }));
    click(items, 'Copy link');
    expect(open.api.writeClipboard).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7');
  });

  test('a review has no Hide, a message with nothing allowed and no link has only Quote reply, a hidden comment offers Unhide', () => {
    open = openDetail({ render: false });
    expect(labels(prdMessageMenuItems(open.ctx, msg({ kind: 'review' })))).toEqual(['Copy link', 'Quote reply', 'Edit', 'Open on GitHub']);
    expect(labels(prdMessageMenuItems(open.ctx, msg({ can: undefined, url: undefined })))).toEqual(['Quote reply']);
    expect(labels(prdMessageMenuItems(open.ctx, msg({ minimized: 'SPAM', can: { minimize: true } })))).toEqual(['Copy link', 'Quote reply', 'Unhide', 'Open on GitHub']);
    expect(labels(prdMessageMenuItems(open.ctx, msg({ id: null, can: { minimize: true, delete: true } })))).toEqual(['Copy link', 'Quote reply', 'Open on GitHub']);
    expect(labels(prdMessageMenuItems(open.ctx, msg({ kind: 'review', can: { delete: true } })))).toEqual(['Copy link', 'Quote reply', 'Open on GitHub']);
  });

  test("Copy link and Open on GitHub use the page's api; a window without one does nothing", () => {
    open = openDetail({ render: false });
    const items = prdMessageMenuItems(open.ctx, msg());
    click(items, 'Copy link');
    click(items, 'Open on GitHub');
    expect(open.api.writeClipboard).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7#issuecomment-1');
    expect(open.api.openExternal).toHaveBeenCalledWith('https://github.com/acme/widgets/pull/7#issuecomment-1');
    unchecked<{ api?: unknown }>(window).api = undefined;
    expect(() => {
      click(items, 'Copy link');
      click(items, 'Open on GitHub');
    }).not.toThrow();
  });

  test("Quote reply quotes into the composer (after what is there), or into the reply of the comment's thread when it takes one", () => {
    open = openDetail({ render: false, conversation: conversationEntry({ threads: [thread(), thread({ id: 'PRRT_2', can: { reply: false }, comments: [comment({ id: 'PRRC_2', kind: 'review-comment' })] })] }) });
    click(prdMessageMenuItems(open.ctx, msg({ body: 'first' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toBe('> first\n\n');
    click(prdMessageMenuItems(open.ctx, msg({ body: 'second' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toBe('> first\n\n> second\n\n');
    open.data.drafts.set('composer:7', 'plain');
    click(prdMessageMenuItems(open.ctx, msg({ body: 'fourth' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toBe('plain\n\n> fourth\n\n');
    open.data.drafts.set('composer:7', 'ends\n');
    click(prdMessageMenuItems(open.ctx, msg({ body: 'third' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toBe('ends\n> third\n\n');
    expect(open.d.editors.size).toBe(0);
    click(prdMessageMenuItems(open.ctx, msg({ kind: 'review-comment', id: 'PRRC_1', body: 'rename' })), 'Quote reply');
    expect(open.data.drafts.get('reply:PRRT_1')).toBe('> rename\n\n');
    expect(open.d.editors.has('reply:PRRT_1')).toBe(true);
    click(prdMessageMenuItems(open.ctx, msg({ kind: 'review-comment', id: 'PRRC_2', body: 'no reply' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toContain('> no reply');
    click(prdMessageMenuItems(open.ctx, msg({ kind: 'review-comment', id: 'PRRC_9', body: 'orphan' })), 'Quote reply');
    expect(open.data.drafts.get('composer:7')).toContain('> orphan');
  });

  test("Edit opens the message's editor with its text, keeping a draft that is there", () => {
    open = openDetail({ render: false });
    click(prdMessageMenuItems(open.ctx, msg()), 'Edit');
    expect([...open.d.editors]).toEqual(['edit:IC_1']);
    expect(open.data.drafts.get('edit:IC_1')).toBe('Looks good');
    open.data.drafts.set('edit:IC_1', 'my draft');
    click(prdMessageMenuItems(open.ctx, msg()), 'Edit');
    expect(open.data.drafts.get('edit:IC_1')).toBe('my draft');
    click(prdMessageMenuItems(open.ctx, msg({ kind: 'description', id: 'PR_7', body: null })), 'Edit description');
    expect(open.data.drafts.get('edit:description')).toBe('');
  });

  test('Hide (with its reason) and Unhide change the comment through GitHub', async () => {
    open = openDetail({ render: false });
    const items = prdMessageMenuItems(open.ctx, msg());
    const reasons = unchecked<{ label: string; onClick(): unknown }[]>(items.find((item) => item.label === 'Hide')?.submenu);
    await reasons[3]?.onClick();
    click(prdMessageMenuItems(open.ctx, msg({ minimized: 'SPAM' })), 'Unhide');
    await settle();
    expect(editsOf(open)).toEqual([
      { kind: 'comment-hide', id: 'IC_1', reason: 'OFF_TOPIC' },
      { kind: 'comment-unhide', id: 'IC_1' },
    ]);
  });

  test('Delete… opens the dialog of that comment', () => {
    open = openDetail({ render: false });
    click(prdMessageMenuItems(open.ctx, msg()), 'Delete…');
    expect(document.querySelector('.gg-dialog h3')?.textContent).toBe('Delete comment');
    expect(document.querySelector('.gg-dialog-hint b')?.textContent).toBe('dev-two');
    act(() => {
      fireEvent.click(one('.gg-dialog-cancel'));
    });
    expect(document.querySelector('.gg-dialog')).toBeNull();
  });

  test("without the page's icons the entries have none", () => {
    open = openDetail({ render: false });
    pageDeps.PICONS = () => unchecked(undefined);
    const items = prdMessageMenuItems(open.ctx, msg());
    expect(items.filter((item) => !item.sep).map((item) => item.icon)).toEqual(['', '', '', '', '', '']);
  });
});

describe('a change from a button and a reaction', () => {
  test('a change that GitHub took paints again with its notice; one it refused goes to the notice, with its words or the default', async () => {
    open = openDetail({ render: false });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: true, message: 'Resolved.' });
    expect(await prdSimpleChange(open.ctx, { kind: 'resolve', threadId: 't' })).toBe(true);
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Resolved.' });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: true });
    expect(await prdSimpleChange(open.ctx, { kind: 'update-branch' }, { tabs: [], list: true })).toBe(true);
    expect(open.api.getPullRequests).toHaveBeenCalledTimes(1);
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    expect(await prdSimpleChange(open.ctx, { kind: 'x' })).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub did not do it.' });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'not allowed' });
    expect(await prdSimpleChange(open.ctx, { kind: 'x' })).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'not allowed' });
  });

  const react = (ctx: DetailCtx, message: PrMessage, content = 'THUMBS_UP') => prdToggleReaction(ctx, message, content);

  test("a reaction is shown at once: yours comes off, someone else's gets yours, a new one is added; the last one goes", async () => {
    open = openDetail({ render: false });
    const message = msg({
      reactions: [
        { content: 'THUMBS_UP', count: 2, mine: true },
        { content: 'HEART', count: 1, mine: false },
        { content: 'EYES', count: 1, mine: true },
      ],
    });
    const off = react(open.ctx, message);
    expect(message.reactions?.[0]).toEqual({ content: 'THUMBS_UP', count: 1, mine: false });
    await off;
    const on = react(open.ctx, message, 'HEART');
    expect(message.reactions?.[1]).toEqual({ content: 'HEART', count: 2, mine: true });
    await on;
    const added = react(open.ctx, message, 'ROCKET');
    expect(message.reactions?.at(-1)).toEqual({ content: 'ROCKET', count: 1, mine: true });
    await added;
    const last = react(open.ctx, message, 'EYES');
    expect(message.reactions?.map((r) => r.content)).toEqual(['THUMBS_UP', 'HEART', 'ROCKET']);
    await last;
    expect(editsOf(open)).toEqual([
      { kind: 'unreact', subjectId: 'IC_1', content: 'THUMBS_UP' },
      { kind: 'react', subjectId: 'IC_1', content: 'HEART' },
      { kind: 'react', subjectId: 'IC_1', content: 'ROCKET' },
      { kind: 'unreact', subjectId: 'IC_1', content: 'EYES' },
    ]);
    expect(open.d.busy.size).toBe(0);
  });

  test('a message with no reactions yet gets a list; one that cannot be reacted to, or is busy, is left alone', async () => {
    open = openDetail({ render: false });
    const message = msg({ reactions: undefined });
    await react(open.ctx, message);
    expect(message.reactions).toEqual([{ content: 'THUMBS_UP', count: 1, mine: true }]);
    await react(open.ctx, msg({ can: { react: false } }));
    await react(open.ctx, msg({ can: undefined }));
    open.d.busy.add('react:IC_1:HEART');
    await react(open.ctx, msg(), 'HEART');
    expect(editsOf(open)).toHaveLength(1);
  });

  test('a refused reaction is taken back, and the notice says why', async () => {
    open = openDetail({ render: false });
    const message = msg({ reactions: [{ content: 'THUMBS_UP', count: 1, mine: false }] });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false });
    await react(open.ctx, message);
    expect(message.reactions).toEqual([{ content: 'THUMBS_UP', count: 1, mine: false }]);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub did not take the reaction.' });
    open.api.editPullRequest.mockResolvedValueOnce({ ok: false, error: 'rate limited' });
    await react(open.ctx, message);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'rate limited' });
  });
});

describe('the rest of the timeline', () => {
  const page = { ok: true, timeline: { items: [{ kind: 'comment', id: 'IC_9' }], hasNextPage: true, endCursor: 'c2' } };

  test('asks for the page after the cursor and appends it', async () => {
    open = openDetail({ render: false, conversation: conversationEntry({ hasNextPage: true, endCursor: 'c1' }), api: { getPullRequestConversation: page } });
    const pending = prdLoadMoreTimeline(open.ctx);
    expect(open.d.conversation?.loadingMore).toBe(true);
    await pending;
    expect(open.api.getPullRequestConversation).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { number: 7, after: 'c1' });
    expect(open.d.conversation).toMatchObject({ loadingMore: false, hasNextPage: true, endCursor: 'c2' });
    expect(open.d.conversation?.items?.map((item) => item.id)).toEqual(['IC_1', 'IC_9']);
  });

  test('an answer with no timeline ends the list; a conversation with no items yet starts one', async () => {
    open = openDetail({ render: false, conversation: conversationEntry({ hasNextPage: true, items: undefined }), api: { getPullRequestConversation: { ok: true } } });
    await prdLoadMoreTimeline(open.ctx);
    expect(open.d.conversation).toMatchObject({ items: [], hasNextPage: false, endCursor: null });
  });

  test('a failure goes to the notice and the button is back', async () => {
    open = openDetail({ render: false, conversation: conversationEntry({ hasNextPage: true }), api: { getPullRequestConversation: { ok: false } } });
    await prdLoadMoreTimeline(open.ctx);
    expect(open.d.conversation?.loadingMore).toBe(false);
    expect(open.state.notice).toEqual({ kind: 'error', text: 'GitHub could not be read.' });
  });

  test('nothing is asked with no conversation, one loading more, or no next page; a replaced conversation is left as it is', async () => {
    open = openDetail({ render: false, conversation: null });
    await prdLoadMoreTimeline(open.ctx);
    fieldsOf(open.d).conversation = conversationEntry({ hasNextPage: true, loadingMore: true });
    await prdLoadMoreTimeline(open.ctx);
    fieldsOf(open.d).conversation = conversationEntry({ hasNextPage: false });
    await prdLoadMoreTimeline(open.ctx);
    expect(open.api.getPullRequestConversation).not.toHaveBeenCalled();
    const first = conversationEntry({ hasNextPage: true });
    fieldsOf(open.d).conversation = first;
    const pending = prdLoadMoreTimeline(open.ctx);
    const replaced = conversationEntry();
    fieldsOf(open.d).conversation = replaced;
    await pending;
    expect(open.d.conversation).toBe(replaced);
    expect(first.loadingMore).toBe(true);
  });
});
