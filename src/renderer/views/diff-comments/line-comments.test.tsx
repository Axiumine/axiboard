// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Comments on the lines of the diff in the Changes: the + of each line with the mouse and the keyboard, the field and the
// card under it, where the focus goes, and what stays when the diff changes. The view is the real one.
// Run: npx vitest run src/renderer/views/diff-comments/line-comments.test.tsx
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { COMMENTS_MAX, COMMENT_MAX } from '../../../common/diff-comments';
import { must } from '../../../../testing/must';
import { commentsStore, resetStores } from './comments-store';
import { above, button, changed, DIFF, field, kept, list, mountChanges, plus, q, qa, resetChanges, rowMenu, settle, type, write } from '../../../../testing/diff-comments-kit';

beforeEach(() => {
  localStorage.clear();
  resetStores();
});
afterEach(() => {
  resetChanges();
  vi.restoreAllMocks();
});

test('every line has a +, those that did not change too, and the note about the end of the file none', async () => {
  const view = await mountChanges();
  expect(qa(view.body, '.git-dl-add').map((one) => one.getAttribute('aria-label'))).toEqual(['Comment on line 1', 'Comment on removed line 2', 'Comment on added line 2', 'Comment on line 3', 'Comment on line 10', 'Comment on added line 11', 'Comment on added line 12']);
  // The text of the line is what it is described by.
  expect(plus(view, 6)).toHaveAccessibleDescription('TWO');
  expect(q(view.body, '.git-dl.eof').querySelector('button')).toBeNull();
});

test('a comment on a line that did not change: written, added, and the focus is back on the +', async () => {
  const view = await mountChanges();
  fireEvent.click(plus(view, 4));
  expect(field(view)).toHaveFocus();
  expect(field(view)).toHaveAccessibleName('Comment on line 1');
  expect(field(view).maxLength).toBe(COMMENT_MAX);
  expect(button(view, 'Add Comment')).toBeDisabled();
  // Nothing is kept until something is written.
  expect(list(view)).toEqual([]);
  type(view, 'Why one?');
  expect(field(view)).toHaveFocus();
  expect(list(view)).toMatchObject([{ path: 'f.ts', repo: '/work/shop', where: 'unstaged', text: '', draft: 'Why one?', code: ' one', old: [1, 1], new: [1, 1] }]);
  fireEvent.click(button(view, 'Add Comment'));
  expect(list(view)).toMatchObject([{ text: 'Why one?' }]);
  expect(list(view)[0]).not.toHaveProperty('draft');
  expect(above(view)).toBe('4');
  expect(q(view.body, '.git-comment-text').textContent).toBe('Why one?');
  expect(q(view.body, '.git-comment').getAttribute('aria-label')).toBe('Comment on line 1');
  expect(plus(view, 4)).toHaveFocus();
});

test('with the keyboard: one stop of Tab, arrows, Shift and arrows for more lines, Enter, and Esc to start over', async () => {
  const view = await mountChanges();
  const stops = (): string[] => qa(view.body, '.git-dl-add[tabindex="0"]').map((one) => must(one.closest<HTMLElement>('.git-dl')).dataset.line ?? '');
  expect(stops()).toEqual(['4']);
  plus(view, 4).focus();
  const press = (key: string, more: KeyboardEventInit = {}): boolean => fireEvent.keyDown(must(document.activeElement), { key, ...more });
  // The first line has none above it.
  press('ArrowUp');
  expect(plus(view, 4)).toHaveFocus();
  expect(press('ArrowDown')).toBe(false);
  expect(plus(view, 5)).toHaveFocus();
  expect(stops()).toEqual(['5']);
  press('ArrowDown', { shiftKey: true });
  press('ArrowDown', { shiftKey: true });
  expect(plus(view, 7)).toHaveAccessibleName('Comment on 3 lines, to line 3');
  expect(qa(view.body, '.git-dl.in-range').map((one) => one.dataset.line)).toEqual(['5', '6', '7']);
  // A comment is in one hunk: Shift does not go past its end, an arrow alone does.
  press('ArrowDown', { shiftKey: true });
  expect(plus(view, 7)).toHaveFocus();
  // Esc drops the lines chosen and goes no further; with none chosen it is left to the page.
  const heard = vi.fn();
  document.addEventListener('keydown', heard);
  press('Escape');
  expect(qa(view.body, '.git-dl.in-range')).toHaveLength(0);
  expect(heard).not.toHaveBeenCalled();
  press('Escape');
  expect(heard).toHaveBeenCalledTimes(1);
  // What the page does with the arrows and a key held is not touched.
  expect(press('ArrowDown', { metaKey: true })).toBe(true);
  expect(press('a')).toBe(true);
  document.removeEventListener('keydown', heard);
  press('ArrowDown');
  expect(plus(view, 9)).toHaveFocus();
  press('ArrowUp');
  press('ArrowUp', { shiftKey: true });
  // Enter on a button is a click.
  fireEvent.click(plus(view, 6));
  expect(field(view)).toHaveAccessibleName('Comment on lines 2–3');
  expect(above(view)).toBe('7');
  type(view, 'Both');
  fireEvent.keyDown(field(view), { key: 'Enter', metaKey: true });
  expect(list(view)).toMatchObject([{ code: '+TWO\n three', old: [3, 3], new: [2, 3], text: 'Both' }]);
  // The lines are still chosen: the + with the focus says so, though they were chosen from the last to the first.
  expect(plus(view, 7)).toHaveFocus();
  expect(plus(view, 7)).toHaveAccessibleName('Comment on 2 lines, to line 3');
});

test('Esc in the field cancels, stops there, and leaves nothing behind', async () => {
  const view = await mountChanges();
  const heard = vi.fn();
  document.addEventListener('keydown', heard);
  fireEvent.click(plus(view, 5));
  fireEvent.keyDown(field(view), { key: 'Escape' });
  expect(view.body.querySelector('.git-comment')).toBeNull();
  expect(plus(view, 5)).toHaveFocus();
  fireEvent.click(plus(view, 5));
  type(view, 'half a thought');
  // Keys of an input method that is composing are its own.
  fireEvent.keyDown(field(view), { key: 'Escape', isComposing: true });
  expect(field(view).value).toBe('half a thought');
  heard.mockClear();
  fireEvent.keyDown(field(view), { key: 'Escape' });
  expect(heard).not.toHaveBeenCalled();
  expect(list(view)).toEqual([]);
  expect(plus(view, 5)).toHaveFocus();
  // Enter alone is a new line, and Cmd/Ctrl+Enter with nothing written does nothing.
  fireEvent.click(plus(view, 5));
  expect(fireEvent.keyDown(field(view), { key: 'Enter' })).toBe(true);
  fireEvent.keyDown(field(view), { key: 'Enter', ctrlKey: true });
  expect(field(view)).toHaveFocus();
  document.removeEventListener('keydown', heard);
});

test('a comment is edited and removed; an edit that is cancelled changes nothing', async () => {
  const view = await mountChanges();
  write(view, 6, 'First words');
  commentsStore(view.projectId).save({ ...must(list(view)[0]), put: { sessionId: 's', title: 'Fix the cart', at: 1 } });
  await settle();
  expect(q(view.body, '.git-comment-head').textContent).toContain('In the prompt of “Fix the cart”');
  fireEvent.click(button(view, 'Edit'));
  expect(field(view)).toHaveFocus();
  expect(field(view).value).toBe('First words');
  type(view, 'Other words');
  fireEvent.click(button(view, 'Cancel'));
  expect(list(view)).toMatchObject([{ text: 'First words', put: { title: 'Fix the cart' } }]);
  expect(button(view, 'Edit')).toHaveFocus();
  fireEvent.click(button(view, 'Edit'));
  type(view, '  Other words \n');
  fireEvent.click(button(view, 'Save Comment'));
  // What is in the prompt is not this text any more.
  expect(list(view)).toMatchObject([{ text: 'Other words' }]);
  expect(list(view)[0]).not.toHaveProperty('put');
  fireEvent.click(button(view, 'Remove'));
  expect(list(view)).toEqual([]);
  expect(plus(view, 6)).toHaveFocus();
});

test('what was being written is there when the view opens again, and takes no focus', async () => {
  const first = await mountChanges();
  fireEvent.click(plus(first, 6));
  type(first, 'half a thought');
  // The user goes to another tab.
  field(first).blur();
  await settle();
  resetChanges();
  resetStores();
  const again = await mountChanges({ projectId: first.projectId });
  expect(field(again).value).toBe('half a thought');
  expect(field(again)).not.toHaveFocus();
  // The + of the same lines goes to that field, and opens no other.
  fireEvent.click(plus(again, 6));
  expect(field(again)).toHaveFocus();
  expect(qa(again.body, '.git-comment')).toHaveLength(1);
});

test('the lines picked to be staged are still picked, and can take a comment from the first to the last', async () => {
  const view = await mountChanges();
  const gutter = (index: number): HTMLElement => q(view.body, `.git-dl[data-index="${index}"] .git-dl-gutter`);
  expect(view.body.querySelector('.git-pick-comment')).toBeNull();
  // The + is not the gutter: it picks nothing.
  fireEvent.mouseDown(plus(view, 6));
  expect(qa(view.body, '.git-dl.picked')).toHaveLength(0);
  fireEvent.mouseDown(gutter(5));
  fireEvent.mouseUp(document);
  expect(button(view, 'Comment on 1 Line')).toBeEnabled();
  fireEvent.mouseDown(gutter(6));
  fireEvent.mouseUp(document);
  expect(button(view, 'Stage 2 Selected Lines')).toBeEnabled();
  fireEvent.click(button(view, 'Comment on 2 Lines'));
  expect(field(view)).toHaveFocus();
  expect(above(view)).toBe('6');
  fireEvent.click(button(view, 'Cancel'));
  fireEvent.mouseDown(gutter(10));
  fireEvent.mouseUp(document);
  expect(button(view, 'Comment: pick in one hunk')).toBeDisabled();
});

test('the right-click menu has the comment too, for the line under it, the text selected or the lines picked', async () => {
  const view = await mountChanges();
  const labels = (target: Element): string[] => rowMenu(target).map((one) => one.label ?? '—');
  const run = (target: Element, label: string): void => {
    const item = must(rowMenu(target).find((one) => one.label === label));
    act(() => {
      item.onClick?.();
    });
  };
  // A line that did not change has nothing to stage but its hunk.
  expect(labels(q(view.body, '.git-dl[data-line="4"] .git-dl-text'))).toEqual(['Stage Hunk', '—', 'Comment on Line']);
  expect(labels(q(view.body, '.git-hunk-range'))).toEqual(['Stage Hunk']);
  run(q(view.body, '.git-dl[data-line="4"] .git-dl-text'), 'Comment on Line');
  expect(field(view)).toHaveFocus();
  // In the field the menu is the field's own.
  expect(rowMenu(field(view))).toEqual([]);
  fireEvent.click(button(view, 'Cancel'));
  const selection = must(document.getSelection());
  selection.setBaseAndExtent(q(view.body, '.git-dl[data-line="4"] .git-dl-text'), 0, q(view.body, '.git-dl[data-line="7"] .git-dl-text'), 1);
  run(q(view.body, '.git-dl[data-line="5"] .git-dl-text'), 'Comment on Selection (4 Lines)');
  expect(above(view)).toBe('7');
  fireEvent.click(button(view, 'Cancel'));
  selection.setBaseAndExtent(q(view.body, '.git-dl[data-line="4"] .git-dl-text'), 0, q(view.body, '.git-dl[data-line="10"] .git-dl-text'), 1);
  expect(rowMenu(q(view.body, '.git-dl[data-line="5"] .git-dl-text')).at(-1)).toMatchObject({ label: 'Comment: select in one hunk', disabled: true });
  selection.removeAllRanges();
  fireEvent.mouseDown(q(view.body, '.git-dl[data-index="5"] .git-dl-gutter'));
  fireEvent.mouseUp(document);
  expect(labels(q(view.body, '.git-dl[data-line="7"] .git-dl-text'))).toEqual(['Stage Selection', 'Stage Hunk', '—', 'Clear Selection', '—', 'Comment on Line']);
});

test('a diff that cannot be staged in parts is read and commented by lines, with no button to stage', async () => {
  const renamed = DIFF.replace('--- a/f.ts', 'similarity index 90%\nrename from old.ts\nrename to f.ts\n--- a/old.ts');
  for (const [name, options] of Object.entries({
    renamed: { diffs: { unstaged: renamed }, change: { oldPath: 'old.ts' } },
    'too long': { diffs: { unstaged: DIFF }, truncated: true },
    Mercurial: { diffs: { unstaged: DIFF }, projectId: 'hg:p-hg' },
  })) {
    localStorage.clear();
    resetStores();
    const view = await mountChanges(options);
    expect(view.body.querySelector('.git-hunks'), name).not.toBeNull();
    expect(view.body.querySelector('.git-hunk-act, .git-pick-act, .git-dl[data-index]'), name).toBeNull();
    const line = q(view.body, '.git-dl.add');
    fireEvent.mouseDown(q(line, '.git-dl-gutter'));
    expect(qa(view.body, '.picked'), name).toHaveLength(0);
    expect(
      rowMenu(q(line, '.git-dl-text')).map((one) => one.label),
      name,
    ).toEqual(['Comment on Line']);
    expect(rowMenu(q(view.body, '.git-hunk-range')), name).toEqual([]);
    fireEvent.click(q(line, '.git-dl-add'));
    type(view, name);
    fireEvent.click(button(view, 'Add Comment'));
    // Kept by the project, and not by one of its two kinds of repository.
    expect(commentsStore(view.projectId.replace('hg:', '')).list(), name).toMatchObject([{ text: name, ...(name === 'renamed' && { from: 'old.ts' }) }]);
    resetChanges();
  }
});

test('a binary file, a conflict and a submodule take none', async () => {
  const submodule = 'diff --git a/f.ts b/f.ts\nindex 1..2 160000\n--- a/f.ts\n+++ b/f.ts\n@@ -1 +1 @@\n-Subproject commit 1\n+Subproject commit 2\n';
  for (const diff of ['diff --git a/f.ts b/f.ts\nBinary files a/f.ts and b/f.ts differ\n', 'diff --cc f.ts\n--- a/f.ts\n+++ b/f.ts\n@@@ -1,1 -1,1 +1,1 @@@\n++a\n', submodule]) {
    const view = await mountChanges({ diffs: { unstaged: diff } });
    expect(view.body.querySelector('.git-dl-add')).toBeNull();
    // A submodule is still staged from the menu.
    const line = view.body.querySelector('.git-dl.add');
    if (line) expect(rowMenu(line).map((one) => one.label)).toEqual(['Stage Selection', 'Stage Hunk']);
    resetChanges();
  }
});

test('a comment goes with its lines when the diff changes, and the words being written keep the focus', async () => {
  const view = await mountChanges();
  write(view, 6, 'On TWO');
  fireEvent.click(plus(view, 11));
  type(view, 'half a thought');
  field(view).setSelectionRange(4, 4);
  await view.change({ unstaged: DIFF.replace('@@ -1,3 +1,3 @@\n one', '@@ -1,3 +1,5 @@\n+zero\n+half\n one').replace('@@ -10,1 +10,3 @@\n ten', '@@ -10,1 +12,4 @@\n+nine\n ten') });
  expect(above(view)).toBe('8');
  expect(q(view.body, '.git-comment-text').textContent).toBe('On TWO');
  // By the number its line has now, as in the list and in the message.
  expect(q(view.body, '.git-comment-head').textContent).toBe('Line 4');
  expect(q(view.body, '.git-comment').getAttribute('aria-label')).toBe('Comment on line 4');
  expect(field(view)).toHaveAccessibleName('Comment on line 15');
  expect(field(view)).toHaveFocus();
  expect(field(view).value).toBe('half a thought');
  expect(field(view).selectionStart).toBe(4);
});

test('a comment whose lines are gone stays over the diff with its code, and says it is outdated', async () => {
  const view = await mountChanges();
  write(view, 6, 'On TWO');
  fireEvent.click(plus(view, 5));
  type(view, 'On two');
  await view.change({ unstaged: 'diff --git a/f.ts b/f.ts\n--- a/f.ts\n+++ b/f.ts\n@@ -10,1 +10,3 @@\n ten\n+eleven\n+twelve\n' });
  const [card, writing] = qa(view.body, '.git-comments-outdated .git-comment');
  expect(must(card).textContent).toContain('Outdated');
  expect(q(must(card), 'pre').textContent).toBe('+TWO');
  // The words being written went there too, with the focus.
  expect(q(must(writing), 'textarea')).toHaveFocus();
  fireEvent.click(q(must(card), '.git-comment-remove'));
  // No line to go back to: the first + of the diff.
  expect(q(view.body, '.git-dl-add[tabindex="0"]')).toHaveFocus();
  expect(list(view)).toHaveLength(1);
});

test('the page drawn again under the user takes nothing away: not a field just opened, nor the words, the caret or the focus', async () => {
  const view = await mountChanges();
  plus(view, 6).focus();
  view.redraw();
  expect(plus(view, 6)).toHaveFocus();
  fireEvent.click(plus(view, 6));
  view.redraw();
  expect(field(view)).toHaveFocus();
  type(view, 'Read the rate');
  field(view).setSelectionRange(5, 8);
  fireEvent.select(field(view));
  view.redraw();
  expect(field(view)).toHaveFocus();
  expect(field(view).value).toBe('Read the rate');
  expect([field(view).selectionStart, field(view).selectionEnd]).toEqual([5, 8]);
  fireEvent.click(button(view, 'Add Comment'));
  for (const name of ['Edit', 'Remove']) {
    button(view, name).focus();
    view.redraw();
    expect(button(view, name)).toHaveFocus();
  }
  // Opened again, it is written from its end.
  fireEvent.click(button(view, 'Edit'));
  expect(field(view).selectionStart).toBe('Read the rate'.length);
  for (const name of ['Save Comment', 'Cancel']) {
    button(view, name).focus();
    view.redraw();
    expect(button(view, name)).toHaveFocus();
  }
});

test('the page drawn again leaves the focus where the user took it, and where nothing of the view had it', async () => {
  const view = await mountChanges();
  const other = document.createElement('input');
  document.body.appendChild(other);
  fireEvent.click(plus(view, 6));
  other.focus();
  view.redraw();
  expect(other).toHaveFocus();
  await settle();
  other.blur();
  view.redraw();
  expect(document.body).toHaveFocus();
  // A button with no id of its own is not looked for.
  q(view.body, '.git-hunk-act').focus();
  view.redraw();
  expect(document.body).toHaveFocus();
  // Another window in front takes nothing away.
  fireEvent.click(plus(view, 6));
  fireEvent.blur(field(view));
  await settle();
  view.redraw();
  expect(field(view)).toHaveFocus();
});

test('the other side of a file is read with it, as a comment must know how many places there are like its own, and nothing more when it has none', async () => {
  const both = changed({ indexStatus: 'M' });
  const getProjectGitDiff = vi.fn<(...asked: string[]) => Promise<unknown>>(() => Promise.resolve({ ok: true, diff: DIFF, diffId: 'd' }));
  const sides = (): (string | undefined)[] => getProjectGitDiff.mock.calls.map((call) => call[3]);
  const view = await mountChanges({ changes: [both], api: { getProjectGitDiff } });
  expect(new Set(sides())).toEqual(new Set(['staged', 'unstaged']));
  act(() => {
    commentsStore(view.projectId).save(kept('a'));
  });
  await settle();
  expect(sides()).toHaveLength(2);
  getProjectGitDiff.mockClear();
  await mountChanges({ changes: [changed()], api: { getProjectGitDiff } });
  expect(sides()).toEqual(['unstaged']);
});

test('in a file that is in part staged a comment does not go to the function like its own that is staged', async () => {
  const both = changed({ indexStatus: 'M' });
  const body = (start: number, ...lines: string[]): string => ['diff --git a/f.ts b/f.ts', '--- a/f.ts', '+++ b/f.ts', `@@ -${start - 1},1 +${start - 1},${lines.length + 1} @@`, ' top', ...lines.map((line) => `+${line}`), ''].join('\n');
  const [a, b] = [body(5, 'a(x) {', 'if (!x) {', 'return;'), body(20, 'b(x) {', 'if (!x) {', 'return;')];
  const view = await mountChanges({ changes: [both], diffs: { unstaged: b, staged: a } });
  fireEvent.click(must(qa(view.body, '.git-file-row').find((row) => row.dataset.key?.startsWith('unstaged'))));
  await settle();
  write(view, 6, 'On the guard of b');
  expect(list(view)).toMatchObject([{ nth: [0, 1], beyond: 1, new: [21, 21] }]);
  await view.change({ unstaged: body(20, 'b(x) {', 'return;'), staged: a }, [both]);
  expect(q(view.body, '.git-comments-outdated .git-comment').textContent).toContain('On the guard of b');
});

test('a comment is under its line while the other side is still being read', async () => {
  const both = changed({ indexStatus: 'M' });
  const answers = new Map<string, (answer: unknown) => void>();
  const getProjectGitDiff = (...[, , , side]: string[]): Promise<unknown> => new Promise((resolve) => answers.set(String(side), resolve));
  const view = await mountChanges({ changes: [both], api: { getProjectGitDiff } });
  const [shown = ''] = answers.keys();
  answers.get(shown)?.({ ok: true, diff: DIFF, diffId: 'd' });
  await settle();
  write(view, 6, 'On TWO');
  expect(above(view)).toBe('6');
  expect(plus(view, 6)).toHaveFocus();
  expect(list(view)[0]).not.toHaveProperty('beyond');
  act(() => {
    commentsStore(view.projectId).save(kept('gone', { where: shown === 'staged' ? 'staged' : 'unstaged', code: '+gone', draft: 'half' }));
  });
  // One that is not there stays in sight only while it is being written: the other side may have it.
  expect(q(view.body, '.git-comments-outdated textarea')).toHaveValue('half');
});

test('a line that is staged takes its comment to the other side, and is looked for there before it is called outdated', async () => {
  const both = changed({ indexStatus: 'M' });
  const view = await mountChanges();
  write(view, 6, 'On TWO');
  const rest = 'diff --git a/f.ts b/f.ts\n--- a/f.ts\n+++ b/f.ts\n@@ -10,1 +10,3 @@\n ten\n+eleven\n+twelve\n';
  await view.change({ unstaged: rest, staged: DIFF }, [both]);
  // On the side on screen now it is not, and nothing says it is gone.
  expect(view.body.querySelector('.git-comment')).toBeNull();
  fireEvent.click(must(qa(view.body, '.git-file-row').find((row) => row.dataset.key?.startsWith('staged'))));
  await settle();
  expect(q(view.body, '.git-comment-text').textContent).toBe('On TWO');
  expect(above(view)).toBe('6');
});

test('when nothing more can be kept it is said, and the words stay on screen', async () => {
  const view = await mountChanges();
  const store = commentsStore(view.projectId);
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  fireEvent.click(plus(view, 6));
  type(view, 'half a thought');
  expect(field(view).value).toBe('half a thought');
  expect(screen.getByRole('alert')).toHaveTextContent(/not saved/);
  full.mockRestore();
  type(view, 'half a thought more');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(button(view, 'Cancel'));
  // Another window filled the project up while this one had the field open.
  fireEvent.click(plus(view, 6));
  act(() => {
    for (let i = 0; i < COMMENTS_MAX; i++) store.save(kept(`c${i}`, { path: 'other.ts' }));
  });
  type(view, 'one too many');
  expect(field(view).value).toBe('one too many');
  expect(field(view)).toHaveFocus();
  fireEvent.click(button(view, 'Add Comment'));
  expect(field(view).value).toBe('one too many');
  expect(screen.getByRole('alert')).toHaveTextContent(/200 comments/);
  // Another line leaves these words alone.
  fireEvent.click(plus(view, 10));
  expect(field(view).value).toBe('one too many');
  expect(field(view)).toHaveFocus();
  act(() => {
    store.remove('c0');
  });
  fireEvent.click(button(view, 'Add Comment'));
  expect(store.list().at(-1)).toMatchObject({ text: 'one too many' });
  expect(store.list()).toHaveLength(COMMENTS_MAX);
});
