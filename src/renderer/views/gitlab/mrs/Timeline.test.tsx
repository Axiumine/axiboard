// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's timeline: comments, threads (replies, resolving, showing a resolved one) and events.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));

import { comment, ctxOf, event, flush, head, makeCtl, note, renderLive, setUpWorld, tearDownWorld, thread } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import type { TimelineItem } from './model';
import { Timeline, splitEvent } from './Timeline';
import { must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(items: TimelineItem[], detail: Parameters<typeof ctxOf>[1] = {}) {
  const ctx = ctxOf(makeCtl().ctl, { detail: { items, ...detail.detail }, ...(detail.head && { head: detail.head }) });
  const view = renderLive(ctx.ctl, () => <Timeline ctx={ctx} />);
  return { ...view, ctx, pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
}

describe('events and comments', () => {
  test('a comment is a card of its own, in the order they came', () => {
    const { container } = draw([comment(1), event('approved'), comment(2)]);
    expect([...(container.querySelector('.pr-timeline')?.children ?? [])].map((child) => child.className.split(' ')[0])).toEqual(['pr-msg', 'pr-event', 'pr-msg']);
  });

  test('an event is told by who did it and its first line, with an icon for what it is', () => {
    const { container } = draw([event('approved'), event('label', 'added ~bug label'), event('other', 'did something')]);
    const texts = [...container.querySelectorAll('.pr-event-text')].map((text) => text.textContent);
    expect(texts).toEqual(['bob approved this merge request', 'bob added ~bug label', 'bob did something']);
    expect(container.querySelectorAll('.pr-event-icon svg')).toHaveLength(2);
    expect(container.querySelector('.pr-event--approved')).not.toBeNull();
  });

  test('the lines after the first of an event are drawn as text under it', () => {
    const { container } = draw([event('commit', 'added 2 commits\n\n* abc - one\n* def - two')]);
    expect(container.querySelector('.pr-event-text')?.textContent).toBe('bob added 2 commits');
    expect(container.querySelector('.pr-event-body')?.textContent).toContain('abc - one');
  });

  test('the first line has the marks of Markdown taken off', () => {
    expect(splitEvent('marked this merge request as **draft**')).toEqual({ first: 'marked this merge request as draft', rest: '' });
    expect(splitEvent('changed title from `a` to `b`\n\nmore')).toEqual({ first: 'changed title from a to b', rest: 'more' });
    expect(splitEvent('')).toEqual({ first: '', rest: '' });
  });
});

describe('a thread', () => {
  const open = thread('aa11bb22', [note(1, { resolvable: true }), note(2, { resolvable: true })], { position: { path: 'src/a.go', oldLine: 3, newLine: 12 } });

  test('shows where it is, its notes, and Reply and Resolve', () => {
    const { container, pick } = draw([open]);
    expect(pick('.pr-thread-path').textContent).toBe('src/a.go:12');
    expect(container.querySelectorAll('.pr-msg--compact')).toHaveLength(2);
    expect(pick('[data-act="reply"]').textContent).toBe('Reply');
    expect(pick('[data-act="resolve"]').textContent).toBe('Resolve thread');
  });

  test('a thread on a removed line shows the old line, one on no line only the file, and one off the diff says it is a thread', () => {
    expect(draw([thread('t1', [note(1)], { position: { path: 'a.go', oldLine: 3, newLine: null } })]).pick('.pr-thread-path').textContent).toBe('a.go:3');
    expect(draw([thread('t2', [note(1)], { position: { path: 'a.go', oldLine: null, newLine: null } })]).pick('.pr-thread-path').textContent).toBe('a.go');
    expect(draw([thread('t3', [note(1)])]).container.querySelector('.pr-thread .pr-muted')?.textContent).toBe('Thread');
  });

  test('Resolve resolves it, and Unresolve opens it again', async () => {
    const { pick } = draw([open]);
    fireEvent.click(pick('[data-act="resolve"]'));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'resolve', discussionId: 'aa11bb22' }));
    const resolved = thread('bb22cc33', [note(3, { resolvable: true, resolved: true })], { resolved: true, resolvedBy: { id: 8, username: 'bob', name: '', avatar: null } });
    const again = draw([resolved], { detail: { shown: new Set(['bb22cc33']) } });
    fireEvent.click(again.pick('[data-act="resolve"]'));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenLastCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'unresolve' }));
  });

  test('a thread that cannot be resolved has no button for it', () => {
    expect(draw([thread('t4', [note(1)], { resolvable: false })]).container.querySelector('[data-act="resolve"]')).toBeNull();
  });

  test('a resolved thread is closed up, says who resolved it, and shows its notes when asked', () => {
    const resolved = thread('bb22cc33', [note(3, { resolvable: true, resolved: true })], { resolved: true, resolvedBy: { id: 8, username: 'bob', name: '', avatar: null } });
    const { container, pick } = draw([resolved]);
    expect(pick('.pr-flag--ok').textContent).toBe('Resolved by bob');
    expect(container.querySelector('.pr-msg')).toBeNull();
    expect(container.querySelector('.pr-thread-actions')).toBeNull();
    fireEvent.click(pick('.pr-thread-toggle'));
    expect(container.querySelectorAll('.pr-msg')).toHaveLength(1);
    expect(pick('.pr-thread-toggle').textContent).toBe('Hide the thread');
    fireEvent.click(pick('.pr-thread-toggle'));
    expect(container.querySelector('.pr-msg')).toBeNull();
  });

  test('a resolved thread of nobody known says only that it is resolved', () => {
    expect(draw([thread('t5', [note(1)], { resolved: true })]).pick('.pr-flag--ok').textContent).toBe('Resolved');
  });
});

describe('replying', () => {
  const open = thread('aa11bb22', [note(1, { resolvable: true })]);

  test('Reply opens the editor, which sends the reply and closes; Cancel closes it', async () => {
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head(), timeline: { items: [open], truncated: false, error: null } });
    const { pick, container, ctx } = draw([open]);
    fireEvent.click(pick('[data-act="reply"]'));
    expect(ctx.detail.editing).toBe('reply:aa11bb22');
    expect(container.querySelector('[data-act="resolve"]')).toBeNull();
    fireEvent.change(must(container.querySelector<HTMLTextAreaElement>('textarea')), { target: { value: 'Thanks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'reply', discussionId: 'aa11bb22', body: 'Thanks' }));
    expect(ctx.detail.editing).toBeNull();
    expect(ctx.detail.drafts.get('reply:aa11bb22')).toBe('');
    fireEvent.click(pick('[data-act="reply"]'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await flush();
    expect(ctx.detail.editing).toBeNull();
  });

  test('a refusal is shown in the editor, which stays', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    const { pick, container, ctx } = draw([open]);
    fireEvent.click(pick('[data-act="reply"]'));
    fireEvent.change(must(container.querySelector<HTMLTextAreaElement>('textarea')), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('Nope');
    expect(ctx.detail.editing).toBe('reply:aa11bb22');
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('GitLab did not take the reply.');
  });
});
