// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on a diff for who uses them with the keyboard or a screen reader: the keys that go far in a long diff, what
// is told of what was done, and nothing that has the focus left under the title. The view is the real one.
// Run: npx vitest run src/renderer/views/diff-comments/line-access.test.tsx
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { CommentsTold } from './CommentsButton';
import { commentsStore, resetStores } from './comments-store';
import { button, field, mountChanges, plus, q, resetChanges, type, write } from '../../../../testing/diff-comments-kit';

beforeEach(() => {
  localStorage.clear();
  resetStores();
});
afterEach(() => {
  resetChanges();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('Page Up and Page Down go to the hunk before and after, Home and End to the ends of the diff, from a + only', async () => {
  const view = await mountChanges();
  const press = (key: string, more: KeyboardEventInit = {}): boolean => fireEvent.keyDown(must(document.activeElement), { key, ...more });
  plus(view, 5).focus();
  expect(press('PageDown')).toBe(false);
  expect(plus(view, 9)).toHaveFocus();
  // No hunk after the last one: its end.
  press('PageDown');
  expect(plus(view, 11)).toHaveFocus();
  press('PageUp');
  expect(plus(view, 4)).toHaveFocus();
  press('End');
  expect(plus(view, 11)).toHaveFocus();
  expect(press('Home')).toBe(false);
  expect(plus(view, 4)).toHaveFocus();
  press('ArrowDown');
  press('PageUp');
  expect(plus(view, 4)).toHaveFocus();
  // A comment is in one hunk: Shift takes no line of another.
  press('PageDown', { shiftKey: true });
  expect(plus(view, 4)).toHaveFocus();
  // Everywhere else they do what they always do: in the field, and on the buttons of a hunk.
  fireEvent.click(plus(view, 4));
  for (const element of [field(view), q(view.body, '.git-hunk-act')]) {
    element.focus();
    for (const key of ['PageDown', 'PageUp', 'Home', 'End']) expect(press(key), key).toBe(true);
    expect(element).toHaveFocus();
  }
});

test('in a diff of one long hunk Page Up and Page Down go by twenty lines, and then to its end', async () => {
  const lines = Array.from({ length: 50 }, (_, i) => `+line ${i}`);
  const view = await mountChanges({ diffs: { unstaged: `diff --git a/f.ts b/f.ts\n--- a/f.ts\n+++ b/f.ts\n@@ -0,0 +1,50 @@\n${lines.join('\n')}\n` } });
  plus(view, 4).focus();
  const went = ['PageDown', 'PageDown', 'PageDown', 'PageUp', 'PageUp', 'PageUp'].map((key) => {
    fireEvent.keyDown(must(document.activeElement), { key });
    return must(document.activeElement).getAttribute('aria-label');
  });
  expect(went).toEqual([21, 41, 50, 30, 10, 1].map((line) => `Comment on added line ${line}`));
});

test('the same thing done twice is told twice', async () => {
  const view = await mountChanges();
  const told = (): string => q(view.body, '.git-section-heading [role="status"]').textContent;
  act(() => commentsStore(view.projectId).tellDone('/work/shop', 'Comment canceled.'));
  const first = told();
  act(() => commentsStore(view.projectId).tellDone('/work/shop', 'Comment canceled.'));
  expect(told()).not.toBe(first);
  expect(told().trim()).toBe('Comment canceled.');
  // Nothing to tell is nothing, however many times.
  act(() => commentsStore(view.projectId).tellDone('/work/shop', ''));
  act(() => commentsStore(view.projectId).tellDone('/work/shop', ''));
  expect(told()).toBe('');
});

test('what was done is told to who does not see it: added, saved, canceled and removed are not the same words', async () => {
  const view = await mountChanges();
  const told = (): string | null => q(view.body, '.git-section-heading [role="status"]').textContent;
  expect(told()).toBe('');
  write(view, 6, 'On TWO');
  expect(told()).toBe('Comment added, 1 in all.');
  fireEvent.click(plus(view, 4));
  // Said once: nothing is left to be read again.
  expect(told()).toBe('');
  fireEvent.keyDown(field(view), { key: 'Escape' });
  expect(told()).toBe('Comment canceled.');
  write(view, 4, 'On one');
  expect(told()).toBe('Comment added, 2 in all.');
  // The page drawn again has a region of its own, in which that is no news.
  view.redraw();
  expect(told()).toBe('');
  fireEvent.click(button(view, 'Edit'));
  expect(told()).toBe('');
  fireEvent.click(button(view, 'Cancel'));
  expect(told()).toBe('Change canceled.');
  fireEvent.click(button(view, 'Edit'));
  type(view, 'On one, again');
  fireEvent.click(button(view, 'Save Comment'));
  expect(told()).toBe('Comment on line 1 saved.');
  fireEvent.click(button(view, 'Remove'));
  expect(told()).toBe('Comment removed, 1 left.');
  fireEvent.click(button(view, 'Remove'));
  // The button that counts them is gone, and this is not.
  expect(view.body.querySelector('.git-comments-open')).toBeNull();
  expect(told()).toBe('Comment removed, none left.');
});

test('the pane knows how high its title is, which stays over the lines, so that what has the focus is not under it', async () => {
  let resized: () => void = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resized = run;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const view = await mountChanges();
  const height = (element: HTMLElement): string => element.style.getPropertyValue('--git-diff-head');
  vi.spyOn(q(view.body, '.git-diff-title'), 'offsetHeight', 'get').mockReturnValue(64);
  resized();
  expect(height(q(view.body, '.git-diff-pane'))).toBe('64px');
  // In a window of its own it is the whole window that scrolls.
  view.body.classList.add('git-changes-window');
  resized();
  expect(height(view.body)).toBe('64px');
  resetChanges();
  expect(disconnect).toHaveBeenCalled();
});

test('with more repositories on the page only the one of the comment tells of it', () => {
  render(
    <>
      <CommentsTold projectId="p1" repo="/work/shop" />
      <CommentsTold projectId="p1" repo="/work/site" />
    </>,
  );
  act(() => commentsStore('p1').tellDone('/work/site', 'Comment removed, none left.'));
  expect(screen.getAllByRole('status').map((one) => one.textContent)).toEqual(['', 'Comment removed, none left.']);
});
