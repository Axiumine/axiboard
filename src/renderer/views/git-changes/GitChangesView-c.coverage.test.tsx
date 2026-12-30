// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab (GitChangesView.tsx), third part: the tab around the lists: the repository header, the overview, the
// states of reading, the one-repository window, git's change reports, the impact button and the embedded view.
// Run: npx vitest run src/renderer/views/git-changes/GitChangesView-c.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { GitChangesEmbedded, renderProjectGitTab } from './GitChangesView';
import { storeFor, tabState } from './changes-store';
import { pageDeps } from './page-deps';
import type { GitChange, GitRepo } from './changes-model';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const original = { ...pageDeps };
const knOpenImpact = vi.fn();
let n = 0;
let calls: unknown[][];
let repoChanged: ((folderPath: string) => void) | null;

const FILE: GitChange = { path: 'f.ts', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' };
const repoOf = (extra: Partial<GitRepo> = {}): GitRepo => ({ path: '/work/shop', git: true, branch: 'main', ahead: 0, behind: 0, commits: [], stats: { insertions: 0, deletions: 0 }, changes: [FILE], ...extra });

type Info = Record<string, unknown> | undefined | (() => Promise<unknown>);

function setApi(info: Info, extra: Record<string, unknown> = {}): void {
  calls = [];
  repoChanged = null;
  Object.assign(window, {
    api: {
      getProjectGitInfo: (...args: unknown[]) => {
        calls.push(['info', ...args]);
        return typeof info === 'function' ? info() : Promise.resolve(info);
      },
      getProjectGitDiff: () => Promise.resolve({ ok: true, diff: '', diffId: 'x' }),
      stageProjectGitFiles: () => Promise.resolve({ ok: true }),
      onGitGraphRepoChanged: (callback: (folderPath: string) => void) => {
        repoChanged = callback;
        return () => undefined;
      },
      ...extra,
    },
  });
}

async function mount(info: Info, options: { repoPath?: string } = {}, extra: Record<string, unknown> = {}) {
  setApi(info, extra);
  const body = document.createElement('div');
  document.body.appendChild(body);
  const project = { id: `gcv-c-${++n}` };
  renderProjectGitTab(project, body, options);
  await tick();
  return { body, project, state: tabState(project.id), store: storeFor(project, body) };
}

const ok = (...repositories: GitRepo[]) => ({ ok: true, repositories });
const one = (body: HTMLElement, selector: string): HTMLElement => unchecked<HTMLElement>(body.querySelector(selector));
const text = (body: HTMLElement, selector: string): string | null | undefined => body.querySelector(selector)?.textContent;

beforeEach(() => {
  localStorage.clear();
  knOpenImpact.mockClear();
  Object.assign(pageDeps, {
    fileIconHtml: () => '<i class="fi"></i>',
    gitGraphRefreshAfterCommit: vi.fn(),
    knIsAttached: () => false,
    knOpenImpact,
  });
});
afterEach(() => {
  Object.assign(pageDeps, original);
  document.body.replaceChildren();
});

test('the overview names the branch, the head when detached, or says it does not know', async () => {
  expect(text((await mount(ok(repoOf()))).body, '.git-branch')).toBe('main');
  expect(text((await mount(ok(repoOf({ detached: true, head: 'abc123' })))).body, '.git-branch')).toBe('abc123');
  expect(text((await mount(ok(repoOf({ detached: true })))).body, '.git-branch')).toBe('Detached HEAD');
  expect(text((await mount(ok(repoOf({ branch: '' })))).body, '.git-branch')).toBe('Unknown branch');
});

test('the overview counts what changed, the lines added and removed, and the latest commit', async () => {
  const none = await mount(ok(repoOf({ changes: [] })));
  expect(text(none.body, '.git-clean-state')).toBe('Clean');
  expect(none.body.querySelector('.git-stat')).toBeNull();
  expect(text(none.body, '.git-empty-inline')).toBe('No commits yet');
  expect(text(none.body, '.git-section-meta')).toBe('Working tree clean');
  expect(none.body.querySelector('.git-view-toggle')).toBeNull();
  const added = await mount(ok(repoOf({ stats: { insertions: 3, deletions: 0 } })));
  expect(text(added.body, '.git-stat')).toBe('+3');
  const removed = await mount(ok(repoOf({ stats: { insertions: 0, deletions: 2 } })));
  expect(text(removed.body, '.git-stat')).toBe('−2');
  const both = await mount(
    ok(
      repoOf({
        stats: { insertions: 3, deletions: 2 },
        ahead: 1,
        behind: 2,
        operation: 'merge',
        commits: [{ subject: 'fix: a thing', shortHash: 'abc1234', author: 'Ada', date: '2026-01-02T03:04:05Z' }],
        changes: [FILE, { ...FILE, path: 'g.ts' }],
      }),
    ),
  );
  expect(text(both.body, '.git-stat')).toBe('+3 −2');
  expect(text(both.body, '.git-clean-state')).toBe('2 changed files');
  expect(text(both.body, '.git-section-meta')).toBe('2 files');
  expect(text(both.body, '.git-alert')).toBe('Merge in progress');
  expect(text(both.body, '.git-summary-meta')).toContain('1 ahead · 2 behind');
  expect(text(both.body, '.git-latest-subject')).toBe('fix: a thing');
  expect(text(both.body, '.git-latest-meta')).toContain('Ada');
  const odd = await mount(ok(repoOf({ commits: [{ subject: 's', shortHash: 'h', author: 'Bo', date: 'not a date' }], changes: [FILE] })));
  expect(text(odd.body, '.git-latest-meta')).toBe('h · Bo · ');
  expect(text(odd.body, '.git-clean-state')).toBe('1 changed file');
});

test('several repositories get a picker that changes the repository shown; a window of one has none', async () => {
  const other = repoOf({ path: '/work/api', branch: 'dev', changes: [] });
  const { body, state } = await mount(ok(repoOf(), other));
  const options = [...body.querySelectorAll<HTMLElement>('.git-repo-option')];
  expect(options.map((option) => option.textContent)).toEqual(['shop', 'api']);
  expect(options[0]?.classList.contains('active')).toBe(true);
  fireEvent.click(must(options.at(1)));
  expect(state.selectedRepo).toBe('/work/api');
  expect(text(body, '.git-branch')).toBe('dev');
  const fixed = await mount(ok(repoOf(), other), { repoPath: '/work/api' });
  expect(fixed.body.querySelector('.git-repo-picker')).toBeNull();
  expect(text(fixed.body, '.git-tab-path')).toBe('/work/api');
});

test('a folder that is not a Git repository is read only, and a project with no folder says so', async () => {
  const plain = await mount(ok(repoOf({ git: false, changes: [] })));
  expect(text(plain.body, '.git-empty-title')).toBe('Not a Git repository');
  expect(text(plain.body, '.git-readonly')).toBe('Read only');
  const none = await mount(ok());
  expect(text(none.body, '.git-empty-title')).toBe('No folders attached');
  const dropped = await mount(ok(repoOf()));
  dropped.state.repositories = null;
  dropped.store.emit();
  expect(text(dropped.body, '.git-empty-title')).toBe('No folders attached');
});

test('without staging in the API the tab is read only', async () => {
  const { body } = await mount(ok(repoOf()), {}, { stageProjectGitFiles: undefined });
  expect(text(body, '.git-readonly')).toBe('Read only');
});

test('a change without a name still gets a row, in the tree and in the list', async () => {
  for (const mode of ['tree', 'list']) {
    localStorage.setItem('gitChangesView', mode);
    const { body } = await mount(ok(repoOf({ changes: [{ path: '', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' }] })));
    expect(body.querySelectorAll('.git-file-row')).toHaveLength(1);
  }
});

test('a click on a text node of a row is a click on the row', async () => {
  const { body, state } = await mount(ok(repoOf()));
  fireEvent.click(unchecked<Node>(one(body, '.git-file-code').firstChild));
  expect(state.selectedFiles.get('/work/shop')).toBe('unstaged\0f.ts');
});

test('the tab says it is reading, and what went wrong when it could not', async () => {
  const reading = await mount(() => new Promise(() => undefined));
  expect(reading.body.textContent).toContain('Reading repository…');
  for (const [answer, message] of [
    [{ ok: false, error: 'not a repository' }, 'not a repository'],
    [{ ok: false }, 'Could not read Git information.'],
    [undefined, 'Could not read Git information.'],
  ] as const) {
    const failed = await mount(answer);
    expect(text(failed.body, '.git-empty-title')).toBe('Git information unavailable');
    expect(failed.body.querySelector('.git-empty-state div:last-child')?.textContent).toBe(message);
  }
  const thrown = await mount(() => Promise.reject(new Error('')));
  expect(thrown.state.error).toBe('Could not read Git information.');
  const named = await mount(() => Promise.reject(new Error('no git')));
  expect(text(named.body, '.git-empty-state div:last-child')).toBe('no git');
});

test('a result with no repositories is an empty list, and one that came after a newer read is dropped', async () => {
  const empty = await mount({ ok: true });
  expect(empty.state.repositories).toEqual([]);
  const answers: ((value: unknown) => void)[] = [];
  const failures: ((reason: unknown) => void)[] = [];
  const first = await mount(
    () =>
      new Promise((resolve, reject) => {
        answers.push(resolve);
        failures.push(reject);
      }),
  );
  renderProjectGitTab(first.project, first.body);
  renderProjectGitTab(first.project, first.body);
  await tick();
  answers[0]?.(ok());
  failures[1]?.(new Error('old read failed'));
  await tick();
  expect(first.state.error).toBe('');
  expect(first.state.repositories).toBeNull();
  answers[2]?.(ok(repoOf()));
  await tick();
  expect(first.state.repositories).toHaveLength(1);
});

test('a read that fails after the tab left the page changes nothing on screen', async () => {
  const gate: { fail: (reason: unknown) => void } = { fail: () => undefined };
  const { body, store } = await mount(
    () =>
      new Promise((_resolve, reject) => {
        gate.fail = reject;
      }),
  );
  body.remove();
  gate.fail(new Error('late'));
  await tick();
  expect(store.mode).toBe('loading');
});

test('repositories read after the tab left the page are kept for the next time, and nothing is drawn', async () => {
  const gate: { answer: (value: unknown) => void } = { answer: () => undefined };
  const { body, state, store } = await mount(
    () =>
      new Promise((resolve) => {
        gate.answer = resolve;
      }),
  );
  body.remove();
  gate.answer(ok(repoOf()));
  await tick();
  expect(state.repositories).toHaveLength(1);
  expect(store.mode).toBe('loading');
});

test("git's report of a change in the repository of a window reads it again, and only that one", async () => {
  const { body, store } = await mount(ok(repoOf()), { repoPath: '/work/shop' });
  const reads = (): number => calls.filter((call) => call[0] === 'info').length;
  const before = reads();
  repoChanged?.('/elsewhere');
  await tick();
  expect(reads()).toBe(before);
  repoChanged?.('/work/shop');
  await tick();
  expect(reads()).toBe(before + 1);
  body.remove();
  repoChanged?.('/work/shop');
  await tick();
  expect(reads()).toBe(before + 1);
  expect(store.fixedRepo).toBe('/work/shop');
  const free = await mount(ok(repoOf()));
  expect(repoChanged).toBeNull();
  expect(free.store.fixedRepo).toBeNull();
});

test('the impact button opens the impact of the uncommitted changes while the folder is attached to the knowledge', async () => {
  const attached = { value: true };
  Object.assign(pageDeps, {
    knIsAttached: () => attached.value,
    knImpactButtonHtml: () => '<button type="button" data-kn-act="git-impact" id="impact">Impact</button>',
  });
  const { body, project } = await mount(ok(repoOf()));
  fireEvent.click(one(body, '.git-heading-right'));
  expect(knOpenImpact).not.toHaveBeenCalled();
  fireEvent.click(one(body, '#impact'));
  expect(knOpenImpact).toHaveBeenCalledWith(expect.objectContaining({ id: project.id }), '/work/shop', 'uncommitted');
  attached.value = false;
  fireEvent.click(one(body, '#impact'));
  expect(knOpenImpact).toHaveBeenCalledTimes(1);
  const bare = await mount(ok(repoOf({ changes: [] })));
  expect(bare.body.querySelector('#impact')).toBeNull();
});

test('embedded in another view the Changes of one repository have no header, and a plain folder says it is not Git', async () => {
  setApi(ok(repoOf()));
  const project = { id: `gcv-c-${++n}` };
  const view = render(<GitChangesEmbedded project={project} repoPath="/work/shop" />);
  await tick();
  expect(view.container.querySelector('.git-changes-embedded')?.getAttribute('data-repo')).toBe('/work/shop');
  expect(view.container.querySelector('.git-file-row')).not.toBeNull();
  expect(view.container.querySelector('.git-summary')).toBeNull();
  expect(view.container.querySelector('.git-repo-picker')).toBeNull();
  view.unmount();
  setApi(ok(repoOf({ git: false, changes: [] })));
  const plain = render(<GitChangesEmbedded project={{ id: `gcv-c-${++n}` }} repoPath="/work/shop" />);
  await tick();
  expect(plain.container.querySelector('.git-empty-title')?.textContent).toBe('Not a Git repository');
  expect(plain.container.querySelector('.git-readonly')).toBeNull();
});
