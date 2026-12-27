// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box at the foot of an issue's page: which buttons it has, the locked discussion, and what each button does.
import { fireEvent, render, screen } from '@testing-library/react';
import DOMPurify from 'dompurify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ctxOf, flush, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { HeadExtra, World } from '../../../../../testing/gitlab-issues-kit';
import { Composer } from './Composer';
import { callsOf, must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

function draw(headExtra: HeadExtra = {}) {
  const ctx = ctxOf(makeCtl(), { head: headExtra });
  const view = render(<Composer ctx={ctx} />);
  const box = (): HTMLTextAreaElement => must(view.container.querySelector<HTMLTextAreaElement>('textarea'));
  const buttons = (): (string | null)[] => [...view.container.querySelectorAll('[data-editor-act]')].map((button) => button.textContent);
  return { ...view, ctx, box, buttons };
}

const type = (box: HTMLTextAreaElement, value: string): void => {
  fireEvent.change(box, { target: { value } });
};
const press = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name }));
  await flush();
};
const kinds = (): string[] => callsOf(world.api.editGitlabIssue).map((call) => unchecked<{ kind: string }>(call[2]).kind);

describe('its buttons', () => {
  test.each([
    ['an open issue that may be closed', { state: 'OPEN' as const }, ['Close issue', 'Comment']],
    ['an open issue that may not be closed', { state: 'OPEN' as const, can: { close: false } }, ['Comment']],
    ['a closed issue that may be reopened', { state: 'CLOSED' as const }, ['Reopen issue', 'Comment']],
    ['a closed issue that may not be reopened', { state: 'CLOSED' as const, can: { reopen: false } }, ['Comment']],
  ])('%s has %j', (_name, extra, expected) => {
    expect(draw(extra).buttons()).toEqual(expected);
  });

  test("it keeps the text typed under the issue's number", () => {
    const { box, ctx } = draw();
    type(box(), 'half a thought');
    expect(ctx.detail.drafts.get('composer:7')).toBe('half a thought');
  });
});

describe('a locked discussion', () => {
  test('says so above the box for those who may still comment', () => {
    const { container } = draw({ locked: true });
    expect(container.querySelector('.iss-locked')?.textContent).toContain('This discussion is locked');
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  test('is read-only for those who may not; so is an account that cannot comment at all', () => {
    const locked = draw({ locked: true, can: { comment: false } });
    expect(locked.container.querySelector('.iss-locked')?.textContent).toContain('This discussion is locked');
    expect(locked.container.querySelector('textarea')).toBeNull();
    const out = draw({ can: { comment: false } });
    expect(out.container.querySelector('.iss-locked')?.textContent).toBe('Sign in to GitLab to comment.');
  });
});

describe('what the buttons do', () => {
  test('Comment adds the note and empties the box and its draft', async () => {
    const { box, ctx } = draw();
    type(box(), 'Hello');
    await press('Comment');
    expect(kinds()).toEqual(['comment']);
    expect(box().value).toBe('');
    expect(ctx.detail.drafts.get('composer:7')).toBe('');
  });

  test('Close issue comments and closes; with nothing written it closes only; Reopen reopens', async () => {
    const closing = draw();
    type(closing.box(), 'Done');
    await press('Close issue');
    expect(kinds()).toEqual(['comment', 'close']);
    closing.unmount();
    await press('Comment').catch(() => undefined);
    const bare = draw();
    await press('Close issue');
    expect(kinds().at(-1)).toBe('close');
    bare.unmount();
    draw({ state: 'CLOSED' });
    await press('Reopen issue');
    expect(kinds().at(-1)).toBe('reopen');
  });

  test('Comment with nothing written says so, and a refusal stays in the box', async () => {
    const { box, container } = draw();
    await press('Comment');
    expect(container.textContent).toContain('Write something first.');
    type(box(), 'Hello');
    world.api.editGitlabIssue.mockResolvedValueOnce({ error: 'No' });
    await press('Comment');
    expect(container.textContent).toContain('No');
    expect(box().value).toBe('Hello');
    type(box(), 'Hello again');
    world.api.editGitlabIssue.mockResolvedValueOnce({});
    await press('Comment');
    expect(container.textContent).toContain('GitLab did not take the change.');
  });

  test("the Preview draws the text with the page's parser", async () => {
    const page = unchecked<Record<string, unknown>>(window);
    page.marked = { parse: (text: string) => `<p>seen: ${text}</p>` };
    page.DOMPurify = DOMPurify(window);
    const { box, container } = draw();
    type(box(), 'Hello');
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    await flush();
    expect(container.textContent).toContain('seen: Hello');
    delete page.marked;
    delete page.DOMPurify;
  });
});
