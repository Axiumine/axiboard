// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request asked for from elsewhere (wanted-pr.ts) in the tab: its row is opened and brought in sight, whatever the list
// was narrowed to, and the list is read again, which has the last word on whether it is still open.
// Run: npx vitest run src/renderer/views/pull-requests/tab.wanted.test.tsx
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { callsOf } from '../../../../testing/must';
import { REPO_A, REPO_B, listAnswer, mountTab, one, pr, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted } from '../../../../testing/pull-requests-tab-coverage-kit';
import { deferred } from '../../../../testing/test-dom';
import { pageDeps } from './page-deps';
import { prRepoState } from './tab';
import { wantPr } from './wanted-pr';

let t: Mounted;
const onGone = vi.fn();
const getPullRequests = vi.fn();
/** What was brought in sight: a row by its number, else the class of the element. */
const inSight: (string | null)[] = [];

const mount = async (options: Parameters<typeof mountTab>[0] = {}): Promise<void> => {
  t = await mountTab({ answers: { getPullRequests }, ...options });
};
const want = (number: number, path = REPO_A): void => {
  wantPr(t.project.id, path, { number, onGone });
};
const rows = (): (string | null)[] => [...t.body.querySelectorAll('.pr-item')].map((row) => row.getAttribute('data-pr'));

beforeEach(() => {
  vi.clearAllMocks();
  inSight.length = 0;
  getPullRequests.mockResolvedValue(listAnswer([pr(7), pr(6)]));
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    inSight.push(this.getAttribute('data-pr') ?? this.className);
  };
});
afterEach(() => {
  t.cleanup();
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  Reflect.deleteProperty(window, 'api');
});

test('before the list was ever read: it is read from GitHub, not from what the app had, and the row is opened', async () => {
  await mount({
    prepare: (_state, { id }) => {
      wantPr(id, REPO_A, { number: 7, onGone });
    },
  });
  expect(callsOf(getPullRequests)).toEqual([[t.project.id, REPO_A, {}]]);
  expect(prRepoState(t.project.id, t.state, REPO_A).expanded.has(7)).toBe(true);
  expect(inSight).toEqual(['7']);
  expect(t.state.notice).toBeNull();
  expect(onGone).not.toHaveBeenCalled();
});

test('in a list that is fresh: the row is there at once, the list is read again all the same, and the next visit is as any other', async () => {
  await mount();
  want(7);
  getPullRequests.mockClear();
  await t.redraw();
  expect(inSight).toEqual(['7']);
  expect(callsOf(getPullRequests)).toEqual([[t.project.id, REPO_A, { remote: 'origin' }]]);
  await t.redraw();
  expect(getPullRequests).toHaveBeenCalledTimes(1);
  expect(inSight).toEqual(['7']);
});

test('a list narrowed to others is widened, and the tab says so', async () => {
  await mount({
    prepare: (state) => {
      Object.assign(state, { search: 'nothing like it', people: ['someone'] });
    },
  });
  expect(rows()).toEqual([]);
  want(7);
  await t.redraw();
  expect(rows()).toContain('7');
  expect(t.state).toMatchObject({ search: '', people: [], notice: { kind: 'ok', text: 'The search and the filters were cleared to show #7.' } });
  expect(inSight).toEqual(['7']);
});

describe('what the list says once it was read again', () => {
  beforeEach(async () => {
    await mount();
  });

  test('it is not open any more: the tab says it, in sight, and who asked hears it', async () => {
    getPullRequests.mockResolvedValue(listAnswer([pr(6)]));
    want(7);
    await t.redraw();
    expect(t.state.notice).toEqual({ kind: 'error', text: '#7 is no longer open.' });
    expect(one('.wt-notice', t.body).textContent).toContain('#7 is no longer open.');
    expect(inSight).toEqual(['7', expect.stringContaining('wt-notice')]);
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  test('it could not be read: the row stays, and the tab says why it may be old', async () => {
    getPullRequests.mockResolvedValue({ ok: false, error: 'No network.' });
    want(7);
    await t.redraw();
    expect(rows()).toContain('7');
    expect(t.state.notice).toEqual({ kind: 'error', text: '#7 may have changed, as the pull requests could not be read again. No network.' });
    expect(onGone).not.toHaveBeenCalled();
  });
});

test('a repository that is not shown, or a tab that was left meanwhile, is not moved', async () => {
  await mount({ repos: [REPO_A, REPO_B] });
  want(7, REPO_B);
  await t.redraw();
  expect(inSight).toEqual([]);
  // The list comes after the user went to another view.
  const answer = deferred<ReturnType<typeof listAnswer>>();
  getPullRequests.mockReturnValue(answer.promise);
  Object.assign(t.state, { selectedRepo: REPO_B, selectedRepos: [REPO_B] });
  want(7, REPO_B);
  await t.redraw();
  const view = vi.spyOn(pageDeps, 'projectGitView').mockReturnValue('history');
  await act(async () => {
    answer.resolve(listAnswer([pr(6)]));
    await Promise.resolve();
  });
  await settle();
  view.mockRestore();
  expect(inSight).toEqual([]);
  expect(onGone).not.toHaveBeenCalled();
  await t.redraw();
  expect(t.state.notice).toBeNull();
});
