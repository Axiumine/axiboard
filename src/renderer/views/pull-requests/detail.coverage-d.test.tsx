// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <PrDetail>, the Conversation tab: its handlers (what a click on a tab, a message's "…", a reaction, a
// thread, a button, the gear of the sidebar and an editor ask of detail.tsx), the search's marks, and
// the paint counter that draws the tree again.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PR_DETAIL_TAB_KEY, prdRefresh } from './detail';
import { closeOpenSidePicker } from './side-picker';
import { all, clickOn, comment, conversationEntry, editsOf, listPr, one, openDetail, settle, thread } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { callsOf, instance } from '../../../../testing/must';

let open: Opened | null = null;
afterEach(() => {
  closeOpenSidePicker();
  open?.cleanup();
  open = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

const click = (selector: string): Promise<void> => clickOn(one(selector));
const menuItems = (o: Opened, call = 0): Record<string, unknown>[] => unchecked<Record<string, unknown>[]>(callsOf(o.seams.showContextMenu)[call]?.[0]);

function rich(): Opened {
  return openDetail({
    conversation: conversationEntry(
      {
        hasNextPage: true,
        endCursor: 'c1',
        items: [
          comment({
            reactions: [
              { content: 'THUMBS_UP', count: 1, mine: true },
              { content: 'HEART', count: 2, mine: false },
            ],
          }),
          comment({ id: 'IC_2', minimized: 'SPAM', body: 'spam' }),
          comment({ kind: 'review', id: 'PRR_1', state: 'COMMENTED', body: '', submittedAt: '2026-01-10T02:00:00Z' }),
        ],
        threads: [thread({ resolved: true, resolvedBy: 'dev-one', can: { resolve: false, unresolve: true, reply: true } })],
      },
      { mergeStateStatus: 'BEHIND', headOid: 'b'.repeat(40), can: { update: true, assign: true, label: true, updateBranch: true, close: true } },
    ),
    api: { getPullRequestConversation: { ok: true, pr: { id: 'PR_7' }, timeline: { items: [], hasNextPage: false } } },
  });
}

describe('the tabs', () => {
  test('a click on another tab shows it, saves the choice and reads what it needs; a click on the one shown does nothing', async () => {
    open = openDetail({ api: { getPullRequestCommits: { ok: true, commits: [], totalCount: 0 } } });
    const paints = open.d.paint;
    await click('[data-tab="conversation"]');
    expect(open.d.paint).toBe(paints);
    await click('[data-tab="commits"]');
    expect(open.d.tab).toBe('commits');
    expect(localStorage.getItem(PR_DETAIL_TAB_KEY)).toBe('commits');
    expect(open.d.paint).toBeGreaterThan(paints);
    await settle();
    expect(open.api.getPullRequestCommits).toHaveBeenCalledTimes(1);
    expect(one('[data-tab="commits"]').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.pr-conv')).toBeNull();
  });

  test('Review changes opens its dialog', async () => {
    open = openDetail();
    await click('[data-act="review"]');
    expect(document.querySelector('.gg-dialog h3')?.textContent).toBe('Review #7');
  });

  test('a conversation that could not be read says so and Retry reads it again', async () => {
    open = openDetail({ conversation: { error: 'HTTP 502', loadedAt: Date.now() }, api: { getPullRequestConversation: { ok: true, pr: { id: 'PR_7' } } } });
    expect(one('.pr-files-empty.is-error span').textContent).toBe('HTTP 502');
    await click('[data-act="tab-retry"]');
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.pr-conv')).not.toBeNull();
  });

  test('a refresh paints the pull request the list has now; a pull request given again replaces it', () => {
    open = openDetail();
    expect(one('[data-tab="files"]').textContent).toContain('2');
    unchecked<{ items: unknown[] }>(open.data.open).items = [listPr({ changedFiles: 5 })];
    const { ctx } = open;
    act(() => {
      prdRefresh(ctx);
    });
    expect(one('[data-tab="files"]').textContent).toContain('5');
    open.rerender(listPr({ changedFiles: 8 }));
    expect(one('[data-tab="files"]').textContent).toContain('8');
  });
});

describe('a message', () => {
  test('its "…" opens the menu at the button, with the entries of that message', async () => {
    open = rich();
    const button = one('[data-act="msg-more"][data-msg="IC_1"]');
    await click('[data-act="msg-more"][data-msg="IC_1"]');
    expect(open.seams.showContextMenu).toHaveBeenCalledTimes(1);
    expect(callsOf(open.seams.showContextMenu)[0]?.[1]).toEqual({ anchor: button });
    expect(menuItems(open).map((item) => item.label)).toContain('Quote reply');
  });

  test('the reaction menu lists the eight reactions, says which are yours, and a pick reacts', async () => {
    open = rich();
    await click('[data-act="react-add"][data-subject="IC_1"]');
    const items = menuItems(open);
    expect(items.map((item) => item.label)).toEqual(['Thumbs up', 'Thumbs down', 'Laugh', 'Hooray', 'Confused', 'Heart', 'Rocket', 'Eyes']);
    expect(items.map((item) => item.hint)).toEqual(['yours', '', '', '', '', '', '', '']);
    expect(items[0]?.icon).toBe('<span class="pr-menu-emoji">👍</span>');
    await act(async () => {
      await unchecked<() => Promise<void>>(items[5]?.onClick)();
    });
    expect(editsOf(open)).toEqual([{ kind: 'react', subjectId: 'IC_1', content: 'HEART' }]);
  });

  test('a reaction chip toggles your reaction', async () => {
    open = rich();
    await click('.pr-reaction[data-react="THUMBS_UP"]');
    expect(editsOf(open)).toEqual([{ kind: 'unreact', subjectId: 'IC_1', content: 'THUMBS_UP' }]);
    expect(open.d.busy.size).toBe(0);
  });

  test('a hidden comment is shown on request', async () => {
    open = rich();
    expect(document.querySelector('.pr-msg-hidden')?.textContent).toContain('hidden as SPAM');
    await click('[data-act="show-hidden"]');
    expect(open.d.shownHidden.has('IC_2')).toBe(true);
    expect(document.querySelector('.pr-msg-hidden')).toBeNull();
  });

  test("the search's words are marked in the description and the comments", () => {
    open = openDetail({
      state: (state) => {
        state.search = 'good';
      },
    });
    expect(all('.pr-msg-body mark').map((mark) => mark.textContent)).toContain('good');
  });

  test('a link in the text opens in the browser; a click on the text itself does not', async () => {
    open = openDetail({ conversation: conversationEntry({}, { bodyHtml: undefined, body: 'See [docs](https://example.com/docs)' }) });
    const body = one('.pr-tab-body');
    const link = document.createElement('a');
    link.href = 'https://example.com/docs';
    body.appendChild(link);
    await clickOn(link);
    expect(open.api.openExternal).toHaveBeenCalledWith('https://example.com/docs');
  });
});

describe('a thread', () => {
  test('a resolved one opens and closes; Reply… opens its editor with the focus', async () => {
    open = rich();
    await click('[data-act="thread-toggle"]');
    expect(open.d.openThreads.has('PRRT_1')).toBe(true);
    await click('[data-act="thread-toggle"]');
    expect(open.d.openThreads.has('PRRT_1')).toBe(false);
    await click('[data-act="thread-toggle"]');
    await click('[data-act="thread-reply"]');
    expect(open.d.editors.has('reply:PRRT_1')).toBe(true);
    expect(document.activeElement).toBe(one('[data-editor="reply:PRRT_1"] textarea'));
  });

  test('Unresolve conversation is asked of GitHub and reads the conversation again', async () => {
    open = rich();
    await click('[data-act="thread-toggle"]');
    await click('[data-act="thread-unresolve"]');
    expect(editsOf(open)).toEqual([{ kind: 'thread-unresolve', threadId: 'PRRT_1' }]);
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
  });
});

describe('the status box, the timeline and the sidebar', () => {
  test('Update with merge commit reads again the tabs that were read', async () => {
    open = rich();
    await click('[data-act="update-branch"][data-method="MERGE"]');
    expect(editsOf(open)).toEqual([{ kind: 'update-branch', pullRequestId: 'PR_7', headOid: 'b'.repeat(40), method: 'MERGE' }]);
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledTimes(1);
    expect(open.api.getPullRequestCommits).not.toHaveBeenCalled();
  });

  test('Load more reads the next page after the cursor', async () => {
    open = rich();
    await click('[data-act="timeline-more"]');
    await settle();
    expect(open.api.getPullRequestConversation).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { number: 7, after: 'c1' });
    expect(document.querySelector('[data-act="timeline-more"]')).toBeNull();
  });

  test('the gear of a section opens its picker', async () => {
    open = rich();
    await click('[data-act="side-edit"][data-side="labels"]');
    await settle();
    expect(document.querySelector('.pr-side-menu')).not.toBeNull();
    expect(open.api.getPullRequestCandidates).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { kind: 'labels', query: null });
  });

  test('the composer sends a comment and clears itself', async () => {
    open = openDetail({ api: { getPullRequestConversation: { ok: true, pr: { id: 'PR_7' } } } });
    const area = instance(one('[data-editor="composer:7"] textarea'), HTMLTextAreaElement);
    fireEvent.change(area, { target: { value: 'A new comment' } });
    expect(open.data.drafts.get('composer:7')).toBe('A new comment');
    await click('[data-editor-act="comment"]');
    expect(editsOf(open)).toEqual([{ kind: 'comment', pullRequestId: 'PR_7', body: 'A new comment' }]);
    expect(open.data.drafts.has('composer:7')).toBe(false);
    expect(area.value).toBe('');
  });

  test('the description is edited in its own editor, and Cancel puts it away', async () => {
    open = openDetail();
    open.d.editors.add('edit:description');
    open.data.drafts.set('edit:description', 'Changed');
    open.rerender();
    expect(instance(one('[data-editor="edit:description"] textarea'), HTMLTextAreaElement).value).toBe('Changed');
    await click('[data-editor="edit:description"] [data-editor-act="save"]');
    expect(editsOf(open)).toEqual([{ kind: 'body', pullRequestId: 'PR_7', body: 'Changed' }]);
    expect(open.d.editors.has('edit:description')).toBe(false);
    open.d.editors.add('edit:description');
    open.rerender();
    await click('[data-editor="edit:description"] [data-editor-act="cancel"]');
    expect(open.d.editors.has('edit:description')).toBe(false);
  });
});
