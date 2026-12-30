// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view drawn for a Mercurial project (the scoped id): its words, what it leaves out because Mercurial
// cannot do it, and what removing a share says is lost.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-hg.test.tsx
import { render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { CreateDialogBody } from './WtCreateParts';
import { WorktreesList } from './WorktreesList';
import { WtMergedList } from './WtMergedList';
import { wtFormDialog } from './WtFormDialog';
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import { wtTabState } from './worktrees-actions';
import { wtChangesVerdict } from './worktrees-changes';
import { createBranchLists } from './worktrees-create';
import { wtMoveDialog, wtRemoveDialog, type WtDialogHost, type WtDialogTabState } from './worktrees-dialogs';
import { wtBadges, type Worktree, type WorktreeRepo } from './worktrees-list';
import { wtRepoMenuItems, wtRowMenuItems } from './worktrees-menus';
import { paintWorktreesTab } from './worktrees-tab';
import { wtBranchWord, wtCreateWords, wtFiltersFor, wtIsHg, wtSortsFor, wtToolName } from './worktrees-vcs';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const git = { id: 'p' };
const hg = { id: 'hg:p' };
const wt: Worktree = { path: '/code/app.worktrees/fix', exists: true, branch: 'fix', dirty: true, hg: true };
const repo: WorktreeRepo = { id: '/code/app/.hg', name: 'app', mainPath: '/code/app', worktrees: [wt] };
const labels = (items: readonly object[]): string[] => items.flatMap((item) => ('label' in item ? [String(item.label)] : []));
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const text = (): string => document.body.textContent;

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
  document.body.innerHTML = '';
});

test('the words and the choices follow the version control of the id', () => {
  expect([wtIsHg(hg.id), wtIsHg(git.id), wtIsHg(null)]).toEqual([true, false, false]);
  expect([wtToolName(hg.id), wtToolName(git.id), wtBranchWord(hg.id), wtBranchWord(git.id)]).toEqual(['Mercurial', 'Git', 'bookmark', 'branch']);
  const keys = (list: readonly (readonly string[])[]): (string | undefined)[] => list.map(([key]) => key);
  expect(keys(wtFiltersFor(hg.id))).not.toContain('unpushed');
  expect(keys(wtFiltersFor(hg.id))).not.toContain('locked');
  expect(keys(wtFiltersFor(git.id))).toEqual(expect.arrayContaining(['unpushed', 'locked']));
  expect(wtSortsFor(hg.id)[0]?.[1]).toBe('Repository order');
  expect(wtSortsFor(git.id)[0]?.[1]).toBe('Git order');
  expect(wtCreateWords(true).modes.map(([mode]) => mode)).toEqual(['new', 'existing', 'detached']);
  expect(wtCreateWords(false).modes.map(([mode]) => mode)).toContain('remote');
});

describe('what is left out for Mercurial', () => {
  test('a share is moved and removed, never locked, repaired or compared in Impact', () => {
    const shown = labels(wtRowMenuItems(hg, repo, wt));
    expect(shown).toEqual(expect.arrayContaining(['Show in the Mercurial tab', 'Show in the Graph', 'Move…', 'Remove…']));
    expect(shown.join('|')).not.toMatch(/Lock|Repair|Impact|Git/);
    expect(labels(wtRowMenuItems(git, repo, wt))).toEqual(expect.arrayContaining(['Show in the Git tab', 'Lock…', 'Repair']));
  });

  test("a repository's menu has nothing to prune or repair", () => {
    expect(labels(wtRepoMenuItems(hg, repo)).join('|')).not.toMatch(/Prune|Repair/);
    expect(labels(wtRepoMenuItems(git, repo))).toEqual(expect.arrayContaining(['Prune…', 'Repair all']));
  });

  test('the toolbar has no Prune button', () => {
    const paint = (id: string): HTMLElement => {
      const state = wtTabState(id);
      state.repositories = [repo];
      const body = document.body.appendChild(document.createElement('div'));
      paintWorktreesTab({ id, root: '/code/app', folders: [] }, state, body);
      return body;
    };
    const shares = paint('hg:tab');
    expect(shares.querySelector('#wt-prune')).toBeNull();
    expect(must(shares.querySelector<HTMLElement>('#wt-merged')).title).toContain('bookmark');
    expect(paint('tab').querySelector('#wt-prune')).not.toBeNull();
  });
});

test('the empty list, the badges and the bookmark list speak of Mercurial', () => {
  render(<WorktreesList project={hg} state={{ repositories: [] }} />);
  expect(text()).toContain('a Mercurial repository');
  const titles = (over: Partial<Worktree>): string[] => wtBadges({ ...wt, projectFolder: true, detached: true, ...over }).map((badge) => badge.title);
  expect(titles({})).toEqual(expect.arrayContaining(['The project folder, a Mercurial repository of its own', 'No bookmark active']));
  expect(titles({ hg: false })).toEqual(expect.arrayContaining(['The project folder, a Git repository of its own', 'No branch checked out']));
  const none = (mercurial: boolean): unknown => createBranchLists({ ok: true, hg: mercurial, local: [], remote: [], checkedOut: {} }).existing.items;
  expect(none(true)).toEqual([['', 'No bookmarks', true]]);
  expect(none(false)).toEqual([['', 'No local branches', true]]);
});

test('the New worktree dialog offers bookmarks and no remote branch', () => {
  render(<CreateDialogBody repos={[repo]} current={repo} hg />);
  expect(text()).toContain('Bookmark name');
  expect(text()).toContain('in the Mercurial tab');
  expect(document.querySelector('[value="remote"]')).toBeNull();
});

test('the merged list names what it looked for', () => {
  render(<WtMergedList result={{ base: '@', worktrees: [] }} repo={repo} word="bookmark" />);
  expect(text()).toContain('No worktree has a bookmark merged into @');
});

describe('what removing a share loses', () => {
  test('uncommitted files and shelved changes go with it; commits stay', () => {
    expect(wtChangesVerdict({ hg: true })).toEqual({ safe: true, lines: ['Nothing uncommitted: removing it loses no work.'] });
    const busy = wtChangesVerdict({ hg: true, operation: 'merge', changesTotal: 1, shelved: 2, unpushed: { kind: 'local', base: 'default', total: 1, commits: [], truncated: false } });
    expect(busy.safe).toBe(false);
    expect(busy.lines).toEqual(['A merge is in progress here.', '1 uncommitted file: removing the worktree loses it.', '2 shelved changes: removing the worktree loses them.', '1 commit not in default. It stays in the repository after the worktree is removed.']);
    const unpushed = wtChangesVerdict({
      hg: true,
      changes: [
        { path: 'a', status: 'M' },
        { path: 'b', status: 'M' },
      ],
      shelved: 1,
      unpushed: { kind: 'upstream', base: 'default', total: 2, commits: [], truncated: false },
    });
    expect(unpushed.lines).toEqual(['2 uncommitted files: removing the worktree loses them.', '1 shelved change: removing the worktree loses it.', '2 commits not pushed. They stay in the repository after the worktree is removed.']);
  });
});

describe('the Remove and Move dialogs', () => {
  const tab: WtDialogTabState = { repositories: [repo], settings: null, dialogOpen: false };
  const notices: unknown[] = [];
  const host: WtDialogHost = {
    tabState: () => tab,
    setNotice: (_project, notice) => {
      notices.push(notice);
    },
    reload: () => Promise.resolve(),
    sessionsByWorktree: () => new Map(),
  };

  test.each([
    [{ branchDeleted: true }, 'and the bookmark fix'],
    [{ branchError: 'fix is checked out in /x' }, 'but the bookmark stays: fix is checked out in /x'],
  ])('ticking the bookmark reports what became of it', async (answer, said) => {
    Reflect.set(window, 'api', { removeWorktree: vi.fn(() => Promise.resolve({ ok: true, branch: 'fix', ...answer })) });
    void wtRemoveDialog(hg, repo, wt, host);
    await tick();
    expect(text()).toContain('Mercurial cannot bring them back');
    expect(text()).toContain('Also delete the bookmark');
    expect(text()).toContain('Files Mercurial ignores there');
    must(document.querySelector<HTMLInputElement>('#wt-r-force')).click();
    must(document.querySelector<HTMLInputElement>('#wt-r-branch')).click();
    must(document.querySelector<HTMLButtonElement>('.add-project-add-btn')).click();
    await tick();
    expect(JSON.stringify(notices.at(-1))).toContain(said);
  });

  test('a folder already gone only has its record to drop, and a move keeps it a share', async () => {
    Reflect.set(window, 'api', {});
    void wtRemoveDialog(hg, repo, { ...wt, exists: false }, host);
    await tick();
    expect(text()).toContain('this drops the record of it');
    document.body.innerHTML = '';
    tab.dialogOpen = false;
    void wtMoveDialog(hg, wt, host);
    await tick();
    expect(text()).toContain('still a share of its repository');
  });
});

test('the Remove merged dialog speaks of bookmarks', async () => {
  Reflect.set(window, 'api', {
    getMergedWorktrees: () => Promise.resolve({ ok: true, base: '@', worktrees: [] }),
    listWorktreeBranches: () => Promise.resolve({ ok: true, hg: true, local: [{ name: '@' }], remote: [] }),
  });
  wtTabState('hg:merged').repositories = [];
  const dialogs = createWorktreeActionDialogs({ setNotice: vi.fn(), reload: vi.fn(() => Promise.resolve()) }, { formDialog: (o) => wtFormDialog(o), previewTemplate: () => '', patternsText: () => '' });
  void dialogs.merged({ id: 'hg:merged' }, repo);
  await tick();
  expect(text()).toContain('Also delete their bookmarks');
  expect(text()).toContain('Their commits stay in the repository.');
});
