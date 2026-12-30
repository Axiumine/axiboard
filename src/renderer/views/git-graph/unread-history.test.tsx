// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History drawn for real around a repository that could not be read, or does not answer: it says why and offers to
// read again, and nothing of the repository shown before stays under the new name (rows, branch, refs, remotes, record).
// Run: npx vitest run src/renderer/views/git-graph/unread-history.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';

vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: vi.fn() }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: vi.fn() }));

import { renderProjectGitGraphTab } from './data';
import { gitGraphOpenDetails } from './details';
import { pageDeps } from './page-deps';
import { GitGraphUnread, gitGraphRetryUnread } from './paint';
import { gitGraphState } from './state';
import type { GgProject, GgState } from './types';
import { first, must } from '../../../../testing/must';
import { firstOf } from '../../../../testing/git-graph/kit';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const original = { ...pageDeps };
const flush = async () => {
  for (let i = 0; i < 80; i++) await Promise.resolve();
};
let n = 0;

const SHOP = { path: '/work/shop', git: true };
const DRIVE = { path: '/work/drive', git: true };
const WHY = 'git did not answer within 15 s';
const UNREAD = { ...DRIVE, error: WHY };

/** A promise and the way to settle it. */
function later<T = unknown>() {
  const held: { resolve?: (value: T) => void } = {};
  const promise = new Promise<T>((done) => {
    held.resolve = done;
  });
  return { promise, resolve: (value: T) => held.resolve?.(value) };
}

const commit = (subject: string) => ({ hash: subject, shortHash: subject, parents: [], subject, authorName: 'A', authorEmail: '', authorDate: '2026-01-01T00:00:00Z', commitDate: '2026-01-01T00:00:00Z', isHead: true });
const graph = (subject: string) => ({ ok: true, commits: [commit(subject)], refs: { heads: [{ name: `${subject}-branch`, hash: subject, isHead: true }], remotes: [], tags: [] }, hasMore: false });

interface Answers {
  info: () => unknown;
  graph: (path: string) => unknown;
  remotes?: (path: string) => unknown;
  config?: (path: string) => unknown;
  detail?: () => unknown;
}

let asked: string[];

function setApi(answers: Answers): void {
  asked = [];
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => {
        asked.push('info');
        return Promise.resolve(answers.info());
      },
      getProjectGitGraph: (_id: string, path: string) => {
        asked.push(path);
        return Promise.resolve(answers.graph(path));
      },
      getGitGraphRemotes: (_id: string, path: string) => Promise.resolve(answers.remotes?.(path) ?? { ok: true, remotes: [] }),
      getGitGraphRepoConfig: (_id: string, path: string) => Promise.resolve(answers.config?.(path) ?? { ok: false }),
      getGitGraphGlobalPreferences: () => Promise.resolve({ ok: false }),
      getGitGraphCommitDetail: () => Promise.resolve(answers.detail?.() ?? { ok: false }),
    },
  });
}

const repositories =
  (...list: object[]) =>
  () => ({ ok: true, repositories: list });

async function open(extra: Partial<GgState> = {}): Promise<{ body: HTMLElement; state: GgState; project: GgProject }> {
  const project = { id: `unread-history-${++n}` };
  const body = document.body.appendChild(document.createElement('div'));
  const state = gitGraphState(project.id);
  Object.assign(state, extra);
  Object.assign(pageDeps, { selectedProject: () => project, projectTab: () => 'git', projectGitView: () => 'history' });
  renderProjectGitGraphTab(project, body);
  await flush();
  return { body, state, project };
}

const banner = (body: HTMLElement): string[] => [...body.querySelectorAll('.gg-unread .gg-slice-error-text')].map((el) => el.textContent);
const retry = (body: HTMLElement): HTMLButtonElement => firstOf(body, '.gg-unread button', HTMLButtonElement);
const tab = (body: HTMLElement, name: string): HTMLElement => must([...body.querySelectorAll<HTMLElement>('.gg-repo-name')].find((el) => el.textContent === name));

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('a repository that was not read says why over its graph, which is still shown', async () => {
  setApi({ info: repositories(UNREAD), graph: () => graph('first') });
  const { body } = await open();
  expect(banner(body)).toEqual([`drive could not be read: ${WHY}`]);
  expect(retry(body).textContent).toBe('Try again');
  expect(body.querySelector('.gg-table-wrap')?.textContent).toContain('first');
});

test('the History shown again reads a repository that was not read once more, and the line goes when it answers', async () => {
  const answers = [UNREAD, UNREAD, DRIVE];
  setApi({ info: () => ({ ok: true, repositories: [answers.shift()] }), graph: () => graph('first') });
  const { body, project } = await open();
  project.folders = [{ path: DRIVE.path }];
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(banner(body)).toEqual([`drive could not be read: ${WHY}`]);
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(banner(body)).toEqual([]);
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(asked.filter((what) => what === 'info')).toHaveLength(3);
});

test('a repository that was read has no such line', async () => {
  setApi({ info: repositories(SHOP), graph: () => graph('first') });
  const { body } = await open();
  expect(body.querySelector('.gg-unread')).toBeNull();
});

test('Try again reads the repositories and the graph anew, is off meanwhile, and the line goes when it answers', async () => {
  const second = later();
  const answers = [() => ({ ok: true, repositories: [UNREAD] }), () => second.promise];
  setApi({ info: () => must(answers.shift())(), graph: () => graph('first') });
  const { body } = await open();
  fireEvent.click(retry(body));
  expect([retry(body).disabled, retry(body).textContent]).toEqual([true, 'Reading…']);
  fireEvent.click(retry(body));
  second.resolve({ ok: true, repositories: [DRIVE] });
  await flush();
  expect(body.querySelector('.gg-unread')).toBeNull();
  expect(asked).toEqual(['info', DRIVE.path, 'info', DRIVE.path]);
});

test('Try again says the new reason of a repository still not read, and keeps the old one when the answer fails', async () => {
  const answers: (() => unknown)[] = [() => ({ ok: true, repositories: [UNREAD] }), () => ({ ok: true, repositories: [{ ...DRIVE, error: 'index file corrupt' }] }), () => ({ ok: false, error: 'busy' }), () => Promise.reject(new Error('gone'))];
  setApi({ info: () => must(answers.shift())(), graph: () => graph('first') });
  const { body } = await open();
  for (const reason of ['index file corrupt', 'index file corrupt', 'index file corrupt']) {
    fireEvent.click(retry(body));
    await flush();
    expect(banner(body)).toEqual([`drive could not be read: ${reason}`]);
    expect(retry(body).disabled).toBe(false);
  }
});

test('Try again answered after the tab was left draws nothing and reads no graph', async () => {
  const second = later();
  const answers = [() => ({ ok: true, repositories: [UNREAD] }), () => second.promise];
  setApi({ info: () => must(answers.shift())(), graph: () => graph('first') });
  const { body } = await open();
  fireEvent.click(retry(body));
  Object.assign(pageDeps, { projectGitView: () => 'changes' });
  second.resolve({ ok: true, repositories: [DRIVE] });
  await flush();
  expect(asked).toEqual(['info', DRIVE.path, 'info']);
});

test('another repository selected takes nothing of the former one with it while its graph does not come', async () => {
  setApi({ info: repositories(SHOP, UNREAD), graph: (path) => (path === SHOP.path ? graph('mine') : new Promise(() => undefined)) });
  const { body, state } = await open();
  expect(body.querySelector('.gg-table-wrap')?.textContent).toContain('mine');
  fireEvent.click(tab(body, 'drive'));
  await flush();
  expect(body.querySelector('.gg-loading')).not.toBeNull();
  expect(body.querySelector('.gg-table-wrap')).toBeNull();
  expect(body.querySelector('.gg-toolbar')).toBeNull();
  expect(body.textContent).not.toContain('mine');
  expect(banner(body)).toEqual([`drive could not be read: ${WHY}`]);
  expect(state).toMatchObject({ rows: [], rawCommits: [], refs: null, headHash: null, headBranchName: null, stashes: [], uncommitted: null, repoConfig: null, hasMore: false });
});

test('the remotes, the settings and the record of the former repository that answer late are dropped', async () => {
  const remotes = later();
  const config = later();
  const detail = later();
  // The first read of the settings is the one the tab waits for before its first graph; the next is the late one.
  const settings: unknown[] = [{ ok: false }, config.promise];
  setApi({
    info: repositories(SHOP, DRIVE),
    graph: (path) => graph(path === SHOP.path ? 'mine' : 'theirs'),
    remotes: (path) => (path === SHOP.path ? remotes.promise : { ok: true, remotes: [] }),
    config: (path) => (path === SHOP.path ? settings.shift() : { ok: false }),
    detail: () => detail.promise,
  });
  const apply = vi.fn();
  Object.assign(pageDeps, { gitGraphApplyRepoConfigToState: apply, gitGraphMaybePromptTrust: vi.fn() });
  const { body, state, project } = await open();
  apply.mockClear();
  gitGraphOpenDetails(project, state, body, state.rows[0]);
  fireEvent.click(tab(body, 'drive'));
  await flush();
  remotes.resolve({ ok: true, remotes: [{ name: 'origin' }] });
  config.resolve({ ok: true, config: { showTags: false } });
  detail.resolve({ ok: true, commit: { subject: 'mine' }, files: [] });
  await flush();
  expect(state.remotes).toEqual([]);
  expect(apply).not.toHaveBeenCalled();
  expect(state.detailsData).toBeNull();
  expect(body.querySelector('.gg-table-wrap')?.textContent).toContain('theirs');
});

test('a tab opened again on another repository does not show the rows of the last one while it loads', async () => {
  setApi({ info: repositories(SHOP, DRIVE), graph: (path) => (path === SHOP.path ? graph('mine') : new Promise(() => undefined)) });
  const { body, state, project } = await open();
  // What a file's Timeline does to ask for a commit of another folder.
  Object.assign(state, { selectedRepo: DRIVE.path, selectedRepos: [DRIVE.path], repositories: null });
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(body.textContent).not.toContain('mine');
  expect(body.querySelector('.gg-loading')).not.toBeNull();
  expect(state.headBranchName).toBeNull();
});

test('several repositories taken over from another view keep no ref of the one shown before when the new ones fail', async () => {
  const other = { path: '/work/api', git: true };
  setApi({ info: repositories(SHOP, DRIVE, other), graph: (path) => (path === SHOP.path ? graph('mine') : { ok: false, error: 'bad object' }) });
  const { body, state, project } = await open();
  expect(state.refs?.heads?.[0]?.name).toBe('mine-branch');
  Object.assign(state, { selectedRepo: DRIVE.path, selectedRepos: [DRIVE.path, other.path] });
  renderProjectGitGraphTab(project, body);
  await flush();
  expect(state).toMatchObject({ refs: null, headBranchName: null, repoConfig: null, rows: [] });
  expect(body.querySelector('.gg-error-state')?.textContent).toContain('could not load these repositories');
});

test('the line drawn with no tab around it does nothing, and Try again runs once at a time', async () => {
  setApi({ info: repositories(DRIVE), graph: () => graph('first') });
  const project = { id: `unread-history-${++n}` };
  const state = gitGraphState(project.id);
  Object.assign(state, { repositories: [UNREAD], selectedRepo: DRIVE.path });
  const bare = render(<GitGraphUnread state={state} />);
  fireEvent.click(first(bare.container, 'button'));
  Object.assign(state, { unreadBusy: true });
  const body = document.createElement('div');
  await gitGraphRetryUnread(project, state, body);
  expect(asked).toEqual([]);
  // With no list yet, and its tab gone from the page, the answer is only kept.
  Object.assign(state, { unreadBusy: false, repositories: null });
  await gitGraphRetryUnread(project, state, body);
  expect(asked).toEqual(['info']);
  expect(state.repositories).toEqual([]);
});
