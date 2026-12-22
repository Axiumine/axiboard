// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// folder-git.tsx: the git state of the project's folders (branch, modified), the texts and chips that show it, the detach buttons, and
// the fetch of the state that patches the page in place.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { byId, first } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return { call: spyBag('detachFolderFlow'), maybe: spyBag('repoWebLinkHtml') };
});
const mocks = vi.hoisted(() => ({ git: new Map<string, unknown>(), viewer: { current: null as HTMLElement | null }, own: {} }));

vi.mock('./shell-page', () => ({ call: bags.call, maybe: bags.maybe }));
vi.mock('./shell-calls', () => ({ own: mocks.own }));
vi.mock('./shell-state', () => ({ ui: () => ({ git: mocks.git }), projectViewerEl: () => mocks.viewer.current }));
vi.mock('../projects/helpers', () => ({ pathBasename: (path: string) => path.split('/').pop() ?? '' }));

import {
  FolderChip, FolderChipLabel, GIT_STATUS_TTL_MS, applyGitStatus, bindDetachButtons, folderBranch, folderChipLabel, folderGit, folderModeText,
  folderSettingsText, loadProjectGit, paintFolderChipLabels,
} from './folder-git';
import type { ShellFolder, ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';
import { nth } from '../../../../testing/nth';

const { call, maybe } = bags;
const place = partly<ShellFolder>({ path: '/demo/alpha' });
const tree = partly<ShellFolder>({ path: '/demo/wt', mode: 'worktree', branch: 'feat', sourcePath: '/demo/alpha' });
const bare = partly<ShellFolder>({ path: '/demo/bare', mode: 'worktree' });
const project = partly<ShellProject>({ id: 'p1', folders: [place, tree] });
const api = { getProjectGitStatus: vi.fn() };

const setGit = (byPath: Record<string, unknown>, at = Date.now()): void => { mocks.git.set('p1', { at, byPath }); };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.git.clear();
  mocks.viewer.current = null;
  Object.assign(mocks.own, { folderModeText, folderSettingsText });
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what is known of a folder', () => {
  test('folderGit is the state of the folder, or null when nothing is known', () => {
    expect(folderGit(project, place)).toBeNull();
    mocks.git.set('p1', { at: 1 });
    expect(folderGit(project, place)).toBeNull();
    setGit({ '/demo/other': { git: true } });
    expect(folderGit(project, place)).toBeNull();
    setGit({ '/demo/alpha': { git: true, branch: 'main' } });
    expect(folderGit(project, place)).toEqual({ git: true, branch: 'main' });
  });

  test('folderBranch is the branch of a worktree, or of a folder in a repository, or nothing', () => {
    expect(folderBranch(project, tree)).toBe('feat');
    expect(folderBranch(project, bare)).toBe('');
    expect(folderBranch(project, place)).toBe('');
    setGit({ '/demo/alpha': { git: true, branch: 'main' } });
    expect(folderBranch(project, place)).toBe('main');
    setGit({ '/demo/alpha': { git: true } });
    expect(folderBranch(project, place)).toBe('');
    setGit({ '/demo/alpha': { git: false, branch: 'main' } });
    expect(folderBranch(project, place)).toBe('');
  });

  test('folderChipLabel is the name of the folder and its branch', () => {
    expect(folderChipLabel(project, place)).toBe('alpha');
    expect(folderChipLabel(project, tree)).toBe('wt · feat');
  });
});

describe('folderModeText and folderSettingsText', () => {
  test('a worktree says its branch, whether it is modified, and where it comes from', () => {
    expect(folderModeText(project, tree)).toBe('worktree · feat');
    expect(folderModeText(project, bare)).toBe('worktree · ');
    expect(folderSettingsText(project, tree)).toBe('on feat · from /demo/alpha');
    expect(folderSettingsText(project, bare)).toBe('on  · from ');
    setGit({ '/demo/wt': { git: true, dirty: true } });
    expect(folderModeText(project, tree)).toBe('worktree · feat · modified');
    expect(folderSettingsText(project, tree)).toBe('on feat · modified · from /demo/alpha');
  });

  test('a folder in place says its branch and whether it is modified, or only that it is in place', () => {
    expect(folderModeText(project, place)).toBe('in place');
    expect(folderSettingsText(project, place)).toBe('/demo/alpha');
    setGit({ '/demo/alpha': { git: true, branch: 'main' } });
    expect(folderModeText(project, place)).toBe('in place · main');
    expect(folderSettingsText(project, place)).toBe('on main · /demo/alpha');
    setGit({ '/demo/alpha': { git: true, branch: 'main', dirty: true } });
    expect(folderModeText(project, place)).toBe('in place · main · modified');
    expect(folderSettingsText(project, place)).toBe('on main · modified · /demo/alpha');
    setGit({ '/demo/alpha': { git: false, dirty: true } });
    expect(folderModeText(project, place)).toBe('in place');
  });
});

describe('FolderChipLabel', () => {
  test('is the name, with the branch in bold when there is one', () => {
    const { container } = render(<FolderChipLabel project={project} folder={tree} />);
    expect(first(container, '.ws-chip-name').textContent).toBe('wt');
    expect(first(container, '.ws-chip-branch').textContent).toBe('feat');
    const alone = render(<FolderChipLabel project={project} folder={place} />).container;
    expect(alone.querySelector('.ws-chip-branch')).toBeNull();
    expect(alone.textContent).toBe('alpha');
  });
});

describe('FolderChip', () => {
  test('is a chip with the path of its folder, its label, and the repository link when the page has one', () => {
    maybe.repoWebLinkHtml.mockReturnValue('<a class="repo-link">web</a>');
    const { container } = render(<FolderChip project={project} folder={tree} label="the label" />);
    const chip = first(container, '.ws-chip');
    expect(chip.dataset.path).toBe('/demo/wt');
    expect(chip.classList.contains('ws-chip--worktree')).toBe(true);
    expect(first(chip, '.ws-chip-label').textContent).toBe('the label');
    expect(first(chip, '.repo-link').textContent).toBe('web');
    expect(first(chip, '.ws-chip-x').getAttribute('aria-label')).toBe('Detach wt');
  });

  test('a folder in place has no worktree class, and a page without the link draws none', () => {
    Reflect.set(maybe, 'repoWebLinkHtml', undefined);
    const { container } = render(<FolderChip project={project} folder={place} />);
    expect(first(container, '.ws-chip').classList.contains('ws-chip--worktree')).toBe(false);
    expect(container.querySelector('.repo-link')).toBeNull();
    Reflect.deleteProperty(maybe, 'repoWebLinkHtml');
  });

  test('its button asks to detach the folder of the chip, and nothing for a folder the project does not have', () => {
    const { container, rerender } = render(<FolderChip project={project} folder={tree} />);
    act(() => { first(container, '.ws-chip-x').click(); });
    expect(call.detachFolderFlow).toHaveBeenCalledWith(project, tree);
    call.detachFolderFlow.mockClear();
    rerender(<FolderChip project={project} folder={{ path: '/demo/stranger' }} />);
    act(() => { first(container, '.ws-chip-x').click(); });
    rerender(<FolderChip project={partly<ShellProject>({ id: 'p1' })} folder={tree} />);
    act(() => { first(container, '.ws-chip-x').click(); });
    expect(call.detachFolderFlow).not.toHaveBeenCalled();
  });
});

describe('bindDetachButtons', () => {
  function rows(): HTMLElement {
    const root = document.createElement('div');
    root.innerHTML = '<div data-path="/demo/wt"><button class="detach">x</button></div><div data-path="/demo/unknown"><button class="detach">y</button></div>';
    return root;
  }

  test('makes each button ask to detach the folder of its row', () => {
    const root = rows();
    bindDetachButtons(project, root, '.detach');
    const buttons = root.querySelectorAll<HTMLElement>('.detach');
    const [mine, stranger] = [nth(buttons, 0), nth(buttons, 1)];
    mine.click();
    stranger.click();
    expect(call.detachFolderFlow).toHaveBeenCalledTimes(1);
    expect(call.detachFolderFlow).toHaveBeenCalledWith(project, tree);
  });

  test('a project with no folders detaches nothing', () => {
    const root = rows();
    bindDetachButtons(partly<ShellProject>({ id: 'p1' }), root, '.detach');
    first(root, '.detach').click();
    expect(call.detachFolderFlow).not.toHaveBeenCalled();
  });
});

describe('paintFolderChipLabels', () => {
  test('draws the label of the chip of each folder of the project', () => {
    const root = document.createElement('div');
    root.innerHTML = '<span class="ws-chip" data-path="/demo/wt"><span class="ws-chip-label"></span></span><span class="ws-chip" data-path="/demo/other"><span class="ws-chip-label"></span></span>';
    paintFolderChipLabels(project, root);
    const labels = root.querySelectorAll('.ws-chip-label');
    expect(labels.item(0).textContent).toBe('wt · feat');
    expect(labels.item(1).textContent).toBe('');
    paintFolderChipLabels(partly<ShellProject>({ id: 'p1' }), root);
  });
});

describe('loadProjectGit', () => {
  const answer = { ok: true, byPath: { '/demo/alpha': { git: true, branch: 'main' }, '/demo/wt': { git: true, branch: 'feat' } } };

  test('fetches the state and says it changed, then that it did not', async () => {
    api.getProjectGitStatus.mockResolvedValue(answer);
    expect(await loadProjectGit(project)).toBe(true);
    expect(api.getProjectGitStatus).toHaveBeenCalledWith('p1', { force: false });
    expect(mocks.git.get('p1')).toMatchObject({ byPath: answer.byPath });
    expect(await loadProjectGit(project, { force: true })).toBe(false);
    expect(api.getProjectGitStatus).toHaveBeenLastCalledWith('p1', { force: true });
  });

  test('keeps what it has while it is fresh and covers every folder', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    setGit(answer.byPath);
    expect(await loadProjectGit(project)).toBe(false);
    expect(api.getProjectGitStatus).not.toHaveBeenCalled();
    vi.setSystemTime(1_000_000 + GIT_STATUS_TTL_MS + 1);
    api.getProjectGitStatus.mockResolvedValue(answer);
    expect(await loadProjectGit(project)).toBe(false);
    expect(api.getProjectGitStatus).toHaveBeenCalledTimes(1);
  });

  test('fetches again when a folder is not covered, and a project with no folders is covered by anything', async () => {
    setGit({ '/demo/alpha': { git: true } });
    api.getProjectGitStatus.mockResolvedValue(answer);
    expect(await loadProjectGit(project)).toBe(true);
    expect(api.getProjectGitStatus).toHaveBeenCalledTimes(1);
    mocks.git.set('p1', { at: Date.now() });
    expect(await loadProjectGit(project)).toBe(true);
    expect(api.getProjectGitStatus).toHaveBeenCalledTimes(2);
    mocks.git.set('p1', { at: Date.now() });
    expect(await loadProjectGit(partly<ShellProject>({ id: 'p1' }))).toBe(false);
    expect(api.getProjectGitStatus).toHaveBeenCalledTimes(2);
  });

  test('an answer that failed, or a call that threw, changes nothing', async () => {
    api.getProjectGitStatus.mockResolvedValue({ ok: false });
    expect(await loadProjectGit(project)).toBe(false);
    api.getProjectGitStatus.mockResolvedValue(null);
    expect(await loadProjectGit(project)).toBe(false);
    api.getProjectGitStatus.mockRejectedValue(new Error('offline'));
    expect(await loadProjectGit(project)).toBe(false);
    expect(mocks.git.has('p1')).toBe(false);
  });
});

describe('applyGitStatus', () => {
  test('patches the chips, and the mode and settings rows, of the folders in place', () => {
    const viewer = document.createElement('div');
    viewer.id = 'viewer';
    viewer.innerHTML = `<span class="ws-chip" data-path="/demo/wt"><span class="ws-chip-label"></span></span>
      <div class="ws-frow" data-path="/demo/alpha" data-detail="mode"><span class="ws-card-meta">old</span></div>
      <div class="ws-frow" data-path="/demo/alpha" data-detail="settings"><span class="ws-frow-detail">old</span></div>`;
    document.body.replaceChildren(viewer);
    mocks.viewer.current = byId('viewer');
    setGit({ '/demo/alpha': { git: true, branch: 'main' } });
    applyGitStatus(project);
    expect(first(viewer, '.ws-chip-label').textContent).toBe('wt · feat');
    expect(first(viewer, '.ws-card-meta').textContent).toBe('in place · main');
    expect(first(viewer, '.ws-frow-detail').textContent).toBe('on main · /demo/alpha');
    expect(() => { applyGitStatus(partly<ShellProject>({ id: 'p1' })); }).not.toThrow();
  });
});
