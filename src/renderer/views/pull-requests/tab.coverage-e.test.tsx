// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tab.tsx, what the buttons of the tab do: Retry and Load more (one repository and several), Prompt, the
// Remotes menu, and the tab's actions as the controller calls them (with the lists they may find).
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { makeActions, prOpenPromptMenu, prRepoData, prRepoState, prTabState } from './tab';
import type { Project } from './tab';
import { PrTabCtl } from './tab-ctl';
import { pageHas } from './page-deps';
import { installApi, installSeams, listAnswer, mountTab, one, pageAnswer, pr, settle, REPO_A, REPO_B, all } from '../../../../testing/pull-requests-tab-coverage-kit';
import type { Mounted, Seams } from '../../../../testing/pull-requests-tab-coverage-kit';
import { queryOf } from '../../../../testing/test-dom';
import { callsOf, first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let current: Mounted | null = null;
let seams: Seams | null = null;
afterEach(() => {
  current?.cleanup();
  current = null;
  seams?.restore();
  seams = null;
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

const click = async (element: Element): Promise<void> => {
  act(() => {
    fireEvent.click(element);
  });
  await settle();
};

type MenuItem = { label?: string; head?: string; disabled?: boolean; onClick?: () => void };
const lastMenu = (t: Mounted): MenuItem[] => unchecked<MenuItem[]>(callsOf(t.seams.showContextMenu).at(-1)?.at(0));

const both = (state: { repositories: { path: string }[] | null; selectedRepo: string | null; selectedRepos: string[] }): void => {
  state.repositories = [{ path: REPO_A }, { path: REPO_B }];
  state.selectedRepo = REPO_A;
  state.selectedRepos = [REPO_A, REPO_B];
};
const closed = (number: number, createdAt = '2026-01-05T00:00:00Z') => pr(number, { state: 'CLOSED', closedAt: createdAt, createdAt });

describe('Retry and Load more, one repository', () => {
  test('a list that could not be read says why and Try again reads it', async () => {
    const answers = [{ ok: false, error: 'gh is not installed', code: 'gh-missing' }];
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(answers.shift() ?? listAnswer([pr(7)])) } });
    expect(one('.git-empty-title', t.body).textContent).toBe('The GitHub CLI is needed');
    await click(one('[data-act="retry"]', t.body));
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(2);
    expect(all('.pr-item', t.body)).toHaveLength(1);
  });

  test('a page that failed has Retry, a page read has Load more: each asks for its page', async () => {
    const pages = [{ ok: false, error: 'rate limited' }, pageAnswer([closed(3)], { hasNextPage: true, endCursor: 'C1', totalCount: 3 }), pageAnswer([closed(2)], { hasNextPage: true, endCursor: 'C2', totalCount: 3 }), { ok: false, error: 'late' }, pageAnswer([closed(1)], { totalCount: 3 })];
    const t = await open({
      prepare: (state) => {
        state.filter = ['closed'];
      },
      answers: { getPullRequests: () => Promise.resolve(listAnswer([])), getPullRequestsPage: () => Promise.resolve(pages.shift()) },
    });
    const asked = (): unknown => callsOf(t.api.getPullRequestsPage).at(-1)?.at(2);
    expect(one('.pr-footer.is-error', t.body).textContent).toContain('rate limited');
    await click(one('[data-act="page-retry"]', t.body));
    expect(asked()).toEqual({ remote: 'origin', states: ['CLOSED'], first: 10 });
    expect(one('.pr-footer', t.body).textContent).toContain('1 of 3 closed shown');
    await click(one('[data-act="page-more"]', t.body));
    expect(asked()).toEqual({ remote: 'origin', states: ['CLOSED'], first: 10, after: 'C1' });
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['3', '2']);
    await click(one('[data-act="page-more"]', t.body));
    expect(one('.pr-footer.is-error', t.body).textContent).toContain('late');
    await click(one('[data-act="page-retry"]', t.body));
    expect(asked()).toEqual({ remote: 'origin', states: ['CLOSED'], first: 10, after: 'C2' });
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['3', '2', '1']);
  });
});

describe('Retry and Load more, several repositories', () => {
  test('a repository that could not be read has its own Try again; the others are shown', async () => {
    const answers = [{ ok: false, error: 'A is down' }];
    const t = await open({
      repos: [REPO_A, REPO_B],
      prepare: both,
      answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(repo === REPO_A ? (answers.shift() ?? listAnswer([pr(7)])) : listAnswer([pr(8)])) },
    });
    expect(one('.pr-footer.is-error', t.body).textContent).toContain('A is down');
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['8']);
    await click(one('[data-act="retry"][data-repo="0"]', t.body));
    expect(t.api.getPullRequests).toHaveBeenCalledTimes(3);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['7', '8']);
  });

  test("Load more asks the next page of those that need it; the Retry of one page asks that repository's", async () => {
    const pagesB = [{ ok: false, error: 'B page failed' }];
    const t = await open({
      repos: [REPO_A, REPO_B],
      prepare: (state) => {
        both(state);
        state.filter = ['closed'];
      },
      answers: {
        getPullRequests: () => Promise.resolve(listAnswer([])),
        getPullRequestsPage: (_p: string, repo: string, opts: { after?: string }) =>
          Promise.resolve(repo === REPO_A ? pageAnswer([closed(opts.after ? 2 : 3, opts.after ? '2026-01-04T00:00:00Z' : '2026-01-05T00:00:00Z')], { hasNextPage: !opts.after, endCursor: 'A1', totalCount: 2 }) : (pagesB.shift() ?? pageAnswer([closed(9, '2026-01-03T00:00:00Z')], { totalCount: 1 }))),
      },
    });
    expect(one('.pr-footer.is-error', t.body).textContent).toContain('B page failed');
    await click(one('[data-act="page-retry"][data-repo="1"]', t.body));
    expect(callsOf(t.api.getPullRequestsPage).at(-1)?.slice(0, 2)).toEqual([t.project.id, REPO_B]);
    await click(one('[data-act="page-more"]', t.body));
    expect(callsOf(t.api.getPullRequestsPage).at(-1)?.slice(0, 3)).toEqual([t.project.id, REPO_A, { remote: 'origin', states: ['CLOSED'], first: 10, after: 'A1' }]);
    expect(all('.pr-item', t.body).map((row) => row.getAttribute('data-pr'))).toEqual(['3', '2', '9']);
  });

  test('the Remotes menu lists the repositories with several remotes; choosing one reads that repository from it', async () => {
    const remotes = [
      { name: 'origin', slug: 'acme/widgets' },
      { name: 'fork', slug: 'me/widgets' },
    ];
    const t = await open({
      repos: [REPO_A, REPO_B],
      prepare: both,
      answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(listAnswer([pr(repo === REPO_A ? 7 : 8)], repo === REPO_A ? { remotes } : {})) },
    });
    await click(one('#pr-remotes', t.body));
    const items = lastMenu(t);
    expect(items.map((item) => item.head ?? item.label)).toEqual(['demo-a', 'origin · acme/widgets', 'fork · me/widgets']);
    act(() => {
      items.at(2)?.onClick?.();
    });
    await settle();
    expect(t.api.getPullRequests).toHaveBeenLastCalledWith(t.project.id, REPO_A, { remote: 'fork' });
    expect(callsOf(t.seams.showContextMenu).at(-1)?.at(1)).toEqual({ anchor: one('#pr-remotes', t.body) });
  });
});

describe('Prompt', () => {
  test('it offers the numbers or the numbers and titles of the pull requests shown, and copies the prompt', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve(listAnswer([pr(7), pr(6, { isDraft: true })])) } });
    await click(one('#pr-prompt', t.body));
    const items = lastMenu(t);
    expect(items.map((item) => item.head ?? item.label)).toEqual(['2 pull requests shown', 'Numbers', 'Numbers and titles']);
    act(() => {
      items.at(1)?.onClick?.();
    });
    expect(t.api.writeClipboard).toHaveBeenLastCalledWith(expect.stringContaining('these 2 pull requests in acme/widgets on GitHub: #6, #7.'));
    expect(one('#pr-notice', t.body).textContent).toContain('Copied a prompt with the numbers of 2 pull requests.');
    act(() => {
      items.at(2)?.onClick?.();
    });
    expect(t.api.writeClipboard).toHaveBeenLastCalledWith(expect.stringContaining('- #7 Change 7'));
    expect(one('#pr-notice', t.body).textContent).toContain('the numbers and titles of 2 pull requests');
  });

  test('with nothing shown the items are disabled; several repositories each get their own prompt; none to name, no menu', async () => {
    const t = await open({ answers: { getPullRequests: () => Promise.resolve({ ok: false, error: 'offline' }) } });
    await click(one('#pr-prompt', t.body));
    expect(lastMenu(t).map((item) => [item.head ?? item.label, item.disabled])).toEqual([
      ['No pull requests shown', undefined],
      ['Numbers', true],
      ['Numbers and titles', true],
    ]);
    const two = await open({ repos: [REPO_A, REPO_B], prepare: both, answers: { getPullRequests: (_p: string, repo: string) => Promise.resolve(listAnswer([pr(repo === REPO_A ? 7 : 8)])) } });
    await click(one('#pr-prompt', two.body));
    expect(lastMenu(two).at(0)?.head).toBe('2 pull requests shown');
    act(() => {
      lastMenu(two).at(1)?.onClick?.();
    });
    const text = String(callsOf(two.api.writeClipboard).at(-1)?.at(0));
    expect(text.match(/Get the information about this pull request/g)).toHaveLength(2);
    const bare = prTabState('prompt-without-repositories');
    bare.repositories = [];
    seams = installSeams({ id: 'prompt-without-repositories' }, []);
    prOpenPromptMenu({ id: 'prompt-without-repositories' }, bare, document.createElement('button'));
    expect(seams.showContextMenu).not.toHaveBeenCalled();
  });
});

describe("the tab's actions, as the controller calls them", () => {
  const fake = (repos: string[] = [REPO_A, REPO_B]): { ctl: PrTabCtl; project: Project; api: ReturnType<typeof installApi> } => {
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a unique id for a test, not a secret
    const project: Project = { id: `actions-${Math.random()}` };
    const api = installApi({ getPullRequests: () => Promise.resolve(listAnswer([pr(7)])), getPullRequestsPage: () => Promise.resolve(pageAnswer([closed(3)], { hasNextPage: true, endCursor: 'X' })) });
    seams = installSeams(project, repos);
    const state = prTabState(project.id);
    state.repositories = repos.map((path) => ({ path }));
    state.selectedRepo = repos.at(0) ?? null;
    state.selectedRepos = repos.slice(0, 1);
    const ctl = new PrTabCtl(project, state, document.createElement('div'));
    ctl.actions = makeActions(ctl);
    return { ctl, project, api };
  };

  test('New pull request opens its dialog for the first repository shown; creating it says so and reads the list again', async () => {
    const made = { ok: true, message: 'Pull request #12 created.', number: 12 };
    const { ctl, project, api } = fake([REPO_A]);
    api.getPullRequestBranches.mockResolvedValue({ ok: true, branches: ['main', 'feat'], defaultBranch: 'main' });
    api.editPullRequest.mockResolvedValue(made);
    ctl.actions.openNew();
    expect(ctl.state.dialogOpen).toBe(true);
    expect(document.querySelector('.pr-dialog-branches')?.textContent).toBe(REPO_A);
    ctl.actions.openNew();
    expect(document.querySelectorAll('.gg-dialog-overlay')).toHaveLength(1);
    await settle();
    expect(api.getPullRequestBranches).toHaveBeenCalledWith(project.id, REPO_A, { query: null });
    const fill = (id: string, value: string): void => {
      act(() => {
        fireEvent.input(queryOf(document, `#${id}`, HTMLInputElement), { target: { value } });
      });
    };
    fill('pr-new-head', 'feat');
    fill('pr-new-title', 'Add x');
    const loaded = callsOf(api.getPullRequests).length;
    await click(first(document, '.gg-dialog-primary'));
    expect(api.editPullRequest).toHaveBeenCalledWith(project.id, REPO_A, { kind: 'create', base: 'main', head: 'feat', title: 'Add x', body: '', draft: false });
    expect(ctl.state.dialogOpen).toBe(false);
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Pull request #12 created.' });
    expect(callsOf(api.getPullRequests).length).toBeGreaterThan(loaded);
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
  });

  test('New pull request, answered without a sentence, says it in its own; Cancel leaves the tab as it was; with no repository it does nothing', async () => {
    const { ctl, api } = fake([REPO_A]);
    api.getPullRequestBranches.mockResolvedValue({ ok: true, branches: ['main'], defaultBranch: 'main' });
    api.editPullRequest.mockResolvedValue({ ok: true });
    ctl.actions.openNew();
    await click(first(document, '.gg-dialog-cancel'));
    expect(ctl.state.dialogOpen).toBe(false);
    expect(ctl.state.notice).toBeNull();
    expect(api.editPullRequest).not.toHaveBeenCalled();
    ctl.actions.openNew();
    await settle();
    for (const [id, value] of [
      ['pr-new-head', 'feat'],
      ['pr-new-title', 'Add x'],
    ] as const) {
      act(() => {
        fireEvent.input(queryOf(document, `#${id}`, HTMLInputElement), { target: { value } });
      });
    }
    await click(first(document, '.gg-dialog-primary'));
    expect(ctl.state.notice).toEqual({ kind: 'ok', text: 'Pull request created.' });
    ctl.state.repositories = [];
    ctl.state.selectedRepo = null;
    ctl.state.selectedRepos = [];
    ctl.actions.openNew();
    expect(document.querySelector('.gg-dialog-overlay')).toBeNull();
    expect(ctl.state.dialogOpen).toBe(false);
  });

  test('Try again reads the repository the error is about, else the one selected; with none it does nothing', () => {
    const { ctl, project, api } = fake();
    ctl.list = { kind: 'error', repoPath: REPO_B, data: prRepoData() };
    ctl.actions.retry(null);
    expect(api.getPullRequests).toHaveBeenLastCalledWith(project.id, REPO_B, {});
    ctl.list = null;
    ctl.actions.retry(null);
    expect(api.getPullRequests).toHaveBeenLastCalledWith(project.id, REPO_A, {});
    ctl.state.repositories = [];
    ctl.actions.retry(null);
    ctl.actions.retry(0);
    expect(api.getPullRequests).toHaveBeenCalledTimes(2);
  });

  test('a repository named by its index is the one of the merged list; one that is not there is left alone', () => {
    const { ctl, project, api } = fake();
    const entry = { repo: { path: REPO_B }, path: REPO_B, index: 1, data: prRepoState(project.id, ctl.state, REPO_B), tag: { name: 'b', color: '', title: REPO_B } };
    ctl.list = { kind: 'multi', entries: [entry], merged: { rows: [], items: [], views: new Map(), lists: [], held: {}, hasMore: false, search: { raw: '', terms: [] }, people: [], narrowed: false, read: 0, unread: 0 }, now: new Date(), deps: { icons: {} } };
    ctl.actions.retry(1);
    expect(api.getPullRequests).toHaveBeenLastCalledWith(project.id, REPO_B, {});
    ctl.actions.retry(5);
    ctl.actions.pageRetry(5);
    expect(api.getPullRequests).toHaveBeenCalledTimes(1);
    ctl.state.filter = ['closed'];
    entry.data.page = { ...entry.data.page, key: 'CLOSED', loaded: true, hasNextPage: true, endCursor: 'E1' };
    ctl.actions.pageRetry(1);
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_B, { states: ['CLOSED'], first: 10, after: 'E1' });
    ctl.list = null;
    ctl.actions.retry(1);
    ctl.actions.pageRetry(1);
    expect(api.getPullRequestsPage).toHaveBeenCalledTimes(1);
  });

  test('Retry of a page and Load more of the one repository shown read its page; none selected, nothing', () => {
    const { ctl, project, api } = fake();
    ctl.state.filter = ['closed'];
    ctl.actions.pageRetry(null);
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 10 });
    const data = prRepoState(project.id, ctl.state, REPO_A);
    data.page = { ...data.page, loaded: true, hasNextPage: true, endCursor: 'P1' };
    ctl.actions.pageRetry(null);
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 10, after: 'P1' });
    data.page = { ...data.page, key: 'CLOSED', loaded: true, hasNextPage: true, endCursor: 'P2' };
    ctl.actions.pageMore();
    expect(api.getPullRequestsPage).toHaveBeenLastCalledWith(project.id, REPO_A, { states: ['CLOSED'], first: 10, after: 'P2' });
    const calls = callsOf(api.getPullRequestsPage).length;
    ctl.state.repositories = [];
    ctl.actions.pageMore();
    ctl.actions.pageRetry(null);
    expect(api.getPullRequestsPage).toHaveBeenCalledTimes(calls);
  });

  test('the Remote choice is a menu for several repositories, a combo for one, nothing for none; Retry of the search needs one shown', () => {
    const { ctl } = fake();
    expect(ctl.actions.remoteChoice()).toMatchObject({ kind: 'single', path: REPO_A });
    ctl.state.selectedRepos = [REPO_A, REPO_B];
    expect(ctl.actions.remoteChoice()).toMatchObject({ kind: 'multi' });
    ctl.state.repositories = [];
    expect(ctl.actions.remoteChoice()).toBeNull();
    const failedTexts = prRepoState(ctl.project.id, ctl.state, REPO_A).texts;
    failedTexts.failed.add(1);
    ctl.actions.textsRetry();
    expect(failedTexts.failed.size).toBe(1);
    ctl.state.repositories = [{ path: REPO_A }];
    ctl.state.selectedRepos = [REPO_A];
    ctl.actions.textsRetry();
    expect(failedTexts.failed.size).toBe(0);
  });

  test('the last repository shown stays shown, and the one alone is not picked again; the same text in the search box is not applied twice', () => {
    const { ctl } = fake();
    expect(ctl.actions.toggleRepo({ path: REPO_A })).toBe(false);
    ctl.actions.pickOnly({ path: REPO_A });
    expect(ctl.state.selectedRepos).toEqual([REPO_A]);
    expect(ctl.actions.toggleRepo({ path: REPO_B })).toBe(true);
    expect(ctl.state.selectedRepos).toEqual([REPO_A, REPO_B]);
    ctl.actions.pickOnly({ path: REPO_B });
    expect(ctl.state.selectedRepos).toEqual([REPO_B]);
    ctl.state.search = 'same';
    const before = ctl.version('paint:list');
    ctl.actions.search('same');
    expect(ctl.version('paint:list')).toBe(before);
    ctl.state.notice = { kind: 'ok', text: 'x' };
    ctl.actions.closeNotice();
    expect(ctl.state.notice).toBeNull();
  });

  test('without the repositories read, a pick is made from nothing', () => {
    const { ctl } = fake();
    ctl.state.repositories = null;
    ctl.actions.pickOnly({ path: REPO_B });
    expect(ctl.state.selectedRepos).toEqual([REPO_B]);
    ctl.state.selectedRepos = [];
    expect(ctl.actions.toggleRepo({ path: REPO_A })).toBe(true);
    expect(ctl.state.selectedRepos).toEqual([REPO_A]);
  });

  test('the Remotes menu is given to the page with the button it opens under', () => {
    const { ctl } = fake();
    const button = document.createElement('button');
    ctl.actions.openRemotes(button);
    expect(seams?.showContextMenu).toHaveBeenCalledWith([], { anchor: button });
  });
});
