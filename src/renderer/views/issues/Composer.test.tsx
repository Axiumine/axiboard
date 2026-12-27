// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box at the foot of an issue's page: which buttons it has, the locked conversation, and what each button does.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, flush, head, makeCtl, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import type { HeadExtra, World } from '../../../../testing/issues-kit';
import { Composer, lockedWords } from './Composer';
import { must } from '../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(headExtra: HeadExtra = {}) {
  const { ctl } = makeCtl();
  const ctx = ctxOf(ctl, { head: headExtra });
  const view = render(<Composer ctx={ctx} />);
  const box = (): HTMLTextAreaElement => must(view.container.querySelector<HTMLTextAreaElement>('textarea'));
  const buttons = (): string[] => [...view.container.querySelectorAll('[data-editor-act]')].map((button) => button.textContent);
  return { ...view, ctx, box, buttons };
}

const type = (box: HTMLTextAreaElement, value: string): void => {
  fireEvent.change(box, { target: { value } });
};
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await flush();
};

describe('its buttons', () => {
  test.each([
    ['an open issue that may be closed', { state: 'OPEN' as const }, ['Close issue', 'Close as not planned', 'Comment']],
    ['an open issue that may not be closed', { state: 'OPEN' as const, can: { close: false } }, ['Comment']],
    ['a closed issue that may be reopened', { state: 'CLOSED' as const }, ['Reopen issue', 'Comment']],
    ['a closed issue that may not be reopened', { state: 'CLOSED' as const, can: { reopen: false } }, ['Comment']],
  ])('%s has %j', (_name, extra, expected) => {
    expect(draw(extra).buttons()).toEqual(expected);
  });

  test('Comment is the main button', () => {
    draw();
    expect(screen.getByRole('button', { name: 'Comment' }).getAttribute('data-primary')).toBe('1');
  });

  test("it keeps the text typed under the issue's number", () => {
    const { box, ctx } = draw();
    type(box(), 'half a thought');
    expect(ctx.detail.drafts.get('composer:7')).toBe('half a thought');
  });
});

describe('a locked conversation', () => {
  test('says so above the box for those who may write', () => {
    const { container } = draw({ locked: true, lockReason: 'TOO_HEATED' });
    expect(container.querySelector('.iss-locked')?.textContent).toBe('This conversation is locked as TOO_HEATED: only collaborators can comment.');
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  test('is read-only for those who may not', () => {
    const { container } = draw({ locked: true, lockReason: null, can: { write: false } });
    expect(container.querySelector('.iss-locked')?.textContent).toBe('This conversation is locked: only collaborators can comment.');
    expect(container.querySelector('textarea')).toBeNull();
  });

  test('an unlocked conversation has no note', () => {
    expect(draw().container.querySelector('.iss-locked')).toBeNull();
  });

  test('lockedWords names the reason when there is one', () => {
    expect(lockedWords(head({ locked: true, lockReason: 'SPAM' }))).toContain(' as SPAM:');
    expect(lockedWords(head({ locked: true }))).toBe('This conversation is locked: only collaborators can comment.');
  });
});

describe('what the buttons do', () => {
  test('Comment adds the text, then clears the box and its draft', async () => {
    const { box, ctx } = draw();
    type(box(), 'Looks good');
    await press('Comment');
    expect(world.api.editIssue).toHaveBeenCalledTimes(1);
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'comment', issueId: 'I1', body: 'Looks good' });
    expect(box().value).toBe('');
    expect(ctx.detail.drafts.get('composer:7')).toBe('');
  });

  test('Close issue adds the text and closes the issue as completed', async () => {
    const { box } = draw();
    type(box(), 'Done');
    await press('Close issue');
    expect(world.api.editIssue).toHaveBeenNthCalledWith(1, 'p1', PATH, { kind: 'comment', issueId: 'I1', body: 'Done' });
    expect(world.api.editIssue).toHaveBeenNthCalledWith(2, 'p1', PATH, { kind: 'close', issueId: 'I1', reason: 'COMPLETED' });
  });

  test('Close as not planned closes with no text too', async () => {
    draw();
    await press('Close as not planned');
    expect(world.api.editIssue).toHaveBeenCalledTimes(1);
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'close', issueId: 'I1', reason: 'NOT_PLANNED' });
  });

  test('Reopen issue reopens it', async () => {
    draw({ state: 'CLOSED' });
    await press('Reopen issue');
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'reopen', issueId: 'I1' });
  });

  test('Comment with nothing written asks for something', async () => {
    const { container } = draw();
    await press('Comment');
    expect(world.api.editIssue).not.toHaveBeenCalled();
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Write something first.');
  });

  test("a refusal is shown with GitHub's words, and the text stays", async () => {
    world.api.editIssue.mockResolvedValue({ error: 'Issue is locked' });
    const { box, container, ctx } = draw();
    type(box(), 'Hello');
    await press('Comment');
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('Issue is locked');
    expect(box().value).toBe('Hello');
    expect(ctx.detail.drafts.get('composer:7')).toBe('Hello');
  });

  test('a refusal with no words has words of its own', async () => {
    world.api.editIssue.mockResolvedValue({ ok: false });
    const { box, container } = draw();
    type(box(), 'Hello');
    await press('Comment');
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe('GitHub did not take the change.');
  });
});
