// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-list.ts and WorktreesList.tsx: the cases the goldens do not drive, a list asked about nothing (null or
// missing data), the group selection helpers, a badge whose kind has no help, the times a row shows, and the
// empty states.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-list.coverage.test.tsx
process.env.TZ = 'UTC';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/cov24-helpers';
import { pageDeps } from './page-deps';
import { WorktreesList } from './WorktreesList';
import { WT_KIND_HELP, wtBadges, wtFileManager, wtGroupSelected, wtListModel, wtRunningSessionItems, wtSelectionForGroup, wtSummaryText, wtTabRepos, wtTime } from './worktrees-list';
import type { LiveSession, Worktree, WorktreeRepo, WorktreesState } from './worktrees-list';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const repo = (over: Partial<WorktreeRepo> = {}): WorktreeRepo => ({ id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [], ...over });
const wt = (over: Partial<Worktree> = {}): Worktree => ({ path: '/code/app', exists: true, branch: 'main', ...over });

describe('the file manager and the group selection', () => {
  test('the file manager is named by the platform, and a page with no window has the plain one', () => {
    expect(wtFileManager('darwin')).toBe('Finder');
    expect(wtFileManager('win32')).toBe('Explorer');
    expect(wtFileManager('linux')).toBe('File Manager');
    vi.stubGlobal('window', undefined);
    expect(wtFileManager()).toBe('File Manager');
  });

  test('a group is selected by its id or by a folder it is attached as; no selection selects nothing', () => {
    const group = repo({ attachedFolders: ['/work/app'] });
    expect(wtGroupSelected(group, undefined)).toBe(false);
    expect(wtGroupSelected(group, null)).toBe(false);
    expect(wtGroupSelected(group, ['/code/app/.git'])).toBe(true);
    expect(wtGroupSelected(group, ['/work/app'])).toBe(true);
    expect(wtGroupSelected(repo(), ['/work/app'])).toBe(false);
  });

  test('the selection of one group is its key alone', () => {
    expect(wtSelectionForGroup(repo({ id: '/code/lib/.git', mainPath: '/code/lib' }))).toEqual({ primary: '/code/lib/.git', paths: ['/code/lib/.git'] });
  });

  test('the tabs have no repository for no data', () => {
    expect(wtTabRepos(null)).toEqual([]);
    expect(wtTabRepos(undefined)).toEqual([]);
    expect(wtTabRepos([repo()])).toEqual([{ path: '/code/app/.git', label: 'app', title: '/code/app' }]);
  });

  test('the summary counts repositories and worktrees, and says nothing for no data', () => {
    expect(wtSummaryText(null)).toBe('0 repositories · 0 worktrees');
    expect(wtSummaryText([{ id: 'x', name: 'app', mainPath: '/code/app' }])).toBe('1 repository · 0 worktrees');
    expect(wtSummaryText([repo({ worktrees: [wt()] }), repo({ id: 'b', worktrees: [wt(), wt({ path: '/x' })] })])).toBe('2 repositories · 3 worktrees');
  });
});

describe('badges and times', () => {
  test('a kind with a label but no help still gets its badge', () => {
    const saved = must(WT_KIND_HELP.claude);
    Reflect.deleteProperty(WT_KIND_HELP, 'claude');
    try {
      expect(wtBadges(wt({ kind: 'claude' }))[0]).toEqual({ className: 'wt-badge wt-badge--claude', title: '', text: 'Claude' });
    } finally {
      WT_KIND_HELP.claude = saved;
    }
  });

  test('a missing folder says why when git knows, else that it is gone', () => {
    expect(wtBadges(wt({ exists: false, prunableReason: 'gitdir file points to non-existent location' })).at(-1)?.title).toBe('gitdir file points to non-existent location');
    expect(wtBadges(wt({ exists: false })).at(-1)).toEqual({ className: 'wt-badge wt-badge--missing', title: 'The folder is gone', text: 'Missing' });
    expect(wtBadges(wt({ kind: 'other' }))).toEqual([]);
  });

  test('a row sorted by creation shows its creation time even when it was never modified', () => {
    expect(wtTime(wt(), 'createdDesc')).toBeNull();
    const created = Date.UTC(2026, 0, 2, 3, 4);
    const only = must(wtTime(wt({ created }), 'createdAsc'));
    expect(only.title).toBe(`Created ${new Date(created).toLocaleString()}`);
    expect(only.text.startsWith('created ')).toBe(true);
    const commit = must(wtTime(wt({ lastCommit: { time: created, subject: 'fix it' } }), 'default'));
    expect(commit.title).toContain(`Last modified ${new Date(created).toLocaleString()}`);
    expect(commit.title).toContain(': fix it');
    expect(wtTime(wt({ lastCommit: { subject: 'no time' } }), undefined)).toBeNull();
  });
});

describe('running sessions as menu items', () => {
  const session = (id: string, over: Partial<LiveSession> = {}): LiveSession => ({ sessionId: id, ...over });

  test('no sessions, no items', () => {
    expect(wtRunningSessionItems(null)).toEqual([]);
    expect(wtRunningSessionItems(undefined)).toEqual([]);
  });

  test('the sessions that want you come first, then the most recent; an icon that is missing is empty', () => {
    vi.spyOn(pageDeps, 'sessionTitle').mockImplementation((s) => `title ${s.sessionId}`);
    vi.spyOn(pageDeps, 'sessionActivity').mockImplementation((s) => (s.sessionId === 'b' ? 'attention' : 'idle'));
    const icon = vi.spyOn(pageDeps, 'cliIcon').mockImplementation(() => unchecked<string>(undefined));
    const items = wtRunningSessionItems([session('a', { modified: '2026-01-01T00:00:00Z' }), session('c', { modified: '2026-01-02T00:00:00Z' }), session('d'), session('b')]);
    expect(items.map((item) => item.label)).toEqual(['title b', 'title c', 'title a', 'title d']);
    expect(items.every((item) => item.icon === '')).toBe(true);
    expect(icon).toHaveBeenCalledTimes(4);
  });
});

describe('the list model', () => {
  const two = (): WorktreesState => ({ repositories: [repo({ worktrees: [wt()] }), repo({ id: '/code/lib/.git', name: 'lib', mainPath: '/code/lib', worktrees: [wt({ path: '/code/lib' })] })] });

  test('a collapsed group is closed unless a query or a filter is on', () => {
    const base: WorktreesState = { ...two(), settings: { collapsedGroups: ['/code/app/.git'] }, selectedRepos: ['/code/app/.git'], selectedRepo: '/code/app/.git' };
    const closedOf = (state: WorktreesState) => {
      const model = wtListModel(null, state, { live: new Map() });
      return model.kind === 'groups' ? must(model.groups[0]).closed : null;
    };
    expect(closedOf(base)).toBe(true);
    const noFilter = { ...base };
    Reflect.deleteProperty(noFilter, 'filter');
    expect(closedOf(noFilter)).toBe(true);
    expect(closedOf({ ...base, query: 'app' })).toBe(false);
    expect(closedOf({ ...base, filter: 'changes' })).toBeNull();
    expect(closedOf({ ...base, filter: 'bogus' })).toBe(false);
  });

  test('no repositories at all is its own state, and a state with none at all too', () => {
    expect(wtListModel(null, partly<WorktreesState>({}))).toEqual({ kind: 'no-repositories' });
  });

  test('a filter the combo does not know leaves no match, with or without a query', () => {
    const empty: WorktreesState = { repositories: [repo()], filter: 'bogus' };
    expect(wtListModel(null, empty, { live: new Map() })).toEqual({ kind: 'no-match', query: undefined });
    expect(wtListModel(null, { ...two(), query: 'zzz' }, { live: new Map() })).toEqual({ kind: 'no-match', query: 'zzz' });
  });

  test('a known filter with nothing in it names itself, with the query when there is one', () => {
    expect(wtListModel(null, { ...two(), filter: 'changes' }, { live: new Map() })).toEqual({ kind: 'filter-empty', title: 'No worktree has uncommitted changes', query: undefined });
  });

  test('the list says what matches nothing, or that nothing was found for a filter', () => {
    const { container } = render(<WorktreesList project={null} state={{ repositories: [repo()], filter: 'bogus' }} env={{ live: new Map() }} />);
    expect(container.querySelector('.git-empty-title')?.textContent).toBe('Nothing matches “”');
    const named = render(<WorktreesList project={null} state={{ ...two(), query: 'zzz' }} env={{ live: new Map() }} />);
    expect(named.container.querySelector('.git-empty-title')?.textContent).toBe('Nothing matches “zzz”');
  });
});
