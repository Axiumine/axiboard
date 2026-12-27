// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Conversation tab of an open pull request (conversation.tsx), the cases its golden tests leave out: a view with no page
// seams, hidden comments, icons a page does not have, hunks, threads of comments with no id, the timeline's review rows, and the
// buttons that ask GitHub for a change.
import '../../../../testing/pull-requests-page-setup';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PrdCommitsGroup, PrdEvent, PrdHunk, PrdLiveProvider, PrdMessage, PrdThread, PrdTimeline, PrDepsProvider } from './conversation';
import type { PrConversation, PrDeps, PrdLive, PrMessage, PrThread } from './conversation';
import { first } from '../../../../testing/must';
import { queryOf } from '../../../../testing/test-dom';

afterEach(() => {
  cleanup();
});

const ICONS: PrDeps['icons'] = Object.fromEntries(['dots', 'check', 'x', 'messages', 'push', 'chevronRight', 'pencil'].map((name) => [name, () => `<i data-i="${name}"></i>`]));
const deps = (extra: Partial<PrDeps> = {}): PrDeps => ({ icons: ICONS, safeHtml: (html) => `<p class="safe">${html ?? ''}</p>`, relative: (iso) => (iso ? 'a day ago' : ''), ...extra });
const NOW = new Date('2026-01-10T12:00:00Z');
const message = (extra: Partial<PrMessage> = {}): PrMessage => ({ kind: 'comment', id: 'm1', author: 'dev-two', createdAt: '2026-01-09T10:00:00Z', body: 'Looks fine', bodyHtml: '<p>Looks fine</p>', ...extra });
/** A message with no id. */
const anon = (extra: Partial<PrMessage> = {}): PrMessage => {
  const made = message(extra);
  delete made.id;
  return made;
};
const thread = (extra: Partial<PrThread> = {}): PrThread => ({ id: 't1', path: 'src/a.ts', line: 4, can: { reply: true, resolve: true }, comments: [message({ id: 'c1' })], ...extra });
const state = (extra: object = {}) => ({ openThreads: new Set<string>(), shownHidden: new Set<string>(), editors: new Set<string>(), ...extra });
const withDeps = (node: React.ReactElement, extra: Partial<PrDeps> = {}) => render(<PrDepsProvider deps={deps(extra)}>{node}</PrDepsProvider>);
const withLive = (node: React.ReactElement, live: PrdLive) => withDeps(<PrdLiveProvider live={live}>{node}</PrdLiveProvider>);

describe('a view with no page seams', () => {
  test('a message draws its date as a day and its text as plain, escaped text', () => {
    const { container } = render(<PrdMessage message={message({ body: 'a < b & c' })} now={NOW} />);
    expect(container.querySelector('.pr-when')?.textContent).toBe('2026-01-09');
    expect(container.querySelector('.pr-md')?.innerHTML).toBe('<p class="pr-md-plain">a &lt; b &amp; c</p>');
  });

  test('a message with a bad date, or none, has no date; an icon the page does not have is not drawn', () => {
    const bad = render(<PrdMessage message={message({ createdAt: 'nope' })} now={NOW} />).container;
    expect(bad.querySelector('.pr-when')).toBeNull();
    expect(bad.querySelector('[data-act="msg-more"]')?.innerHTML).toBe('');
    expect(render(<PrdMessage message={message({ createdAt: null, submittedAt: null })} now={NOW} />).container.querySelector('.pr-when')).toBeNull();
  });
});

describe('hidden comments', () => {
  test('a hidden comment says why, and Show it asks the view for it by id', () => {
    const showHidden = vi.fn();
    const { container } = withLive(<PrdMessage message={message({ minimized: 'OFF_TOPIC' })} />, { showHidden });
    expect(container.querySelector('.pr-msg-hidden')?.textContent).toContain('hidden as OFF TOPIC');
    fireEvent.click(first(container, '[data-act="show-hidden"]'));
    expect(showHidden).toHaveBeenCalledWith('m1');
  });

  test('one with no id asks for an empty id; one with no handler does nothing; shown, it shows its text', () => {
    const showHidden = vi.fn();
    const noId = withLive(<PrdMessage message={anon({ minimized: 'SPAM' })} />, { showHidden }).container;
    fireEvent.click(first(noId, '[data-act="show-hidden"]'));
    expect(showHidden).toHaveBeenCalledWith('');
    cleanup();
    const markup = withDeps(<PrdMessage message={message({ minimized: 'SPAM' })} />).container;
    fireEvent.click(first(markup, '[data-act="show-hidden"]'));
    expect(showHidden).toHaveBeenCalledTimes(1);
    cleanup();
    expect(withDeps(<PrdMessage message={message({ minimized: 'SPAM' })} shownHidden />).container.querySelector('.pr-msg-body')?.textContent).toContain('Looks fine');
  });
});

describe('hunks', () => {
  test('a hunk of nothing but its header draws nothing; a hunk with a header keeps it and the last lines', () => {
    expect(withDeps(<PrdHunk hunk="@@ -1 +1 @@" />).container.innerHTML).toBe('');
    expect(withDeps(<PrdHunk hunk="" />).container.querySelector('pre')?.textContent).toBe('');
    expect(withDeps(<PrdHunk hunk={null} />).container.querySelector('pre')?.textContent).toBe('');
    const text = withDeps(<PrdHunk hunk={'@@ -1,3 +1,3 @@\n a\n b\n c'} lines={2} />).container.querySelector('pre')?.textContent;
    expect(text).toBe('@@ -1,3 +1,3 @@\n b\n c');
    expect(withDeps(<PrdHunk hunk={'x\ny'} lines={1} />).container.querySelector('pre')?.textContent).toBe('y');
  });

  test('a page with diff lines gives them as HTML for the file', () => {
    const diffLinesHtml = vi.fn((text: string, path: string) => `<b>${path}:${text}</b>`);
    const { container } = withDeps(<PrdHunk hunk="a" path="src/a.ts" />, { diffLinesHtml });
    expect(container.querySelector('pre b')?.textContent).toBe('src/a.ts:a');
  });
});

describe('threads', () => {
  test('comments with no id are keyed by their place, and look for their hidden state by an empty id', () => {
    const { container } = withDeps(<PrdThread thread={thread({ comments: [anon(), anon({ body: 'second' })] })} now={NOW} d={state()} drafts={new Map()} />);
    expect(container.querySelectorAll('.pr-msg')).toHaveLength(2);
    const shown = withDeps(<PrdThread thread={thread({ comments: [anon({ minimized: 'SPAM' })] })} now={NOW} d={state({ shownHidden: new Set(['']) })} drafts={new Map()} />).container;
    expect(shown.querySelector('.pr-msg-hidden')).toBeNull();
  });

  test('a button that changes the thread waits for GitHub, comes back when GitHub refused, and stays when it did it', async () => {
    const answers = [false, true];
    const change = vi.fn(() => Promise.resolve(answers.shift() ?? true));
    const { container } = withLive(<PrdThread thread={thread()} now={NOW} d={state()} drafts={new Map()} />, { change });
    const button = queryOf(container, '[data-act="thread-resolve"]', HTMLButtonElement);
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(change).toHaveBeenCalledWith({ kind: 'thread-resolve', threadId: 't1' }, undefined);
    expect(button.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(button.disabled).toBe(true);
    expect(button.className).toContain('is-busy');
  });

  test('a button taken away before GitHub answered is left alone', async () => {
    let answer!: (ok: boolean) => void;
    const change = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const view = withLive(<PrdThread thread={thread()} now={NOW} d={state()} drafts={new Map()} />, { change });
    await act(async () => {
      fireEvent.click(first(view.container, '[data-act="thread-resolve"]'));
      await Promise.resolve();
    });
    view.unmount();
    await act(async () => {
      answer(false);
      await Promise.resolve();
    });
    expect(change).toHaveBeenCalledTimes(1);
  });
});

describe('events and commits', () => {
  test('a push event with no icon in the page has no icon, and the commits of several authors say so', () => {
    const noIcons = withDeps(<PrdEvent event={{ type: 'force-pushed', actor: 'dev-two', createdAt: '2026-01-09T10:00:00Z' }} now={NOW} />, { icons: {} }).container;
    expect(noIcons.querySelector('.pr-event-icon')?.innerHTML).toBe('');
    const group = withDeps(
      <PrdCommitsGroup
        commits={[
          { author: 'a', headline: 'one', short: 's1' },
          { author: 'b', headline: 'two', short: 's2' },
        ]}
        now={NOW}
      />,
      { icons: {} },
    ).container;
    expect(group.querySelector('.pr-event-icon')?.innerHTML).toBe('');
    expect(group.textContent).toContain('Commits were added 2 commits');
    const same = withDeps(<PrdCommitsGroup commits={[{ author: 'a', headline: 'one', short: 's1', createdAt: '2026-01-09T10:00:00Z' }]} now={NOW} />).container;
    expect(same.querySelector('.pr-event-icon i')).not.toBeNull();
    expect(same.textContent).toContain('a');
  });
});

describe('the timeline', () => {
  const run = (conv: PrConversation, d = state()) => withDeps(<PrdTimeline conv={conv} pr={{ author: 'dev-one' }} now={NOW} d={d} drafts={new Map()} />).container;

  test('a review that is only its comments is a line, and the threads follow it', () => {
    const container = run({ items: [{ kind: 'review', id: 'r1', author: 'dev-two', state: 'COMMENTED', body: '', submittedAt: '2026-01-09T10:00:00Z' }], threads: [thread({ reviewId: 'r1' })] });
    expect(container.querySelector('.pr-event--review')?.textContent).toContain('dev-two reviewed');
    expect(container.querySelectorAll('.pr-thread')).toHaveLength(1);
  });

  test('a review with a body, or approving, or with no thread, is a message', () => {
    const container = run({
      items: [
        { kind: 'review', id: 'r1', author: 'a', state: 'COMMENTED', body: 'text' },
        { kind: 'review', id: 'r2', author: 'b', state: 'APPROVED', body: '' },
        { kind: 'review', id: 'r3', author: 'c', state: 'COMMENTED', body: '' },
      ],
      threads: [thread({ reviewId: 'r1' }), thread({ id: 't2', reviewId: 'r2' })],
    });
    expect(container.querySelector('.pr-event--review')).toBeNull();
    expect(container.querySelectorAll('.pr-msg--review')).toHaveLength(3);
  });

  test('a review with a body of nothing but spaces and a null body count as empty', () => {
    const container = run({
      items: [
        { kind: 'review', id: 'r1', author: 'a', state: 'COMMENTED', body: '   ' },
        { kind: 'review', id: 'r2', author: 'b', state: 'COMMENTED', body: null },
      ],
      threads: [thread({ reviewId: 'r1' }), thread({ id: 't2', reviewId: 'r2' })],
    });
    expect(container.querySelectorAll('.pr-event--review')).toHaveLength(2);
  });

  test('a comment with no id looks for its hidden state by an empty id; a thread no review owns follows the items', () => {
    const container = run({ items: [{ kind: 'comment', author: 'a', body: 'x', minimized: 'SPAM' }], threads: [thread({ reviewId: null })], hasNextPage: false }, state({ shownHidden: new Set(['']) }));
    expect(container.querySelector('.pr-msg-hidden')).toBeNull();
    expect(container.querySelectorAll('.pr-thread')).toHaveLength(1);
    const more = run({ items: [], threads: [thread()], hasNextPage: true });
    expect(more.querySelector('.pr-thread')).toBeNull();
  });

  test('commits in a row are one group, events and messages are between, and a conversation with nothing is empty', () => {
    const container = run({
      items: [
        { kind: 'commit', author: 'a', headline: 'one', short: 's1' },
        { kind: 'commit', author: 'a', headline: 'two', short: 's2' },
        { kind: 'event', type: 'closed', actor: 'a' },
        { kind: 'comment', id: 'm', author: 'a', body: 'x' },
      ],
    });
    expect(container.querySelectorAll('.pr-event--commits')).toHaveLength(1);
    expect(container.querySelectorAll('.pr-event-commit')).toHaveLength(2);
    expect(run({}).innerHTML).toBe('');
  });
});
