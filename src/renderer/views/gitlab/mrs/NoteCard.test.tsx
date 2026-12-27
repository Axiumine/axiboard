// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's description or one of its notes: who and when, the text, and what may be done with it.
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../../ui/form-dialog', () => ({ confirmDestructive: vi.fn(() => Promise.resolve(true)) }));

import { showContextMenu } from '../../../ui/context-menu';
import { ctxOf, flush, makeCtl, menuEntry, menuOf, menuText, note, renderLive, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import type { MrCtx } from './mr-actions';
import { NoteCard, cardOfDescription, cardOfNote } from './NoteCard';
import type { CardData } from './NoteCard';
import { must } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

const menuMock = vi.mocked(showContextMenu);

let world: World;
beforeEach(() => {
  world = setUpWorld();
  menuMock.mockReset();
});
afterEach(tearDownWorld);

function draw(card: (ctx: MrCtx) => CardData, extra: Parameters<typeof ctxOf>[1] = {}, compact = false) {
  const ctx = ctxOf(makeCtl().ctl, extra);
  const view = renderLive(ctx.ctl, () => <NoteCard ctx={ctx} card={card(ctx)} compact={compact} />);
  return { ...view, ctx, pick: (selector: string): HTMLElement => unchecked<HTMLElement>(view.container.querySelector(selector)) };
}

const aNote =
  (extra: Parameters<typeof note>[1] = {}) =>
  (): CardData =>
    cardOfNote(note(5, extra));
const description = (ctx: MrCtx): CardData => cardOfDescription(ctx.head, ctx.detail.me);

describe('a note', () => {
  test('says who, what, when and how it reads; the author of the merge request is told', () => {
    const { pick, container } = draw(aNote({ author: { id: 7, username: 'ann', name: 'Ann', avatar: null }, body: 'Hello', edited: true }));
    expect(pick('.pr-msg-author').textContent).toBe('ann');
    expect(pick('.pr-msg-verb').textContent).toBe('commented');
    expect(pick('.pr-msg-body').textContent).toBe('Hello');
    expect(pick('.pr-edited').textContent).toBe('edited');
    expect(pick('.pr-assoc').textContent).toBe('Author');
    expect(container.querySelector('.pr-msg--compact')).toBeNull();
    expect(container.querySelector('article')?.getAttribute('data-msg')).toBe('note:5');
  });

  test('another author, not edited, and a compact card in a thread', () => {
    const { container } = draw(aNote(), {}, true);
    expect(container.querySelector('.pr-assoc')).toBeNull();
    expect(container.querySelector('.pr-edited')).toBeNull();
    expect(container.querySelector('.pr-msg--compact')).not.toBeNull();
  });

  test('an empty note shows no body', () => {
    expect(draw(aNote({ body: '  ' })).container.querySelector('.pr-msg-body')).toBeNull();
  });

  test('a link in the text opens in the browser', () => {
    const { pick } = draw(aNote({ body: '<a href="https://x.test/">x</a>' }));
    fireEvent.click(pick('.pr-msg-body a'));
    expect(world.api.openExternal).toHaveBeenCalledWith('https://x.test/');
  });
});

describe('the description', () => {
  test('is the merge request\'s own text, "opened this"', () => {
    const { pick } = draw(description);
    expect(pick('.pr-msg-verb').textContent).toBe('opened this');
    expect(pick('.pr-msg-body').textContent).toBe('Adds **widgets**.');
    expect(document.querySelector('.pr-assoc')).toBeNull();
  });

  test('without a text says so', () => {
    expect(draw(description, { head: { description: '' } }).pick('.pr-msg-body').textContent).toBe('No description provided.');
  });
});

describe('the menu', () => {
  const open = (card: (ctx: MrCtx) => CardData, extra: Parameters<typeof ctxOf>[1] = {}) => {
    const view = draw(card, extra);
    fireEvent.click(view.pick('[title="More"]'));
    return view;
  };

  test('a note of someone else can be linked to only', () => {
    open(aNote());
    expect(menuOf(menuMock).map(menuText)).toEqual(['Copy link']);
    menuEntry(menuMock, 'Copy link').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/merge_requests/12#note_5');
  });

  test('one of your own can be edited and deleted, after asking', async () => {
    const { ctx, container } = open(aNote({ mine: true }));
    expect(menuOf(menuMock).map(menuText)).toEqual(['Copy link', 'Edit', '-', 'Delete']);
    menuEntry(menuMock, 'Delete').onClick?.();
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'note-delete', noteId: 5, confirmed: true }));
    menuEntry(menuMock, 'Edit').onClick?.();
    expect(ctx.detail.editing).toBe('note:5');
    await flush();
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  test('the description links to the page, and is edited by its author or whoever may merge, never deleted', () => {
    const zed = { id: 9, username: 'zed', name: '', avatar: null };
    open(description, { head: { canMerge: false, author: zed } });
    expect(menuOf(menuMock).map(menuText)).toEqual(['Copy link']);
    menuEntry(menuMock, 'Copy link').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenCalledWith('https://gitlab.com/acme/widgets/-/merge_requests/12');
    open(description, { head: { canMerge: true, author: zed } });
    expect(menuOf(menuMock).map(menuText)).toEqual(['Copy link', 'Edit']);
    open(description, { head: { canMerge: false } });
    expect(menuOf(menuMock).map(menuText)).toEqual(['Copy link', 'Edit']);
  });
});

describe('editing', () => {
  const edit = (card: (ctx: MrCtx) => CardData) => {
    const view = draw(card, { head: { canMerge: true }, detail: { editing: card === description ? 'description' : 'note:5' } });
    const box = (): HTMLTextAreaElement => must(view.container.querySelector<HTMLTextAreaElement>('textarea'));
    return { ...view, box };
  };

  test('a note is edited in the editor with the text it has; Update comment saves, and the edit is over', async () => {
    const { box, ctx } = edit(aNote({ mine: true }));
    expect(box().value).toBe('Note 5');
    fireEvent.change(box(), { target: { value: 'Better' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update comment' }));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'note-edit', noteId: 5, body: 'Better' }));
    expect(ctx.detail.editing).toBeNull();
  });

  test('the description is edited the same way, with its own words', async () => {
    const { box, ctx } = edit(description);
    expect(screen.getByRole('button', { name: 'Update description' })).not.toBeNull();
    fireEvent.change(box(), { target: { value: 'New text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update description' }));
    await flush();
    expect(world.api.editGitlabMergeRequest).toHaveBeenCalledWith('p1', '/code/widgets', expect.objectContaining({ kind: 'description', description: 'New text' }));
    expect(ctx.detail.editing).toBeNull();
  });

  test('a refusal is shown in the editor, which stays; Cancel ends the edit', async () => {
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ error: 'Nope' });
    const { ctx } = edit(aNote({ mine: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Update comment' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('Nope');
    expect(ctx.detail.editing).toBe('note:5');
    world.api.editGitlabMergeRequest.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'Update comment' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('GitLab did not take the change.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await flush();
    expect(ctx.detail.editing).toBeNull();
  });

  test("the preview renders the text with the page's parser", async () => {
    const { container } = edit(aNote({ mine: true }));
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    await flush();
    expect(container.querySelector('.pr-editor-preview')?.innerHTML).toBe('<p>Note 5</p>');
  });
});
