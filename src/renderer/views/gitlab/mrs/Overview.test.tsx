// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The overview of a merge request's page: the description, the merge box, the timeline, the comment box and the sidebar.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));

import { comment, ctxOf, flush, head, makeCtl, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import { Overview } from './Overview';
import { callsOf, first, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(extra: Parameters<typeof ctxOf>[1] = {}) {
  const ctx = ctxOf(makeCtl().ctl, extra);
  const view = renderLive(ctx.ctl, () => <Overview ctx={ctx} />);
  const box = (): HTMLTextAreaElement => must(view.container.querySelector<HTMLTextAreaElement>('textarea'));
  const buttons = (): string[] => [...view.container.querySelectorAll('[data-editor-act]')].map((button) => button.textContent);
  const press = (act: string): void => {
    fireEvent.click(first(view.container, `[data-editor-act="${act}"]`));
  };
  return { ...view, ctx, box, buttons, press };
}

describe('what it holds', () => {
  test('the description, the merge box, the timeline, the box to comment in and the sidebar', () => {
    const { container } = draw({ detail: { items: [comment(1)] } });
    expect(container.querySelector('[data-msg="description"]')).not.toBeNull();
    expect(container.querySelector('.pr-status')).not.toBeNull();
    expect(container.querySelector('[data-msg="note:1"]')).not.toBeNull();
    expect(container.querySelector('.pr-composer textarea')).not.toBeNull();
    expect(container.querySelector('.pr-sidebar')).not.toBeNull();
    expect(container.querySelector('.is-error')).toBeNull();
  });

  test('says when the discussions could not be read, and when they were cut short, with a link to the rest', () => {
    const { container } = draw({ detail: { timelineError: 'Gone', truncated: true } });
    expect(container.querySelector('.is-error')?.textContent).toBe('The discussions could not be read: Gone');
    fireEvent.click(screen.getByRole('button', { name: 'Open the rest on GitLab' }));
    expect(world.api.openExternal).toHaveBeenCalledWith(head().url);
  });
});

describe('the box to comment in', () => {
  test.each([
    ['an open one', { state: 'opened' as const }, ['Close merge request', 'Comment']],
    ['a closed one', { state: 'closed' as const }, ['Reopen merge request', 'Comment']],
    ['a merged one', { state: 'merged' as const }, ['Comment']],
  ])('%s has %j', (_name, extra, expected) => {
    expect(draw({ head: extra }).buttons()).toEqual(expected);
  });

  test("keeps the text typed under the merge request's number", () => {
    const { box, ctx } = draw();
    fireEvent.change(box(), { target: { value: 'half a thought' } });
    expect(ctx.detail.drafts.get('composer:12')).toBe('half a thought');
  });

  test('Comment adds the comment and empties the box', async () => {
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head(), timeline: { items: [], truncated: false, error: null } });
    const { box, ctx, press } = draw();
    fireEvent.change(box(), { target: { value: 'Looks good' } });
    press('comment');
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'comment', body: 'Looks good' }));
    expect(box().value).toBe('');
    expect(ctx.detail.drafts.get('composer:12')).toBe('');
  });

  test('Close merge request comments and closes; with nothing written it only closes', async () => {
    world.api.getGitlabMergeRequest.mockResolvedValue({ ok: true, head: head(), timeline: { items: [], truncated: false, error: null } });
    const { box, press } = draw();
    fireEvent.change(box(), { target: { value: 'Not needed' } });
    press('close');
    await flush();
    expect(callsOf(world.api.editGitlabMergeRequest).map((call) => unchecked<{ kind: string }>(call[2]).kind)).toEqual(['comment', 'close']);
    press('close');
    await flush();
    expect(callsOf(world.api.editGitlabMergeRequest).map((call) => unchecked<{ kind: string }>(call[2]).kind)).toEqual(['comment', 'close', 'close']);
  });

  test('Reopen reopens a closed one; a refusal is shown and the text stays', async () => {
    const closed = draw({ head: { state: 'closed' } });
    closed.press('reopen');
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'reopen' }));
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    fireEvent.change(closed.box(), { target: { value: 'x' } });
    closed.press('comment');
    await flush();
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent === 'Nope')).toBe(true);
    expect(closed.box().value).toBe('x');
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    closed.press('comment');
    await flush();
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent === 'GitLab did not take the change.')).toBe(true);
  });
});

test.each([
  ['opened', 1],
  ['merged', 0],
] as const)('a merge request that is %s asks for the others changing its files %i time(s)', async (state, times) => {
  world.api.getOverlappingPulls.mockResolvedValue({ ok: true, incomplete: false, items: [{ number: 7, title: 'Other', url: 'https://gitlab.com/m/7', files: ['a.go'] }] });
  const { container } = draw({ head: { state } });
  await flush();
  expect(world.api.getOverlappingPulls).toHaveBeenCalledTimes(times);
  expect(container.querySelectorAll('.pr-overlap')).toHaveLength(times);
});
