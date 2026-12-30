// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-changes-dialog.tsx beyond the goldens: the default environment, the ways out of the panel, a list and a
// commit list that were cut, a read that is answered late or after the panel closed, and a page without the Git tab's
// diff and icon helpers.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-changes-dialog.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import type { TreeRow } from '../git-changes/changes-model';

const tree = vi.hoisted(() => ({ rows: null as null | (() => TreeRow[]) }));
vi.mock('../git-changes/changes-model', async (importActual) => {
  const actual = await importActual<typeof import('../git-changes/changes-model')>();
  return { ...actual, gitTreeRows: (...args: Parameters<typeof actual.gitTreeRows>) => (tree.rows ? tree.rows() : actual.gitTreeRows(...args)) };
});

import { pageDeps, pageHas } from './page-deps';
import { wtTabState, wtHomeDir } from './worktrees-actions';
import { defaultChangesEnv, wtChangesDialog } from './worktrees-changes-dialog';
import type { WtChangesDialogEnv, WtChangesProject } from './worktrees-changes-dialog';
import type { Worktree, WorktreeRepo } from './worktrees-list';
import { wtActions } from './wt-actions';
import { reactHandler } from '../../../../testing/must';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const wt: Worktree = { path: '/w/shop.worktrees/fix', exists: true, branch: 'fix' };
const repo: WorktreeRepo = { id: '/w/shop/.git', name: 'shop', mainPath: '/w/shop', worktrees: [wt] };
const project: WtChangesProject = { id: 'cov-changes', folders: [{ path: wt.path }] };
const win: { api?: object } = window;
const hasBefore = { ...pageHas };

const INFO = {
  ok: true,
  branch: 'fix',
  head: 'abc1234',
  changesTotal: 7,
  changes: [
    { path: 'src/a.ts', status: 'modified', worktreeStatus: 'M', indexStatus: ' ' },
    { path: 'README.md', status: 'untracked' },
  ],
  unpushed: { kind: 'upstream', base: 'origin/fix', total: 40, truncated: true, commits: [{ hash: 'abcdef12', shortHash: 'abcdef1', subject: 'Fix it', author: 'me', time: 0 }] },
};

let env: WtChangesDialogEnv;
let exits: string[];

beforeEach(() => {
  exits = [];
  env = {
    tabState: () => wtTabState(project.id),
    removeDialog: () => {
      exits.push('remove');
      return 'removed';
    },
    openInGitTab: () => {
      exits.push('git-tab');
      return 'opened';
    },
    reload: () => {
      exits.push('reload');
      return 'reloaded';
    },
    homeDir: () => '/w',
  };
  win.api = { getWorktreeChanges: () => Promise.resolve(INFO), getWorktreeFileDiff: () => Promise.resolve({ ok: true, diff: '+added' }) };
  vi.spyOn(pageDeps, 'fileIconHtml').mockReturnValue('<svg width="9"></svg>');
  vi.spyOn(pageDeps, 'gitDiffLines').mockImplementation((diff) => `<span>${String(diff)}</span>`);
});

afterEach(() => {
  tree.rows = null;
  vi.restoreAllMocks();
  Object.assign(pageHas, hasBefore);
  delete win.api;
  document.body.innerHTML = '';
});

const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const button = (act_: string): HTMLButtonElement => pickOf(HTMLButtonElement, `[data-act="${act_}"]`);

/** Opens the panel and lets its first read land; `done` is what the panel resolves with once it closes. */
async function open(over: Partial<WtChangesDialogEnv> = {}, worktree: Worktree = wt): Promise<{ done: Promise<unknown> }> {
  const done = wtChangesDialog(project, repo, worktree, { ...env, ...over });
  await settle();
  await settle();
  return { done };
}

describe('the default environment', () => {
  test("it reads the tab's state and home folder, and goes on through the tab's actions and the remove dialog", async () => {
    expect(defaultChangesEnv.tabState(project.id)).toBe(wtTabState(project.id));
    expect(defaultChangesEnv.homeDir()).toBe(wtHomeDir());
    const gitTab = vi.spyOn(wtActions(), 'openInGitTab').mockReturnValue(undefined);
    defaultChangesEnv.openInGitTab(project, { path: wt.path });
    expect(gitTab).toHaveBeenCalledWith(project, { path: wt.path });
    const reload = vi.spyOn(wtActions(), 'reload').mockResolvedValue(undefined);
    await defaultChangesEnv.reload(project);
    expect(reload).toHaveBeenCalledWith(project);
    const removal = defaultChangesEnv.removeDialog(project, repo, wt);
    expect(pick('.wt-dialog h3').textContent).toBe('Remove the worktree fix?');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
    expect(await removal).toBeNull();
  });

  test("the panel closed with Close catches up through the tab's reload", async () => {
    const reload = vi.spyOn(wtActions(), 'reload').mockResolvedValue(undefined);
    const done = wtChangesDialog(project, repo, wt, { tabState: env.tabState, homeDir: env.homeDir });
    await settle();
    await settle();
    fireEvent.click(button('close'));
    await done;
    expect(reload).toHaveBeenCalledWith(project);
  });
});

describe('the ways out', () => {
  test('Remove worktree… and Open in the Git tab go on to their own; the tab is busy while the panel is up', async () => {
    const first = (await open()).done;
    expect(wtTabState(project.id).dialogOpen).toBe(true);
    fireEvent.click(button('remove'));
    expect(await first).toBe('removed');
    expect(wtTabState(project.id).dialogOpen).toBe(false);
    const second = (await open()).done;
    fireEvent.click(button('git-tab'));
    expect(await second).toBe('opened');
    const third = (await open()).done;
    fireEvent.click(button('close'));
    expect(await third).toBe('reloaded');
    expect(exits).toEqual(['remove', 'git-tab', 'reload']);
  });

  test('the main worktree has no Remove, and a worktree that is not a folder of the project has no Git tab button', async () => {
    const main = (await open({}, { ...wt, isMain: true })).done;
    expect(document.querySelector('[data-act="remove"]')).toBeNull();
    expect(button('git-tab')).toBeInstanceOf(HTMLButtonElement);
    fireEvent.click(button('close'));
    await main;
    const loose = wtChangesDialog({ id: project.id, folders: [] }, repo, wt, env);
    await settle();
    await settle();
    expect(document.querySelector('[data-act="git-tab"]')).toBeNull();
    fireEvent.keyDown(document, { key: 'x' });
    expect(document.querySelector('.wt-dialog--changes')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await loose).toBe('reloaded');
  });

  test('a second way out after the first is ignored', async () => {
    const { done } = await open();
    const closeButton = button('close');
    const press = reactHandler(closeButton, 'onClick');
    act(() => {
      press();
    });
    act(() => {
      press();
    });
    expect(await done).toBe('reloaded');
    expect(exits).toEqual(['reload']);
  });
});

describe('what the panel shows', () => {
  test('a cut list of files and a cut list of commits say how many are shown of how many', async () => {
    const { done } = await open();
    const hints = [...document.querySelectorAll('.wt-hint')].map((el) => el.textContent);
    expect(hints).toEqual(['The first 2 of 7 are listed.', 'The latest 1 of 40 are listed.']);
    fireEvent.click(button('close'));
    await done;
  });

  test('a list that is whole and commits that are whole have no such line', async () => {
    win.api = { getWorktreeChanges: () => Promise.resolve({ ...INFO, changesTotal: 2, unpushed: { ...INFO.unpushed, truncated: false } }) };
    const { done } = await open();
    expect(document.querySelectorAll('.wt-hint')).toHaveLength(0);
    fireEvent.click(button('close'));
    await done;
  });

  test('a page without the diff and icon helpers shows the raw diff and no icons', async () => {
    pageHas.gitDiffLines = false;
    pageHas.fileIcons = false;
    const { done } = await open();
    fireEvent.click(pickOf(HTMLButtonElement, '.wt-ch-file'));
    await settle();
    await settle();
    expect(pick('.git-diff').textContent).toBe('+added');
    expect(pick('.git-diff').querySelector('span')).toBeNull();
    expect(pageDeps.fileIconHtml).not.toHaveBeenCalled();
    fireEvent.click(button('close'));
    await done;
  });

  test('a folder icon that is not one element is left out of the folder row', async () => {
    vi.spyOn(pageDeps, 'fileIconHtml').mockReturnValue('<b><b>x</b>');
    const { done } = await open();
    const folder = pick('.wt-ch-folder');
    expect(folder.querySelector('b')).toBeNull();
    fireEvent.click(folder);
    expect(folder.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button('close'));
    await done;
  });

  test('a folder whose name ends in a slash is named by the icon helper as it is', async () => {
    tree.rows = () => [{ kind: 'folder', depth: 0, name: 'odd/', key: 'odd/', count: 1, collapsed: false }];
    const { done } = await open();
    expect(pageDeps.fileIconHtml).toHaveBeenCalledWith('odd/', { dir: true, open: true });
    fireEvent.click(button('close'));
    await done;
  });

  test('a diff the page keeps in its own markup helper is drawn as that markup', async () => {
    const { done } = await open();
    fireEvent.click(pickOf(HTMLButtonElement, '.wt-ch-file'));
    await settle();
    await settle();
    expect(pick('.git-diff span').textContent).toBe('+added');
    fireEvent.click(button('close'));
    await done;
  });
});

describe('reading again', () => {
  test('an answer that arrives after a newer read is dropped', async () => {
    const releases: ((value: unknown) => void)[] = [];
    win.api = {
      getWorktreeChanges: () =>
        new Promise((resolve) => {
          releases.push(resolve);
        }),
    };
    const done = wtChangesDialog(project, repo, wt, env);
    await settle();
    fireEvent.click(button('reload'));
    await settle();
    must(releases[1])({ ...INFO, branch: 'newer' });
    await settle();
    must(releases[0])({ ...INFO, branch: 'older' });
    await settle();
    expect(pick('.wt-ch-where').textContent).toContain('newer');
    fireEvent.click(button('close'));
    await done;
  });

  test('an answer that arrives after the panel closed is dropped', async () => {
    let release: (value: unknown) => void = () => {};
    win.api = {
      getWorktreeChanges: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    };
    const done = wtChangesDialog(project, repo, wt, env);
    await settle();
    fireEvent.click(button('close'));
    await done;
    expect(() => {
      release(INFO);
    }).not.toThrow();
    await settle();
    expect(document.querySelector('.wt-ch-where')).toBeNull();
  });

  test('a read that fails says why, or that it could not; Read again tries once more', async () => {
    const read = vi.fn().mockResolvedValueOnce({ ok: false, error: 'not a repository' }).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(INFO);
    win.api = { getWorktreeChanges: read };
    const { done } = await open();
    expect(pick('.wt-dialog-error').textContent).toBe('not a repository');
    fireEvent.click(button('reload'));
    await settle();
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not read the worktree.');
    fireEvent.click(button('reload'));
    await settle();
    await settle();
    expect(pick('.wt-ch-where').textContent).toContain('fix');
    fireEvent.click(button('close'));
    await done;
  });
});
