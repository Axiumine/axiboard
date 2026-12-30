// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository the desktop could not read (an entry of getProjectGitInfo with `error`): the Changes tab says why and offers
// to read again, shows a working repository first, and the commit dialog gives the same reason.
// Run: npx vitest run src/renderer/views/git-changes/repo-unread.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { GitChangesEmbedded, renderProjectGitTab } from './GitChangesView';
import { tabState } from './changes-store';
import { gitCommitReadTarget } from './commit-dialog';
import { pageDeps } from './page-deps';
import type { GitRepo } from './changes-model';
import { first, must } from '../../../../testing/must';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const original = { ...pageDeps };
let n = 0;

const sound: GitRepo = { path: '/work/shop', git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: [] };
const unread: GitRepo = {
  ...sound,
  path: '/work/drive',
  branch: 'unavailable',
  ahead: null,
  behind: null,
  error: 'git did not answer within 15 s',
};

/** getProjectGitInfo answers these lists one call after the other, the last one from then on. */
function setApi(...answers: (GitRepo[] | Promise<unknown>)[]): { calls: () => number } {
  let calls = 0;
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => {
        const answer = answers[Math.min(calls++, answers.length - 1)];
        return Array.isArray(answer) ? Promise.resolve({ ok: true, repositories: answer }) : answer;
      },
    },
  });
  return { calls: () => calls };
}

async function mount(): Promise<{ body: HTMLElement; id: string }> {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const id = `unread-${++n}`;
  renderProjectGitTab({ id }, body);
  await tick();
  return { body, id };
}

const retry = (body: HTMLElement): HTMLButtonElement => must(body.querySelector<HTMLButtonElement>('.git-empty-state button'));

beforeEach(() => {
  localStorage.clear();
  Object.assign(pageDeps, { gitGraphRefreshAfterCommit: vi.fn(), knIsAttached: () => false });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('a working repository is shown first, and the tab of one that was not read says why', async () => {
  setApi([unread, sound]);
  const { body, id } = await mount();
  expect(tabState(id).selectedRepo).toBe('/work/shop');
  expect(body.querySelector('.git-branch')?.textContent).toBe('main');
  fireEvent.click(first(body, '.git-repo-option'));
  expect(body.querySelector('.git-empty-title')?.textContent).toBe('Could not read this repository');
  expect(body.querySelector('.git-alert')?.textContent).toBe('git did not answer within 15 s');
  expect(body.querySelector('.git-tab-path')?.textContent).toBe('/work/drive');
  expect(body.querySelector('.git-summary')).toBeNull();
});

test('Try again reads once more, is off while reading, and shows the repository when it answers', async () => {
  const held: { answer?: (value: unknown) => void } = {};
  const api = setApi(
    [unread],
    new Promise((resolve) => {
      held.answer = resolve;
    }),
  );
  const { body } = await mount();
  expect(retry(body).textContent).toBe('Try again');
  fireEvent.click(retry(body));
  expect(retry(body).disabled).toBe(true);
  expect(retry(body).textContent).toBe('Reading…');
  held.answer?.({ ok: true, repositories: [{ ...sound, path: '/work/drive' }] });
  await tick();
  expect(api.calls()).toBe(2);
  expect(body.querySelector('.git-branch')?.textContent).toBe('main');
});

test('the one-repository view says why too, without a header', async () => {
  setApi([unread]);
  const host = document.createElement('div');
  document.body.appendChild(host);
  render(<GitChangesEmbedded project={{ id: `unread-${++n}` }} repoPath="/work/drive" />, { container: host });
  await tick();
  expect(host.querySelector('.git-alert')?.textContent).toBe('git did not answer within 15 s');
  expect(host.querySelector('.git-tab-shell')).toBeNull();
  expect(host.querySelector('button')?.textContent).toBe('Try again');
});

test('the commit dialog gives the reason the repository was not read', async () => {
  setApi([unread]);
  await expect(gitCommitReadTarget('p', '/work/drive')).rejects.toThrow('git did not answer within 15 s');
});
