// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cmd/Ctrl+F in the diffs shown as text: the Git tab's and the pull requests'.
import { fireEvent } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { installDiffFind } from './diff-find';

const painted = new Map<string, { ranges: Range[] }>();
class FakeHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) {
    this.ranges = ranges;
  }
  add(range: Range): void {
    this.ranges.push(range);
  }
}
const BOX: DOMRect = { x: 0, y: 0, width: 1, height: 1, top: 0, right: 1, bottom: 1, left: 0, toJSON: () => '' };
const rectsOf = (boxes: DOMRect[]): DOMRectList => Object.assign(boxes, { item: (at: number) => boxes[at] ?? null });
const scrolled = vi.fn();
const press = (target: Element, init: KeyboardEventInit = {}): boolean => {
  let free = true;
  act(() => {
    free = fireEvent.keyDown(target, { key: 'f', metaKey: true, ctrlKey: true, ...init });
  });
  return !free;
};
const q = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const count = (): string => q('.terminal-search-count').textContent;
async function type(text: string): Promise<void> {
  act(() => {
    fireEvent.change(q('.cm-find-input'), { target: { value: text } });
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
}

beforeAll(() => {
  installDiffFind();
  installDiffFind();
});
beforeEach(() => {
  vi.useFakeTimers();
  painted.clear();
  Object.assign(window, { Highlight: FakeHighlight, CSS: { highlights: painted } });
  Element.prototype.scrollIntoView = scrolled;
  // jsdom lays nothing out: an element is on screen unless it says it is not.
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function rects(this: Element) {
    return rectsOf(this.closest('.off') ? [] : [BOX]);
  });
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('Cmd/Ctrl+F opens a bar over the diff and marks the matches line by line', async () => {
  document.body.innerHTML = '<div class="git-diff-pane"><div class="git-diff-title">alpha</div><pre class="git-diff">' + '<span class="git-diff-line">alpha one</span><span class="git-diff-line">beta</span><span class="git-diff-line">alpha two</span></pre></div>';
  expect(press(document.body)).toBe(true);
  await type('alpha');
  expect(count()).toBe('1 of 2');
  expect(painted.get('message-find')?.ranges).toHaveLength(2);
  expect(scrolled).toHaveBeenCalled();
  await type('one\nbeta');
  expect(count()).toBe('No results');
  // Pressed again in the diff: the same bar.
  expect(press(q('pre'))).toBe(true);
  expect(document.querySelectorAll('.diff-find')).toHaveLength(1);
});

test('a diff drawn again is searched again, and a closed file of a pull request is left out', async () => {
  document.body.innerHTML = '<div class="pr-tab-body"><div hidden><pre class="git-diff">needle</pre></div><pre class="git-diff">needle</pre></div>';
  press(document.body);
  await type('needle');
  expect(count()).toBe('1 of 1');
  const area = q('.pr-tab-body');
  await act(async () => {
    area.insertAdjacentHTML('beforeend', '<pre class="git-diff">needle</pre>');
    await vi.advanceTimersByTimeAsync(150);
  });
  expect(count()).toBe('1 of 2');
  // The bar taken away with the content it was in comes back on the next press.
  q('.diff-find').remove();
  press(area);
  expect(area.querySelector('.diff-find')).not.toBeNull();
});

test('the press is left alone elsewhere: no diff as text, a diff off screen, another field, other keys', () => {
  document.body.innerHTML = '<input id="other"><div class="git-diff-pane off"><pre class="git-diff">a</pre></div><div class="pr-tab-body"><p>no diff</p></div>';
  expect(press(document.body)).toBe(false);
  expect(press(q('#other'))).toBe(false);
  expect(press(q('.pr-tab-body p'))).toBe(false);
  q('.off').classList.remove('off');
  expect(press(document.body, { shiftKey: true })).toBe(false);
  expect(press(document.body, { key: 'g' })).toBe(false);
  expect(press(document.documentElement)).toBe(true);
});

test('with the focus on the list of files, the key is for the diff beside it', () => {
  document.body.innerHTML = '<div class="git-changes off"><div class="git-diff-pane"><pre class="git-diff">other</pre></div></div>' + '<div class="git-changes"><div class="git-file-row" tabindex="0">a.ts</div><div class="git-diff-pane" id="mine"><pre class="git-diff">a</pre></div></div>';
  expect(press(q('.git-file-row'))).toBe(true);
  expect(q('#mine').querySelector('.diff-find')).not.toBeNull();
  // No diff as text beside it: the key is left alone.
  q('#mine').innerHTML = '';
  expect(press(q('.git-file-row'))).toBe(false);
});

test('on a Mac the key is Cmd+F, elsewhere Ctrl+F', () => {
  document.body.innerHTML = '<div class="git-diff-pane"><pre class="git-diff">a</pre></div>';
  const platform = vi.spyOn(window.navigator, 'platform', 'get');
  platform.mockReturnValue('MacIntel');
  expect(press(document.body, { metaKey: false, ctrlKey: true })).toBe(false);
  expect(press(document.body, { ctrlKey: false })).toBe(true);
  platform.mockReturnValue('Linux x86_64');
  expect(press(document.body, { metaKey: true, ctrlKey: false })).toBe(false);
  expect(press(document.body, { metaKey: false })).toBe(true);
});

test('a diff drawn by lines is searched by their text, and not by their numbers or the comments among them', async () => {
  document.body.innerHTML =
    '<div class="git-diff-pane"><div class="git-hunks"><div class="git-hunk"><div class="git-hunk-head">needle</div>' +
    '<div class="git-dl"><span class="git-dl-gutter">12</span><button class="git-dl-add"></button><span class="git-dl-text">a needle</span></div>' +
    '<div class="git-comment">needle</div>' +
    '<div class="git-dl"><span class="git-dl-gutter">13</span><button class="git-dl-add"></button><span class="git-dl-text">a needle 12</span></div></div></div></div>';
  expect(press(q('.git-dl-add'))).toBe(true);
  await type('needle');
  expect(count()).toBe('1 of 2');
  await type('12');
  expect(count()).toBe('1 of 1');
});
