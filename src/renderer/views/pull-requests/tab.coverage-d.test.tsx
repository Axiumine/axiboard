// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, the search drawn in the tab: the words typed, the texts that come, the line that says how far
// the search has read, the tab a row opens on, and the same over several repositories at once.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prAfterTexts, prAfterTextsMulti, prReadTexts, prRepoState, prRepaintItem, prToggle } from './tab';
import type { PrTabState } from './tab';
import { pageHas } from './page-deps';
import { prdState } from './detail';
import { REPO_A, REPO_B, all, listAnswer, mountTab, one, pr, settle } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted } from '../../../../testing/pull-requests-tab-coverage-kit';
import { unchecked } from '../../../../testing/stand-in';
import { instance } from '../../../../testing/must';

let current: Mounted | null = null;
afterEach(() => {
  current?.cleanup();
  current = null;
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  pageHas.gitGraph = true;
  delete unchecked<{ api?: unknown }>(window).api;
});

async function open(options?: Parameters<typeof mountTab>[0]): Promise<Mounted> {
  current?.cleanup();
  current = await mountTab(options);
  return current;
}

const texts = (extra: Record<string, unknown> = {}) => ({ updatedAt: '2026-01-20T00:00:00Z', body: '', comments: [], files: [], truncated: false, ...extra });

/** getPullRequestTexts answering from `byNumber`; a number it does not know has empty texts. */
const textsFor =
  (byNumber: Record<number, Record<string, unknown>> = {}) =>
  (_p: string, _r: string, opts: { numbers: number[] }) =>
    Promise.resolve({
      ok: true,
      items: opts.numbers.map((number) => ({ number, ...texts(byNumber[number]) })),
    });

const ITEMS = [pr(7, { title: 'Add widgets' }), pr(6, { title: 'Rework' }), pr(5, { title: 'Docs' })];

const typeSearch = async (t: Mounted, text: string): Promise<void> => {
  const input = instance(one('#pr-search', t.body), HTMLInputElement);
  input.value = text;
  act(() => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
  await settle();
};

describe('the search box', () => {
  test('Enter applies the words: the rows follow, the texts are read, and the line says how far it got', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer(ITEMS)), getPullRequestTexts: textsFor({ 6: { body: 'Rework the widgets' }, 5: { comments: ['widgets too', 'more widgets'] } }) } });
    expect(all('.pr-item', t.body)).toHaveLength(3);
    await typeSearch(t, 'widget');
    expect(t.api.getPullRequestTexts).toHaveBeenCalledWith(t.project.id, REPO_A, { remote: 'origin', numbers: [5, 6, 7] });
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['5', '6', '7']);
    expect(one('#pr-search-status', t.body).textContent).toBe('3 of 3 pull requests match');
    expect(all('.pr-found', t.body).map((found) => found.textContent)).toEqual(['Found in 2 comments', 'Found in description']);
    await typeSearch(t, 'widget');
    expect(t.api.getPullRequestTexts).toHaveBeenCalledTimes(1);
    await typeSearch(t, 'zzz');
    expect(all('.pr-item', t.body)).toHaveLength(0);
    expect(one('#pr-search-status', t.body).textContent).toBe('0 of 3 pull requests match');
  });

  test('a pull request the texts of which could not be read is told, and Retry reads them again', async () => {
    const answers = [{ ok: false, error: 'rate limited' }];
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer(ITEMS)), getPullRequestTexts: (...args: [string, string, { numbers: number[] }]) => (answers.length ? Promise.resolve(answers.shift()) : textsFor()(...args)) } });
    await typeSearch(t, 'widget');
    expect(one('#pr-search-status', t.body).textContent).toContain('3 pull requests could not be searched: rate limited');
    await act(async () => {
      fireEvent.click(one('[data-act="texts-retry"]', t.body));
      await settle();
    });
    expect(t.api.getPullRequestTexts).toHaveBeenCalledTimes(2);
    expect(one('#pr-search-status', t.body).textContent).toBe('1 of 3 pull requests match');
    expect(prRepoState(t.project.id, t.state, REPO_A).texts.error).toBeNull();
  });

  test('a row opened by the search shows the tab where the words are: the conversation for the text, the files for a path', async () => {
    const t = await open({
      prepare: (state) => {
        state.search = 'widget';
      },
      answers: {
        getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' }), pr(6, { title: 'Rework' }), pr(5, { title: 'Docs' }), pr(4, { title: 'Widget tests' })])),
        getPullRequestTexts: textsFor({ 6: { body: 'about widgets' }, 5: { files: ['src/widgets.ts'] } }),
      },
    });
    const data = prRepoState(t.project.id, t.state, REPO_A);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['4', '5', '6', '7']);
    for (const number of [6, 5, 7]) {
      act(() => {
        fireEvent.click(one(`.pr-item[data-pr="${number}"] .pr-row`, t.body));
      });
      await settle();
    }
    const tabOf = (number: number): string => prdState(data, pr(number)).tab;
    expect(tabOf(6)).toBe('conversation');
    expect(tabOf(5)).toBe('files');
    expect(tabOf(7)).toBe('conversation');
    prToggle(t.project, t.state, REPO_A, pr(7));
    t.state.search = '';
    const before = tabOf(4);
    prToggle(t.project, t.state, REPO_A, pr(4));
    expect(tabOf(4)).toBe(before);
  });

  test('texts that come when the list shows what they say change nothing but the line; the search put in meanwhile paints its line', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' })])), getPullRequestTexts: textsFor() } });
    expect(t.body.querySelector('#pr-search-status')).toBeNull();
    t.state.search = 'widgets';
    await act(async () => {
      await prReadTexts(t.project, t.state, REPO_A, [7]);
    });
    expect(one('#pr-search-status', t.body).textContent).toBe('1 of 1 pull request match');
    await act(async () => {
      await prReadTexts(t.project, t.state, REPO_A, [7]);
    });
    expect(one('#pr-search-status', t.body).textContent).toBe('1 of 1 pull request match');
    t.state.search = '';
    act(() => {
      prAfterTexts(t.project, t.state, REPO_A);
    });
    expect(all('.pr-item', t.body)).toHaveLength(1);
  });

  test("a row repainted on its own keeps the search's marks, and one that is no longer on screen is left alone", async () => {
    const t = await open({
      prepare: (state) => {
        state.search = 'widgets';
      },
      answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7, { title: 'Add widgets' })])), getPullRequestTexts: textsFor({ 7: { body: 'widgets' } }) },
    });
    expect(one('.pr-item[data-pr="7"] .pr-title', t.body).innerHTML).toContain('<mark');
    act(() => {
      expect(prRepaintItem(t.project, t.state, REPO_A, 7)).toBe(one('.pr-item[data-pr="7"]', t.body));
    });
    expect(one('.pr-item[data-pr="7"] .pr-title', t.body).innerHTML).toContain('<mark');
    expect(prRepaintItem(t.project, t.state, REPO_A, 99)).toBeNull();
    expect(prRepaintItem(t.project, t.state, REPO_B, 7)).toBeNull();
    expect(prRepaintItem({ id: 'elsewhere' }, t.state, REPO_A, 7)).toBeNull();
  });
});

const TWO = {
  getPullRequests: (_p: string, repo: string) => Promise.resolve(listAnswer(repo === REPO_A ? [pr(7, { title: 'Add widgets' })] : [pr(8, { title: 'Fix widgets' })])),
  getPullRequestTexts: textsFor(),
};
const both = (state: PrTabState): void => {
  state.repositories = [{ path: REPO_A }, { path: REPO_B }];
  state.selectedRepo = REPO_A;
  state.selectedRepos = [REPO_A, REPO_B];
};

describe('the search over several repositories', () => {
  test('the words are looked for in each; the line counts what all of them read, and a row repainted names its repository again', async () => {
    const t = await open({
      repos: [REPO_A, REPO_B],
      answers: TWO,
      prepare: (state) => {
        both(state);
        state.search = 'widgets';
      },
    });
    expect(t.api.getPullRequestTexts).toHaveBeenCalledTimes(2);
    expect(one('#pr-search-status', t.body).textContent).toBe('2 of 2 pull requests match');
    expect(all('.pr-item', t.body).map((row) => `${row.getAttribute('data-repo')}:${row.getAttribute('data-pr')}`)).toEqual(['0:7', '1:8']);
    act(() => {
      expect(prRepaintItem(t.project, t.state, REPO_B, 8)).toBe(one('.pr-item[data-repo="1"][data-pr="8"]', t.body));
    });
    expect(all('.pr-repo', t.body).map((tag) => tag.textContent)).toEqual(['demo-a', 'demo-b']);
  });

  test('texts that come make the rows show where the words were found; texts that change nothing repaint only the line', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], answers: { ...TWO, getPullRequestTexts: textsFor({ 8: { body: 'widgets' } }) }, prepare: both });
    expect(t.api.getPullRequestTexts).not.toHaveBeenCalled();
    t.state.search = 'widgets';
    await act(async () => {
      await prReadTexts(t.project, t.state, REPO_A, [7]);
    });
    expect(t.api.getPullRequestTexts).toHaveBeenCalledTimes(2);
    expect(one('#pr-search-status', t.body).textContent).toBe('2 of 2 pull requests match');
    expect(all('.pr-found', t.body).map((found) => found.textContent)).toEqual(['Found in description']);
    await act(async () => {
      await prReadTexts(t.project, t.state, REPO_A, [7]);
    });
    expect(t.api.getPullRequestTexts).toHaveBeenCalledTimes(3);
    expect(one('#pr-search-status', t.body).textContent).toBe('2 of 2 pull requests match');
  });

  test('texts that come while nothing is searched leave the list as it is, whatever repository could not be read', async () => {
    const t = await open({
      repos: [REPO_A, REPO_B],
      prepare: both,
      answers: { ...TWO, getPullRequests: (_p: string, repo: string) => Promise.resolve(repo === REPO_A ? listAnswer([pr(7)]) : { ok: false, error: 'B is down' }) },
    });
    const rows = all('.pr-item', t.body);
    expect(rows).toHaveLength(1);
    act(() => {
      prAfterTexts(t.project, t.state, REPO_A);
    });
    expect(all('.pr-item', t.body)[0]).toBe(rows[0]);
    expect(t.api.getPullRequestTexts).not.toHaveBeenCalled();
  });

  test('a body that no tab was drawn into is left alone', async () => {
    const t = await open({ repos: [REPO_A, REPO_B], answers: TWO, prepare: both });
    const list = document.createElement('div');
    expect(() => prAfterTextsMulti(t.project, t.state, document.createElement('div'), list)).not.toThrow();
    expect(t.api.getPullRequestTexts).not.toHaveBeenCalled();
  });
});
