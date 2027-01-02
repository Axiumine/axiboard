// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the comments of a repository, opened from the Changes: what is chosen, for which session, the message as it
// will be, and what is said once it is in a prompt or when it is refused.
// Run: npx vitest run src/renderer/views/diff-comments/CommentsDialog.test.tsx
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { DiffCommentSession } from '../../../common/ipc/diff-comments-api';
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import { must } from '../../../../testing/must';
import { changed, DIFF, kept, mountChanges, q, qa, REPO, resetChanges, settle, type Mounted } from '../../../../testing/diff-comments-kit';
import { storeFor, tabState } from '../git-changes/changes-store';
import { commentsStore, resetStores, type KeptComment } from './comments-store';

const session = (sessionId: string, more: Partial<DiffCommentSession> = {}): DiffCommentSession => ({ sessionId, title: `Title ${sessionId}`, cli: 'claude', isHere: true, state: 'idle', ...more });
const draftDiffComments = vi.fn<(id: string | null, how: string, request: DiffCommentsRequest) => Promise<unknown>>();
const getDiffCommentSessions = vi.fn<(project: string, repo: string) => Promise<unknown>>();
const writeClipboard = vi.fn(() => Promise.resolve());
const api = { draftDiffComments, getDiffCommentSessions, writeClipboard, insertInChat: () => Promise.resolve(false) };

const dialog = (): HTMLElement => screen.getByRole('dialog');
const press = async (name: string): Promise<void> => {
  fireEvent.click(within(dialog()).getByRole('button', { name }));
  await settle();
};
const boxes = (): HTMLInputElement[] => within(dialog()).getAllByRole<HTMLInputElement>('checkbox');
const preview = (): string | undefined => dialog().querySelector('.git-comments-preview')?.textContent;
const sent = (how: string): DiffCommentsRequest => must(draftDiffComments.mock.calls.findLast((call) => call[1] === how))[2];

let view: Mounted;
let project: string;
let count = 0;
/** The Changes with these comments, and their list opened from the heading. */
async function open(comments: KeptComment[], options: Parameters<typeof mountChanges>[0] = {}): Promise<void> {
  for (const one of comments) commentsStore(project).save(one);
  view = await mountChanges({ projectId: project, api, ...options });
  const opener = q(view.body, '.git-comments-open');
  opener.focus();
  fireEvent.click(opener);
  await settle();
}

beforeEach(() => {
  project = `list-${++count}`;
  localStorage.clear();
  resetStores();
  draftDiffComments.mockReset().mockImplementation((id, how, { comments }) => Promise.resolve({ ok: true, text: `${id}: ${comments.map((one) => one.text).join(', ')}`, isAdded: how === 'type' && id === 'busy' }));
  getDiffCommentSessions.mockReset().mockResolvedValue([session('s1'), session('s2', { state: 'working', isHere: false })]);
  writeClipboard.mockClear();
});
afterEach(() => {
  resetChanges();
});

test('the heading counts the comments of the repository, and has no button without any', async () => {
  view = await mountChanges({ projectId: project, api });
  expect(view.body.querySelector('.git-comments-open')).toBeNull();
  act(() => {
    commentsStore(project).save(kept('a'));
    commentsStore(project).save(kept('b', { repo: '/work/other' }));
  });
  expect(q(view.body, '.git-comments-open').textContent).toBe('Comments (1)');
});

test('they are listed by file with where they are now, and all those not in a prompt yet are chosen', async () => {
  const other = DIFF.replaceAll('f.ts', 'a.ts');
  await open([kept('a'), kept('b', { path: 'a.ts', code: '+eleven', before: 'ten', after: 'twelve', new: [30, 30] }), kept('c', { put: { sessionId: 's1', title: 'Title s1', at: 3 } }), kept('d', { code: '+gone', more: 3 }), kept('e', { text: '', draft: 'half a thought' }), kept('f', { repo: '/work/other' })], {
    changes: [changed(), changed({ path: 'a.ts' })],
    diffs: { unstaged: { 'f.ts': DIFF, 'a.ts': other } },
  });
  expect(dialog()).toHaveAccessibleName('Comments (5)');
  expect(qa(dialog(), 'h4').map((one) => one.textContent)).toEqual(['a.ts', 'f.ts']);
  expect(boxes().map((one) => [one.checked, one.disabled])).toEqual([
    [true, false],
    [true, false],
    [false, false],
    [true, false],
    [false, true],
  ]);
  const rows = qa(dialog(), '.git-comments-row').map((one) => one.textContent);
  // The line it is on now, and not the one it was written on.
  expect(rows[0]).toContain('Line 11');
  expect(rows[2]).toContain('In the prompt of “Title s1”');
  expect(rows[3]).toContain('Outdated');
  expect(rows[3]).toContain('… 3 more');
  expect(rows[4]).toContain('Not added yet');
  expect(rows[4]).toContain('half a thought');
  expect(dialog().textContent).toContain('1 more in other repositories of this project.');
  expect(sent('copy').comments.map((one) => [one.path, one.new, one.isOutdated])).toEqual([
    ['a.ts', [11, 11], false],
    ['f.ts', [2, 2], false],
    ['f.ts', [2, 2], true],
  ]);
});

test('the message is shown before it goes, follows what is chosen, and is put in the prompt without being sent', async () => {
  await open([kept('a'), kept('b', { from: 'old.ts' })]);
  expect(getDiffCommentSessions).toHaveBeenCalledWith(project, REPO);
  expect(preview()).toBe('s1: text of a, text of b');
  expect(sent('copy')).toMatchObject({ repo: REPO, comments: [{ text: 'text of a' }, { from: 'old.ts' }] });
  expect(new Set(Object.keys(must(sent('copy').comments[0])))).toEqual(new Set(['path', 'where', 'old', 'new', 'code', 'more', 'text', 'isOutdated']));
  fireEvent.click(must(boxes()[1]));
  await settle();
  expect(preview()).toBe('s1: text of a');
  await press('Put in the prompt');
  expect(sent('type').comments).toHaveLength(1);
  expect(within(dialog()).getByRole('status')).toHaveTextContent('It is in the prompt of “Title s1”, not sent.');
  // They stay, marked, until they are removed.
  expect(
    commentsStore(project)
      .list()
      .map((one) => one.put?.title),
  ).toEqual(['Title s1', undefined]);
  expect(qa(dialog(), '.git-comments-row')[0]?.textContent).toContain('In the prompt of “Title s1”');
  expect(within(dialog()).getByRole('button', { name: 'Put in the prompt' })).toHaveFocus();
});

test('each control says which comment and which file it is for', async () => {
  const other = DIFF.replaceAll('f.ts', 'a.ts');
  await open([kept('a'), kept('b', { path: 'a.ts' })], { changes: [changed(), changed({ path: 'a.ts' })], diffs: { unstaged: { 'f.ts': DIFF, 'a.ts': other } } });
  const groups = within(dialog()).getAllByRole('group');
  expect(groups.map((one) => one.querySelector('h4')?.textContent)).toEqual(['a.ts', 'f.ts']);
  expect(must(groups[0])).toHaveAccessibleName('a.ts');
  for (const name of ['Show', 'Remove']) expect(within(must(groups[1])).getByRole('button', { name })).toHaveAccessibleDescription('Line 2');
  expect(within(dialog()).getByRole('region', { name: 'The message' })).toHaveTextContent('s1: text of b, text of a');
});

test('pressed again while it waits for the prompt to be free, it is put there once', async () => {
  await open([kept('a')]);
  const button = within(dialog()).getByRole('button', { name: 'Put in the prompt' });
  fireEvent.click(button);
  expect(within(dialog()).getByRole('status')).toHaveTextContent('Putting them in the prompt…');
  fireEvent.click(button);
  await settle();
  expect(draftDiffComments.mock.calls.filter((call) => call[1] === 'type')).toHaveLength(1);
});

test('a session is chosen: the one they last went to, if it runs, and its state is written', async () => {
  const put = (sessionId: string, at: number) => ({ put: { sessionId, title: sessionId, at } });
  await open([kept('a', put('gone', 9)), kept('b', put('s2', 5)), kept('c', put('s1', 2)), kept('d')]);
  const select = within(dialog()).getByRole<HTMLSelectElement>('combobox', { name: 'Session' });
  expect(select.value).toBe('s2');
  expect([...select.options].map((one) => one.textContent)).toEqual(['Title s1', 'Title s2 (working, in another folder)']);
  fireEvent.change(select, { target: { value: 's1' } });
  await settle();
  expect(preview()).toBe('s1: text of d');
});

test('a refusal keeps the comments and says why, and they can still be copied', async () => {
  await open([kept('a')]);
  draftDiffComments.mockImplementation((_id, how) => Promise.resolve(how === 'type' ? { error: 'The session is working.' } : { ok: true, text: 'the message', isAdded: false }));
  getDiffCommentSessions.mockResolvedValue([session('s1', { state: 'waiting' })]);
  await press('Put in the prompt');
  expect(within(dialog()).getByRole('status')).toHaveTextContent('The session is working.');
  expect(within(dialog()).queryByRole('alert')).toBeNull();
  expect(commentsStore(project).list()[0]).not.toHaveProperty('put');
  // The sessions are read again: what it does now is shown.
  expect(within(dialog()).getByRole('combobox')).toHaveTextContent('Title s1 (waiting for you)');
  await press('Copy');
  expect(writeClipboard).toHaveBeenCalledWith('s1: text of a');
  const copied = within(dialog()).getByRole('status').textContent;
  expect(copied).toBe('Copied.');
  await press('Copy');
  // Told again, as it was done again.
  expect(within(dialog()).getByRole('status')).toHaveTextContent('Copied.');
  expect(within(dialog()).getByRole('status').textContent).not.toBe(copied);
});

test('with no session running they can be copied only, and sessions that could not be read are said', async () => {
  getDiffCommentSessions.mockResolvedValue([]);
  await open([kept('a')]);
  expect(within(dialog()).queryByRole('button', { name: 'Put in the prompt' })).toBeNull();
  expect(dialog().textContent).toContain('No session of this project is running');
  expect(preview()).toBe('null: text of a');
  await press('Copy');
  expect(writeClipboard).toHaveBeenCalledWith('null: text of a');
  // A session was started meanwhile, and the user is back in this window.
  getDiffCommentSessions.mockResolvedValue([session('s1')]);
  fireEvent.focus(window);
  await settle();
  expect(preview()).toBe('s1: text of a');
  getDiffCommentSessions.mockResolvedValue({ error: 'Could not read them.' });
  fireEvent.focus(window);
  await settle();
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('Could not read them.');
  getDiffCommentSessions.mockRejectedValue(new Error('no answer'));
  fireEvent.focus(window);
  await settle();
  expect(dialog().textContent).toContain('no answer');
});

test('a message that is too long is said in its place, and goes nowhere', async () => {
  draftDiffComments.mockResolvedValue({ error: 'This message would be longer than 20,000 characters. Leave some comments out.' });
  await open([kept('a'), kept('b')]);
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('Leave some comments out.');
  for (const name of ['Put in the prompt', 'Copy']) expect(within(dialog()).getByRole('button', { name })).toBeDisabled();
  draftDiffComments.mockRejectedValue(new Error('no answer'));
  fireEvent.click(must(boxes()[1]));
  await settle();
  expect(within(dialog()).getByRole('alert')).toHaveTextContent('no answer');
  fireEvent.click(must(boxes()[0]));
  await settle();
  expect(within(dialog()).queryByRole('alert')).toBeNull();
  expect(preview()).toBe('Choose at least one comment.');
  expect(within(dialog()).getByRole('button', { name: 'Copy' })).toBeDisabled();
});

test('the answer to an older choice is not shown over the one of now', async () => {
  await open([kept('a'), kept('b')]);
  let late: (value: unknown) => void = () => {};
  draftDiffComments.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
  fireEvent.click(must(boxes()[1]));
  fireEvent.click(must(boxes()[0]));
  fireEvent.click(must(boxes()[1]));
  await settle();
  act(() => {
    late({ ok: true, text: 'too late' });
  });
  await settle();
  expect(preview()).toBe('s1: text of b');
});

test('one that was being written is added from the list, and any is removed there', async () => {
  await open([kept('a'), kept('e', { text: '', draft: ' half a thought ' }), kept('f', { draft: 'changed', put: { sessionId: 's1', title: 'x', at: 1 } })]);
  const rows = (): HTMLElement[] => qa(dialog(), '.git-comments-row');
  // One that was added and is being changed goes as it was added.
  expect(rows()[2]?.textContent).toContain('Being changed');
  fireEvent.click(within(must(rows()[1])).getByRole('button', { name: 'Add Comment' }));
  await settle();
  expect(commentsStore(project).list()[1]).toMatchObject({ text: 'half a thought' });
  expect(boxes()[1]).toBeChecked();
  expect(boxes()[1]).toHaveFocus();
  // Told once, by the region of the dialog: the one under it says nothing.
  const told = (): (string | null)[] => [within(dialog()).getByRole('status').textContent, under().textContent];
  const under = (): HTMLElement => q(view.body, '.git-section-heading [role="status"]');
  expect(told()).toEqual(['Comment added, 3 in all.', '']);
  fireEvent.click(within(must(rows()[0])).getByRole('button', { name: 'Remove' }));
  await settle();
  expect(rows()).toHaveLength(2);
  expect(boxes()[0]).toHaveFocus();
  expect(told()).toEqual(['Comment removed, 2 left.', '']);
  fireEvent.click(within(must(rows()[1])).getByRole('button', { name: 'Save Comment' }));
  expect(told()).toEqual(['Comment on line 2 saved.', '']);
  fireEvent.click(within(must(rows()[1])).getByRole('button', { name: 'Remove' }));
  expect(boxes()[0]).toHaveFocus();
  fireEvent.click(within(must(rows()[0])).getByRole('button', { name: 'Remove' }));
  // The dialog went with the last one, and its region with it.
  expect(under()).toHaveTextContent('Comment removed, none left.');
  // The last one: there is nothing left to list, and no button to open it with.
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(q(view.body, '.git-heading-right button')).toHaveFocus();
});

test('Show puts the diff of a comment on screen with the focus on it; one that is outdated has no diff to show', async () => {
  const other = DIFF.replaceAll('f.ts', 'a.ts');
  await open([kept('a', { path: 'a.ts', beyond: 0 }), kept('b', { code: '+gone' })], { changes: [changed(), changed({ path: 'a.ts', indexStatus: 'M', worktreeStatus: ' ' })], diffs: { unstaged: { 'f.ts': DIFF }, staged: { 'a.ts': other } } });
  expect(within(dialog()).getAllByRole('button', { name: 'Show' })).toHaveLength(1);
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Show' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(q(view.body, '.git-diff-pane').dataset.path).toBe('a.ts');
  expect(q(view.body, '[data-comment="a"] .git-comment-edit')).toHaveFocus();
});

test('Esc and Close end it, and the focus goes back to the button it was opened with', async () => {
  await open([kept('a')]);
  expect(dialog().contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document, { key: 'a' });
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(q(view.body, '.git-comments-open')).toHaveFocus();
  fireEvent.click(q(view.body, '.git-comments-open'));
  await settle();
  // From inside it stops there: what is behind closes with Esc too.
  const heard = vi.fn();
  document.addEventListener('keydown', heard);
  fireEvent.keyDown(within(dialog()).getByRole('button', { name: 'Close' }), { key: 'a' });
  expect(heard).toHaveBeenCalledTimes(1);
  heard.mockClear();
  fireEvent.keyDown(within(dialog()).getByRole('button', { name: 'Close' }), { key: 'Escape' });
  document.removeEventListener('keydown', heard);
  expect(heard).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(q(view.body, '.git-comments-open'));
  await settle();
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('once every change was committed the comments are all outdated, and still in the list', async () => {
  await open([kept('a')], { changes: [], diffs: {} });
  expect(qa(dialog(), '.git-comments-row')[0]?.textContent).toContain('Outdated');
  expect(sent('copy').comments[0]?.isOutdated).toBe(true);
});

test('however many comments a file has, its diff is read once', async () => {
  const files = ['a.ts', 'b.ts', 'c.ts'];
  const getProjectGitDiff = vi.fn(() => Promise.resolve({ ok: true, diff: DIFF, truncated: false, diffId: 'd' }));
  await open(
    files.flatMap((path) => [1, 2, 3, 4].map((nth) => kept(`${path}-${nth}`, { path }))),
    { changes: files.map((path) => changed({ path })), api: { ...api, getProjectGitDiff } },
  );
  expect(boxes()).toHaveLength(12);
  expect(getProjectGitDiff).toHaveBeenCalledTimes(3);
});

test('until the diffs are read nothing says where a comment is, and nothing can go', async () => {
  await open([kept('a')], { changes: [changed()], api: { ...api, getProjectGitDiff: () => new Promise(() => {}) } });
  expect(preview()).toBe('Reading the diff…');
  expect(qa(dialog(), '.git-comments-row')[0]?.textContent).not.toContain('Outdated');
  expect(within(dialog()).getByRole('button', { name: 'Copy' })).toBeDisabled();
});

test('a diff that git cannot give, or a repository that left the project, has no lines for a comment', async () => {
  await open([kept('a')], { api: { ...api, getProjectGitDiff: () => Promise.resolve({ ok: false, error: 'no' }) } });
  expect(qa(dialog(), '.git-comments-row')[0]?.textContent).toContain('Outdated');
  act(() => {
    tabState(project).repositories = null;
    storeFor({ id: project }, view.body).emit();
  });
  await settle();
  expect(qa(dialog(), '.git-comments-row')[0]?.textContent).toContain('Outdated');
});

test('when the Changes open, the comments of projects that are gone are taken away', async () => {
  const getProjectTree = vi.fn(() => Promise.resolve<{ projects: { id: string }[] } | null>({ projects: [{ id: project }] }));
  commentsStore('gone').save(kept('x'));
  await open([kept('a')], { api: { ...api, getProjectTree } });
  expect(localStorage.getItem('diffComments:gone')).toBeNull();
  expect(commentsStore(project).list()).toHaveLength(1);
  // No list of the projects, nothing to go by.
  resetChanges();
  resetStores();
  commentsStore('gone').save(kept('x'));
  getProjectTree.mockResolvedValue(null);
  await open([], { api: { ...api, getProjectTree } });
  expect(localStorage.getItem('diffComments:gone')).not.toBeNull();
});

test('the page drawn again under the open list: it follows the new view, and the focus goes back there', async () => {
  await open([kept('a'), kept('b', { path: 'g.ts' })], { changes: [changed(), changed({ path: 'g.ts' })], diffs: { unstaged: { 'f.ts': DIFF, 'g.ts': DIFF } } });
  view.redraw();
  await view.change({ unstaged: { 'f.ts': DIFF, 'g.ts': '' } });
  expect(qa(dialog(), '.git-comments-row')[1]?.textContent).toContain('Outdated');
  await press('Close');
  expect(q(view.body, '.git-comments-open')).toHaveFocus();
  fireEvent.click(q(view.body, '.git-comments-open'));
  await settle();
  view.redraw();
  fireEvent.click(must(within(dialog()).getAllByRole('button', { name: /^Show/ })[0]));
  await settle();
  expect(q(view.body, '[data-comment="a"] .git-comment-edit')).toHaveFocus();
});

test('Show while the page is being drawn again: the diff asked for is the one the new view opens with', async () => {
  await open([kept('b', { path: 'g.ts' })], { changes: [changed(), changed({ path: 'g.ts' })], diffs: { unstaged: { 'f.ts': DIFF, 'g.ts': DIFF } } });
  expect(q(view.body, '.git-diff-pane').dataset.path).toBe('f.ts');
  view.body.remove();
  await press('Show');
  expect(screen.queryByRole('dialog')).toBeNull();
  view.redraw();
  await settle();
  expect(q(view.body, '.git-diff-pane').dataset.path).toBe('g.ts');
});

test('the comments of a file are listed as its lines are, whatever was written first', async () => {
  await open([kept('last', { code: '+twelve', new: [12, 12], before: 'eleven', after: null }), kept('two'), kept('gone', { code: '+gone', new: [1, 1] }), kept('removed', { code: '-two', old: [2, 2], new: null, before: 'one', after: 'TWO' })]);
  expect(qa(dialog(), '.git-comments-row').map((one) => q(one, '.git-comment-text').textContent)).toEqual(['text of gone', 'text of removed', 'text of two', 'text of last']);
});

test('a comment of a file Git says was renamed is listed and sent under the new name', async () => {
  await open([kept('a')], { changes: [changed({ path: 'g.ts', status: 'renamed', oldPath: 'f.ts' })], diffs: { unstaged: { 'g.ts': DIFF.replaceAll('f.ts', 'g.ts') } } });
  expect(qa(dialog(), 'h4').map((one) => one.textContent)).toEqual(['g.ts']);
  expect(sent('copy').comments.map((one) => [one.path, one.from, one.isOutdated])).toEqual([['g.ts', 'f.ts', false]]);
});
