// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's description or one of its comments: its header, its text, its reactions, and the menus of what the account may do.
import { act, fireEvent, screen } from '@testing-library/react';
import DOMPurify from 'dompurify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ctxOf, flush, head, makeCtl, menuEntry, menuOf, menuText, message, renderLive, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import type { HeadExtra, Rig, World } from '../../../../testing/issues-kit';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry, MenuItem } from '../../ui/menu-model';
import { confirmDestructive } from '../../ui/form-dialog';
import { IssueComment, REACTIONS } from './IssueComment';
import type { Message } from './model';
import { must } from '../../../../testing/must';
import { exactly } from '../../../../testing/test-dom';

vi.mock('../../ui/context-menu', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ui/context-menu')>()), showContextMenu: vi.fn() }));
vi.mock('../../ui/form-dialog', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ui/form-dialog')>()), confirmDestructive: vi.fn() }));

let world: World;
let rig: Rig;
beforeEach(() => {
  world = setUpWorld();
  rig = makeCtl();
  vi.mocked(confirmDestructive).mockResolvedValue(true);
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
  Reflect.deleteProperty(window, 'DOMPurify');
});

const comment = (extra: Partial<Message> = {}): Message => message('C1', { author: 'bob', body: 'A comment', ...extra });

function draw(target: Message, headExtra: HeadExtra = {}, detail = {}) {
  const ctx = ctxOf(rig.ctl, { head: headExtra, detail });
  const view = renderLive(rig.ctl, () => <IssueComment ctx={ctx} message={target} />);
  const pick = (selector: string): HTMLElement => must(view.container.querySelector<HTMLElement>(selector));
  return { ...view, ctx, pick, header: (): string => pick('.pr-msg-head').textContent };
}

/** The entries the last menu was shown with, by label. */
const menu = (): MenuItem[] => menuOf(vi.mocked(showContextMenu));
/** A row of a menu that is there: none of the falsy stand-ins a menu may hold. */
const itemOf = (row: MenuEntry): MenuItem => must(row || null, 'the menu row');
const entry = (label: string): MenuItem => menuEntry(vi.mocked(showContextMenu), label);
const press = async (title: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name: title }));
  await flush();
};

describe('the header', () => {
  test('the description says "opened this", with no Author badge', () => {
    const { header } = draw(head().message);
    expect(header()).toContain('ann');
    expect(header()).toContain('opened this');
    expect(header()).not.toContain('Author');
  });

  test('a comment says "commented"; the issue\'s author gets the Author badge, another person does not', () => {
    expect(draw(comment()).header()).toContain('commented');
    expect(draw(comment()).header()).not.toContain('Author');
    expect(draw(comment({ author: 'ann' })).header()).toContain('Author');
  });

  test('a known role is a badge, an unknown one is not', () => {
    expect(draw(comment({ association: 'FIRST_TIME_CONTRIBUTOR' })).header()).toContain('First-time contributor');
    expect(draw(comment({ association: 'NONE' })).header()).not.toContain('NONE');
    expect(draw(comment({ association: 'NONE' })).container.querySelectorAll('.pr-assoc')).toHaveLength(0);
  });

  test('an edited comment says so', () => {
    const { pick } = draw(comment({ editedAt: '2026-01-03T00:00:00Z' }));
    expect(pick('.pr-edited').title).toBe('Edited 2026-01-03T00:00:00Z');
    expect(draw(comment()).container.querySelector('.pr-edited')).toBeNull();
  });
});

describe('the text', () => {
  test('is shown as GitHub renders it, and a link in it opens in the browser', () => {
    Object.assign(window, { DOMPurify: DOMPurify(window) });
    const { pick } = draw(comment({ bodyHtml: '<p>See <a href="https://x.test/page">this</a></p>' }));
    const link = pick('.pr-msg-body a');
    fireEvent.click(link);
    expect(world.api.openExternal).toHaveBeenCalledWith('https://x.test/page');
  });

  test('without DOMPurify it falls back to the plain text', () => {
    expect(draw(comment({ body: 'plain words' })).pick('.pr-msg-body').textContent).toBe('plain words');
  });

  test('an empty description says there is none; an empty comment draws nothing', () => {
    expect(draw(message('I1', { body: '  ' })).pick('.pr-muted').textContent).toBe('No description provided.');
    expect(draw(comment({ body: '' })).container.querySelector('.pr-msg-body')).toBeNull();
  });

  test('a hidden comment says why, and "Show it" shows it', () => {
    const { pick, ctx, container } = draw(comment({ minimized: 'OFF_TOPIC' }));
    expect(pick('.pr-msg-hidden').textContent).toBe('This comment was hidden as OFF TOPIC. Show it');
    expect(container.querySelector('.pr-msg-body')).toBeNull();
    fireEvent.click(screen.getByText('Show it'));
    expect(ctx.detail.shown.has('C1')).toBe(true);
    expect(container.querySelector('.pr-msg-hidden')).toBeNull();
    expect(pick('.pr-msg-body').textContent).toBe('A comment');
  });
});

describe('the reactions', () => {
  const reactions = [
    { content: 'HEART', count: 2, mine: true },
    { content: 'EYES', count: 1, mine: false },
    { content: 'UNKNOWN', count: 4, mine: false },
  ];

  test('chips show the emoji and the count; mine is pressed', () => {
    const { container } = draw(comment({ reactions }));
    const chips = [...container.querySelectorAll<HTMLButtonElement>('.pr-reaction')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['❤️2', '👀1', 'UNKNOWN4']);
    expect(chips.map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(chips[0]?.className).toContain('mine');
    expect(chips[0]?.title).toBe('Take your reaction back');
    expect(chips[1]?.title).toBe('React too');
  });

  test('no chips without reactions', () => {
    expect(draw(comment()).container.querySelector('.pr-reactions')).toBeNull();
  });

  test('they are off when the account may not react', () => {
    const { container } = draw(comment({ reactions, can: { update: false, delete: false, minimize: false, react: false } }));
    expect([...container.querySelectorAll<HTMLButtonElement>('.pr-reaction')].every((chip) => chip.disabled)).toBe(true);
  });

  test('a click gives a reaction or takes it back', async () => {
    const { container } = draw(comment({ reactions }));
    const [mine, other] = exactly(2, [...container.querySelectorAll<HTMLButtonElement>('.pr-reaction')]);
    fireEvent.click(other);
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'react', subjectId: 'C1', content: 'EYES' });
    fireEvent.click(mine);
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'unreact', subjectId: 'C1', content: 'HEART' });
  });

  test('the menu of a new reaction has the eight of GitHub, the given ones hinted', async () => {
    draw(comment({ reactions }));
    await press('Add a reaction');
    expect(menu()).toHaveLength(8);
    expect(menu().map(menuText)).toEqual(REACTIONS.map(([, emoji, name]) => `${emoji} ${name}`));
    expect(entry('❤️ Heart').hint).toBe('given');
    expect(entry('👍 +1').hint).toBeUndefined();
    entry('🚀 Rocket').onClick?.();
    entry('❤️ Heart').onClick?.();
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'react', subjectId: 'C1', content: 'ROCKET' });
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'unreact', subjectId: 'C1', content: 'HEART' });
  });

  test('without the right to react there is no menu for it', () => {
    draw(comment({ can: { update: false, delete: false, minimize: false, react: false } }));
    expect(screen.queryByRole('button', { name: 'Add a reaction' })).toBeNull();
  });
});

describe('the More menu', () => {
  test('copies the link; with every right on a comment it also edits, hides and deletes', async () => {
    const { ctx } = draw(comment());
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link', 'Edit', 'Hide', '-', 'Delete']);
    entry('Copy link').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenCalledWith(comment().url);
    expect(entry('Delete').danger).toBe(true);
    expect(must(entry('Hide').submenu).map((item) => menuText(itemOf(item)))).toEqual(['Spam', 'Abuse', 'Off topic', 'Outdated', 'Duplicate', 'Resolved']);
    act(() => {
      entry('Edit').onClick?.();
    });
    expect(ctx.detail.editing).toBe('C1');
  });

  test('a reason hides the comment', async () => {
    draw(comment());
    await press('More');
    itemOf(entry('Hide').submenu?.[2]).onClick?.();
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'comment-hide', id: 'C1', reason: 'OFF_TOPIC' });
  });

  test('a hidden comment can be shown again', async () => {
    draw(comment({ minimized: 'SPAM' }));
    await press('More');
    expect(entry('Hide')).toEqual({});
    entry('Show comment').onClick?.();
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'comment-unhide', id: 'C1' });
  });

  test('Delete asks first, and goes through only when told so', async () => {
    draw(comment());
    await press('More');
    vi.mocked(confirmDestructive).mockResolvedValueOnce(false);
    entry('Delete').onClick?.();
    await flush();
    expect(world.api.editIssue).not.toHaveBeenCalled();
    entry('Delete').onClick?.();
    await flush();
    expect(confirmDestructive).toHaveBeenCalledWith('Delete this comment? It cannot be undone.');
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'comment-delete', type: 'issue', id: 'C1' });
  });

  test('without rights the menu only copies the link', async () => {
    draw(comment({ can: { update: false, delete: false, minimize: false, react: true } }));
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link']);
  });

  test('the description may be edited but neither hidden nor deleted', async () => {
    draw(head().message);
    await press('More');
    expect(menu().map(menuText)).toEqual(['Copy link', 'Edit']);
  });
});

describe('editing', () => {
  const editor = (container: HTMLElement) => must(container.querySelector<HTMLElement>('.pr-editor'));

  test('a comment opens an editor with its text and "Update comment"', () => {
    const { container } = draw(comment(), {}, { editing: 'C1' });
    expect(editor(container).getAttribute('data-editor')).toBe('edit:C1');
    expect(must(container.querySelector<HTMLTextAreaElement>('textarea')).value).toBe('A comment');
    expect(screen.getByRole('button', { name: 'Update comment' })).toBeInTheDocument();
    expect(container.querySelector('.pr-reactions')).toBeNull();
  });

  test('the description says "Update description"', () => {
    draw(head().message, {}, { editing: 'I1' });
    expect(screen.getByRole('button', { name: 'Update description' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Describe the issue')).toBeInTheDocument();
  });

  test('saving sends the text and ends the edit', async () => {
    const { ctx, container } = draw(comment(), {}, { editing: 'C1' });
    fireEvent.change(must(container.querySelector<HTMLTextAreaElement>('textarea')), { target: { value: 'New words' } });
    await press('Update comment');
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'comment-edit', type: 'issue', id: 'C1', body: 'New words' });
    expect(ctx.detail.editing).toBeNull();
  });

  test("saving the description sends it as the issue's body", async () => {
    draw(head().message, {}, { editing: 'I1' });
    await press('Update description');
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'body', issueId: 'I1', body: 'The cart breaks' });
  });

  test.each([
    ["GitHub's own words", { error: 'Resource not accessible' }, 'Resource not accessible'],
    ['words of its own when there are none', { ok: false }, 'GitHub did not take the change.'],
  ])('a refusal shows %s in the editor and keeps the edit open', async (_name, answer, words) => {
    world.api.editIssue.mockResolvedValue(answer);
    const { ctx, container } = draw(comment(), {}, { editing: 'C1' });
    await press('Update comment');
    expect(container.querySelector('.pr-editor-error')?.textContent).toBe(words);
    expect(ctx.detail.editing).toBe('C1');
  });

  test('Cancel ends the edit', () => {
    const { ctx, container } = draw(comment(), {}, { editing: 'C1' });
    fireEvent.click(must(container.querySelector<HTMLElement>('[data-editor-act="cancel"]')));
    expect(ctx.detail.editing).toBeNull();
    expect(container.querySelector('.pr-editor')).toBeNull();
  });

  test('the preview is asked of GitHub for the shown remote', async () => {
    const { container } = draw(comment(), {}, { editing: 'C1' });
    fireEvent.click(must(container.querySelector<HTMLElement>('[data-mode="preview"]')));
    await flush();
    expect(world.api.renderPullRequestMarkdown).toHaveBeenCalledWith('p1', PATH, { text: 'A comment' });
  });
});
