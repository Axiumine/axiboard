// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { RepoUi } from '../repo-choice';
import { repoRow } from '../repo-row';

const hub = { path: '/w/hub', git: true };
const lab = { path: '/w/lab', git: true };
const both = { path: '/w/both', git: true };
const repositories = [hub, lab, both];
const groups = [
  { id: '/w/both/.git', name: 'both', mainPath: '/w/both', nested: false, attachedFolders: ['/w/both'] },
  { id: '/w/hub/vendor/.git', name: 'vendor', mainPath: '/w/hub/vendor', nested: true, attachedFolders: [] },
  { id: '/w/hub/.git', name: 'hub', mainPath: '/w/hub', nested: false, attachedFolders: ['/w/hub', '/w/hub-2'] },
];
const onGithub = (path: string) => path !== '/w/lab';
const row = (view: Parameters<typeof repoRow>[0]['view'], ui: RepoUi) => repoRow({ view, repositories, groups, ui, onGithub });

describe('the row of repositories on top of the Git tab', () => {
  it('is one selection for every view, with checks where several repositories show together', () => {
    const ui = { gitRepo: '/w/lab', gitRepos: ['/w/hub', '/w/lab'] };
    expect(row('history', ui).selection).toEqual({ primary: '/w/lab', paths: ['/w/hub', '/w/lab'] });
    expect(row('history', ui).toggled?.('/w/both')).toEqual({ primary: '/w/lab', paths: ['/w/hub', '/w/lab', '/w/both'] });
    for (const view of ['issues', 'actions', 'gitlab-mrs', 'gitlab-issues', 'gitlab-pipelines'] as const) {
      expect(row(view, ui).selection.primary).toBe('/w/lab');
      expect(row(view, ui).toggled).toBeNull();
    }
  });

  it('shows of GitHub only in Pull Requests, so the last of them cannot be taken away', () => {
    const pulls = row('pulls', { gitRepo: '/w/hub', gitRepos: ['/w/hub', '/w/lab'] });
    expect(pulls.selection).toEqual({ primary: '/w/hub', paths: ['/w/hub'] });
    expect(pulls.toggled?.('/w/hub')).toEqual({ primary: '/w/hub', paths: ['/w/hub'] });
    expect(pulls.toggled?.('/w/both')).toEqual({ primary: '/w/hub', paths: ['/w/hub', '/w/both'] });
  });

  it('is the repositories Worktrees found, in the order of the other views, one inside a folder last', () => {
    const worktrees = row('worktrees', { gitRepo: '/w/hub-2' });
    expect(worktrees.repos).toEqual([
      { path: '/w/hub', label: 'hub' },
      { path: '/w/both', label: 'both' },
      { path: '/w/hub/vendor/.git', label: 'vendor' },
    ]);
    expect(worktrees.selection).toEqual({ primary: '/w/hub', paths: ['/w/hub'] });
    expect(worktrees.toggled?.('/w/hub/vendor/.git').paths).toEqual(['/w/hub', '/w/hub/vendor/.git']);
    expect(worktrees.toggled?.('/w/unknown')).toEqual({ primary: '/w/hub', paths: ['/w/hub'] });
    expect(row('worktrees', {}).selection.primary).toBe('/w/hub');
  });

  it('is the one of the other views until the worktrees are read', () => {
    expect(repoRow({ view: 'worktrees', repositories, groups: undefined, ui: { gitRepo: '/w/lab' }, onGithub })).toMatchObject({ repos: repositories, selection: { primary: '/w/lab' } });
  });
});
