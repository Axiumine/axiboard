// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gitWireRepoTabs (repo-tabs.ts) on tabs written by hand: no container, tabs of a repository that is not in the list, a click with
// no handler for it. (repo-tabs.golden.test.tsx drives the tabs gitRepoTabsHtml writes.)
import { afterEach, expect, test, vi } from 'vitest';
import { gitWireRepoTabs } from './repo-tabs';
import type { RepoTabRepo } from './repo-tabs';

const repos = [{ path: '/work/shop' }, { path: '/work/api' }] as RepoTabRepo[];

function tabs(): HTMLElement {
  const container = document.createElement('div');
  for (const i of [0, 1, 7]) {
    const name = Object.assign(document.createElement('button'), { className: 'gg-repo-name', textContent: String(i) });
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', className: 'gg-repo-check', checked: true });
    name.dataset.index = box.dataset.index = String(i);
    container.append(name, box);
  }
  document.body.append(container);
  return container;
}
const names = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLButtonElement>('.gg-repo-name'));
const boxes = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLInputElement>('.gg-repo-check'));

afterEach(() => {
  document.body.replaceChildren();
});

test('no container, nothing to wire', () => {
  expect(() => gitWireRepoTabs(null, repos)).not.toThrow();
  expect(() => gitWireRepoTabs(undefined, repos)).not.toThrow();
});

test('a tab whose repository is not in the list is left as it is', () => {
  const container = tabs();
  const onOnly = vi.fn<(repo: RepoTabRepo) => void>();
  gitWireRepoTabs(container, repos, { onOnly, onToggle: () => true });
  expect(names(container).map((button) => button.onclick !== null)).toEqual([true, true, false]);
  expect(boxes(container).map((box) => box.onclick !== null)).toEqual([true, true, false]);
  names(container).forEach((button) => button.click());
  expect(onOnly.mock.calls.map(([repo]) => repo.path)).toEqual(['/work/shop', '/work/api']);
  const none = tabs();
  gitWireRepoTabs(none, null, { onOnly });
  expect(names(none).every((button) => button.onclick === null)).toBe(true);
});

test('with no handlers a name does nothing and a checkbox goes back as it was', () => {
  const container = tabs();
  gitWireRepoTabs(container, repos);
  names(container).forEach((button) => button.click());
  const first = boxes(container).at(0);
  first?.click();
  expect(first?.checked).toBe(true);
  const listener = vi.fn();
  document.addEventListener('click', listener);
  first?.click();
  expect(listener).not.toHaveBeenCalled();
  document.removeEventListener('click', listener);
});

test('a checkbox stays as clicked when the toggle changed something, and goes back when it says it did not', () => {
  const container = tabs();
  const onToggle = vi.fn<(repo: RepoTabRepo) => boolean | undefined>().mockReturnValueOnce(true).mockReturnValueOnce(undefined).mockReturnValueOnce(false);
  gitWireRepoTabs(container, repos, { onToggle });
  const first = boxes(container).at(0);
  const second = boxes(container).at(1);
  first?.click();
  expect(first?.checked).toBe(false);
  second?.click();
  expect(second?.checked).toBe(false);
  first?.click();
  expect(first?.checked).toBe(false);
  expect(onToggle).toHaveBeenCalledTimes(3);
});
