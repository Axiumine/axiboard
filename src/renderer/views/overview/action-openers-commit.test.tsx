// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets that start a commit or a pull request: which repository they are for, asked in a menu where
// there is more than one, and what they open.
import { beforeEach, describe, expect, test } from 'vitest';
import { button, graphOf, openPage, page, press, readAgain, said, settled } from '../../../../testing/overview-actions-world';
import { callArg, callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { newMrs } from '../gitlab/mrs/wanted-mr';
import { resetVcs } from '../project-page/vcs-presence';

const REPO = '/work/shop';

beforeEach(() => {
  openPage();
  resetVcs();
});

/** One of the menu's lines, by what it says. */
interface Line {
  label: string;
  disabled?: boolean;
  onClick?: () => unknown;
}
const menu = (): Line[] => unchecked<Line[]>(callArg(page.showContextMenu, 0, 0));
const pick = async (label: string): Promise<void> => {
  menu()
    .find((line) => line.label === label)
    ?.onClick?.();
  await settled();
};

describe('a commit', () => {
  const shop = { path: '/work/shop', branch: 'main', changes: [{ staged: true }, { staged: false }] };
  const press1 = (getProjectGitInfo: unknown, repoPath?: string): Promise<boolean> => {
    openPage({ getProjectGitInfo });
    return press({ op: 'commit', ...(repoPath && { repoPath }) });
  };

  test('of the only repository opens its dialog, or its changes where nothing is staged', async () => {
    expect(await press1({ repositories: [shop] })).toBe(true);
    expect(page.openCommitDialog).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', repoPath: '/work/shop' });
    expect(await press1({ repositories: [{ ...shop, changes: [{ staged: false }] }] })).toBe(true);
    expect(page.openCommitDialog).not.toHaveBeenCalled();
    expect(graphOf('p1')['pendingUncommittedRepo']).toBe('/work/shop');
  });

  test('asks which of more repositories, and says what each has', async () => {
    const api2 = { path: '/work/shop-api', branch: '', changes: [{ staged: false }] };
    await press1({ repositories: [shop, api2, { path: '/work/docs', changes: [] }, { path: '/work/notes', git: false }, { path: 3 }] });
    expect(menu().map(({ label, disabled }) => [label, disabled ?? false])).toEqual([
      ['shop · main', false],
      ['shop-api', false],
      ['docs (nothing to commit)', true],
    ]);
    expect(callArg(page.showContextMenu, 0, 1)).toEqual({ anchor: button() });
    await pick('shop · main');
    expect(page.openCommitDialog).toHaveBeenCalledExactlyOnceWith({ projectId: 'p1', repoPath: '/work/shop' });
    await pick('shop-api');
    expect(page.setProjectGitView).toHaveBeenCalledExactlyOnceWith('p1', 'history', '/work/shop-api');
    // Why what was picked could not be done is told there.
    page.openCommitDialog.mockImplementation(() => {
      throw new Error('No name is set in git.');
    });
    await pick('shop · main');
    expect(said()).toEqual(['No name is set in git.']);
  });

  test.each([
    [{ repositories: [shop] }, '/work/shop-api', 'This project has no Git repository.'],
    [{ repositories: [{ path: '/work/shop' }] }, undefined, 'There is nothing to commit.'],
    [{ repositories: null }, undefined, 'This project has no Git repository.'],
    [{ error: 'git is not installed' }, undefined, 'git is not installed'],
  ])('of %o in %s says why it cannot be', async (answer, repoPath, words) => {
    expect(await press1(answer, repoPath)).toBe(false);
    expect(said()).toEqual([words]);
  });
});

describe('a new pull request', () => {
  type Dialog = { repo: string; api: Record<'branches' | 'create', (given: unknown) => unknown>; onCreated: (answer: { message?: string }) => void; onClosed: () => void };
  const dialog = (): Dialog => unchecked<Dialog>(callArg(page.openNewPullRequest, callsOf(page.openNewPullRequest).length - 1, 0));

  test('of GitHub is written over the Overview, on the remote that was chosen', async () => {
    openPage({ getProjectForges: { repositories: [{ path: REPO, github: true }] } });
    page.chosenRemote.mockReturnValue('upstream');
    await press({ op: 'new-pull-request' });
    const { repo, api: calls, onCreated, onClosed } = dialog();
    expect(repo).toBe('shop');
    calls.branches('ma');
    calls.create({ title: 'Fix' });
    expect(callsOf(page.prApi)).toEqual([
      ['getPullRequestBranches', 'p1', REPO, { remote: 'upstream', query: 'ma' }],
      ['editPullRequest', 'p1', REPO, { remote: 'upstream', kind: 'create', title: 'Fix' }],
    ]);
    onClosed();
    onCreated({ message: 'Created #12' });
    onCreated({});
    expect(callsOf(page.gitCommitToast)).toEqual([['Created #12'], ['Pull request created.']]);
    expect(readAgain()).toContain('pulls');
    page.chosenRemote.mockReturnValue(null);
    await press({ op: 'new-pull-request', repoPath: REPO });
    dialog().api.branches('ma');
    expect(page.prApi).toHaveBeenLastCalledWith('getPullRequestBranches', 'p1', REPO, { query: 'ma' });
  });

  test('asks for the service of a repository on both, and goes to the page of GitLab', async () => {
    openPage({ getProjectForges: { repositories: [{ path: REPO, github: true, gitlab: true }, { path: '/work/docs' }] } });
    await press({ op: 'new-pull-request' });
    expect(menu().map(({ label }) => label)).toEqual(['shop · GitHub', 'shop · GitLab']);
    await pick('shop · GitLab');
    expect(newMrs.of('p1', REPO)).toBe(true);
    openPage({ getProjectForges: { repositories: [{ path: '/work/docs' }] } });
    expect(await press({ op: 'new-pull-request' })).toBe(false);
    expect(said()).toEqual(['No repository of this project is on GitHub or on GitLab.']);
  });
});
