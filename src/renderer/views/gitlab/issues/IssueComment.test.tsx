// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's description or one of its notes: its header, its text, its reactions, and the menus of what the account may do.
import { fireEvent, screen } from '@testing-library/react';
import DOMPurify from 'dompurify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../ui/context-menu')>()), showContextMenu: vi.fn() }));
vi.mock('../../../ui/form-dialog', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../ui/form-dialog')>()), confirmDestructive: vi.fn() }));

import { ctxOf, flush, head, makeCtl, menuEntry, menuOf, menuText, message, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { HeadExtra, World } from '../../../../../testing/gitlab-issues-kit';
import { showContextMenu } from '../../../ui/context-menu';
import { confirmDestructive } from '../../../ui/form-dialog';
import type { MenuItem } from '../../../ui/menu-model';
import { IssueComment } from './IssueComment';
import type { IssuesController } from './controller';
import type { Message } from './model';
import { REACTIONS } from '../../../../../shared/src/gitlab-reactions';
import { unchecked } from '../../../../../testing/stand-in';

/** The item at `index`, which the test knows is there. */
function nth<T>(list: ArrayLike<T>, index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`no item ${index}`);
  return item;
}

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  world = setUpWorld();
  ctl = makeCtl();
  vi.mocked(confirmDestructive).mockResolvedValue(true);
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
  const page = unchecked<Record<string, unknown>>(window);
  delete page.DOMPurify;
  delete page.marked;
});

const note = (extra: Partial<Message> = {}): Message => message('101', { author: 'bob', body: 'A comment', ...extra });

function draw(target: Message, headExtra: HeadExtra = {}, detail = {}) {
  const ctx = ctxOf(ctl, { head: headExtra, detail });
  const view = renderLive(ctl, () => <IssueComment ctx={ctx} message={target} />);
  const pick = (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector));
  return { ...view, ctx, pick, header: (): string => pick('.pr-msg-head').textContent };
}

const menu = (): MenuItem[] => menuOf(vi.mocked(showContextMenu));
const entry = (label: string): MenuItem => menuEntry(vi.mocked(showContextMenu), label);
const press = async (title: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name: title }));
  await flush();
};
const sent = (): Record<string, unknown> => unchecked<Record<string, unknown>>(world.api.editGitlabIssue.mock.lastCall?.[2]);

describe('the header', () => {
  test('the description says "opened this", with no Author badge', () => {
    const { header } = draw(head().message);
    expect(header()).toContain('ann');
    expect(header()).toContain('opened this');
    expect(header()).not.toContain('Author');
  });

  test('a note says "commented"; the issue\'s author gets the Author badge, another person does not', () => {
    expect(draw(note()).header()).toContain('commented');
    expect(draw(note()).header()).not.toContain('Author');
    expect(draw(note({ author: 'ann' })).header()).toContain('Author');
  });

  test('an internal note and an edited one say so', () => {
    expect(draw(note({ internal: true })).header()).toContain('Internal note');
    const { pick } = draw(note({ editedAt: '2026-01-03T00:00:00Z' }));
    expect(pick('.pr-edited').title).toBe('Edited 2026-01-03T00:00:00Z');
    expect(draw(note()).container.querySelector('.pr-edited')).toBeNull();
  });
});

describe('the text', () => {
  test('is drawn as Markdown, and a link in it opens in the browser', () => {
    const page = unchecked<Record<string, unknown>>(window);
    page.DOMPurify = DOMPurify(window);
    page.marked = { parse: (text: string) => `<p>${text} <a href="https://x.test/page">this</a></p>` };
    const { pick } = draw(note());
    expect(pick('.pr-msg-body').textContent).toContain('A comment');
    fireEvent.click(pick('.pr-msg-body a'));
    expect(world.api.openExternal).toHaveBeenCalledWith('https://x.test/page');
  });

  test('without a parser it falls back to the plain text', () => {
    expect(draw(note({ body: 'plain words' })).pick('.pr-msg-body').textContent).toBe('plain words');
  });

  test('an empty description says there is none; an empty note draws nothing', () => {
    expect(draw(message('description', { body: '  ' })).pick('.pr-muted').textContent).toBe('No description provided.');
    expect(draw(note({ body: '' })).container.querySelector('.pr-msg-body')).toBeNull();
  });
});

describe('the reactions', () => {
  const reactions = [
    { name: 'heart', count: 2, mine: true, mineId: '5', users: ['ann', 'bob'] },
    { name: 'eyes', count: 1, mine: false, mineId: null, users: ['bob'] },
    { name: '100', count: 4, mine: false, mineId: null, users: [] },
  ];

  test('chips show the emoji and the count; mine is pressed, and the names are the title', () => {
    const { container } = draw(note({ reactions }));
    const chips = [...container.querySelectorAll<HTMLButtonElement>('.pr-reaction')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['❤️2', '👀1', ':100:4']);
    expect(chips.map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(chips[0]?.className).toContain('mine');
    expect(chips[0]?.title).toBe('ann, bob');
  });

  test('no chips without reactions, and they are off when the account may not react', () => {
    expect(draw(note()).container.querySelector('.pr-reactions')).toBeNull();
    const { container } = draw(note({ reactions, can: { update: false, delete: false, react: false } }));
    expect([...container.querySelectorAll<HTMLButtonElement>('.pr-reaction')].every((chip) => chip.disabled)).toBe(true);
  });

  test('a click on a chip gives the reaction or takes it back', async () => {
    const { container } = draw(note({ reactions }));
    const chips = container.querySelectorAll<HTMLButtonElement>('.pr-reaction');
    fireEvent.click(nth(chips, 1));
    await flush();
    expect(sent()).toMatchObject({ kind: 'react', name: 'eyes', noteId: 101 });
    fireEvent.click(nth(chips, 0));
    await flush();
    expect(sent()).toMatchObject({ kind: 'unreact', awardId: 5, noteId: 101 });
  });

  test('the reaction tool offers the eight, the ones given ticked, and a choice gives it', async () => {
    draw(note({ reactions }));
    await press('Add a reaction');
    expect(menu().map(menuText)).toEqual(REACTIONS.map(([, emoji, words]) => `${emoji} ${words}`));
    expect(entry('❤️ Heart').hint).toBe('given');
    expect(entry('🚀 Rocket').hint).toBeUndefined();
    entry('🚀 Rocket').onClick?.();
    await flush();
    expect(sent()).toMatchObject({ kind: 'react', name: 'rocket' });
  });

  test('without the right to react there is no tool for it', () => {
    expect(screen.queryByRole('button', { name: 'Add a reaction' })).toBeNull();
    draw(note({ can: { update: true, delete: true, react: false } }));
    expect(screen.queryByRole('button', { name: 'Add a reaction' })).toBeNull();
  });
});

describe('the menu of more', () => {
  test('a note the account wrote: copy the link, edit, delete', async () => {
    draw(note());
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link', 'Edit', '-', 'Delete']);
    entry('Copy link').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenCalledWith(note().url);
    entry('Delete').onClick?.();
    await flush();
    expect(sent()).toMatchObject({ kind: 'comment-delete', noteId: 101 });
  });

  test('Edit opens the editor on the note, and Cancel closes it', async () => {
    const { ctx, pick } = draw(note());
    await press('More');
    entry('Edit').onClick?.();
    expect(ctx.detail.editing).toBe('101');
    await flush();
    expect(pick('textarea')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(ctx.detail.editing).toBeNull();
  });

  test('the editor saves the text as the note, and shows a refusal', async () => {
    const { ctx, pick } = draw(note(), {}, { editing: '101' });
    fireEvent.change(pick('textarea'), { target: { value: 'Better' } });
    world.api.editGitlabIssue.mockResolvedValueOnce({ error: 'No' });
    await press('Update comment');
    expect(sent()).toMatchObject({ kind: 'comment-edit', noteId: 101, body: 'Better' });
    expect(ctx.detail.editing).toBe('101');
    expect(screen.getByText('No')).not.toBeNull();
    world.api.editGitlabIssue.mockResolvedValueOnce({});
    await press('Update comment');
    expect(screen.getByText('GitLab did not take the change.')).not.toBeNull();
    await press('Update comment');
    expect(ctx.detail.editing).toBeNull();
  });

  test('the description may be edited by those who may update the issue, and never deleted', async () => {
    const description = head().message;
    const { ctx } = draw(description);
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link', 'Edit']);
    entry('Edit').onClick?.();
    expect(ctx.detail.editing).toBe('description');
    await flush();
    expect(screen.getByRole('button', { name: 'Update description' })).not.toBeNull();
  });

  test('a note the account did not write has the link only; the description of an issue it may not update too', async () => {
    draw(note({ can: { update: false, delete: false, react: true } }));
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link']);
    draw(head({ can: { update: false } }).message, { can: { update: false } });
    fireEvent.click(nth(screen.getAllByRole('button', { name: 'More' }), 1));
    expect(menu().map(menuText)).toEqual(['Copy link']);
  });
});
