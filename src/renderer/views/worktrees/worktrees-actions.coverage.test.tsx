// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-actions.tsx beyond the goldens: a page with no window or document, the default environment (no paint
// functions, the real form dialog, the home folder it keeps), Detach asked and refused, and the Git views left out.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-actions.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pageDeps, pageHas } from './page-deps';
import { pickOf } from '../../../../testing/cov24-helpers';
import { gitGraphAsk } from '../git-graph/asked';
import { gitGraphState } from '../git-graph/state';
import { createWorktreeActions, defaultEnv, wtActiveBody, wtApi, wtHomeDir, wtJustRead, wtTabState } from './worktrees-actions';
import type { WtActionProject, WtApiResult } from './worktrees-actions';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const project: WtActionProject = { id: 'cov-actions', folders: [{ path: '/code/app' }] };
const win: { api?: object } = window;
const hasBefore = { ...pageHas };

beforeEach(() => {
  win.api = {};
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.assign(pageHas, hasBefore);
  delete win.api;
  document.body.innerHTML = '';
});

/** A body on screen for the project: the Git tab's Worktrees view. */
function showBody(): HTMLElement {
  const body = document.createElement('div');
  body.id = 'git-workspace-view';
  document.body.append(body);
  vi.spyOn(pageDeps, 'selectedProject').mockReturnValue({ id: project.id });
  vi.spyOn(pageDeps, 'projectTab').mockReturnValue('git');
  vi.spyOn(pageDeps, 'projectGitView').mockReturnValue('worktrees');
  return body;
}

describe('a page without a window or a document', () => {
  test('a call to the preload cannot be made without a window', async () => {
    vi.stubGlobal('window', undefined);
    expect(await wtApi('anything')).toEqual({ error: 'This version of Axiboard cannot do that.' });
  });

  test('there is no body on screen without a document, or with one that cannot find elements', () => {
    vi.stubGlobal('document', undefined);
    expect(wtActiveBody(project)).toBeNull();
    vi.stubGlobal('document', {});
    expect(wtActiveBody(project)).toBeNull();
  });
});

describe('the default environment', () => {
  test('the paint functions of a test paint nothing', () => {
    const body = document.createElement('div');
    defaultEnv.paintTab(project, wtTabState(project.id), body);
    defaultEnv.paintList(project, wtTabState(project.id), body);
    expect(body.childNodes).toHaveLength(0);
  });

  test('a reload with no paint functions keeps the state, remembers the home folder and paints nothing', async () => {
    const body = showBody();
    const repositories = [{ id: 'r', name: 'app', mainPath: '/code/app', worktrees: [] }];
    win.api = { getProjectWorktrees: (): Promise<WtApiResult> => Promise.resolve({ ok: true, repositories, settings: { sortOrder: 'default' }, homeDir: '/home/test' }) };
    const actions = createWorktreeActions();
    await actions.reload(project);
    expect(wtTabState(project.id).repositories).toEqual(repositories);
    expect(wtHomeDir()).toBe('/home/test');
    expect(body.childNodes).toHaveLength(0);
    // With the list on screen the list is painted again, and nothing changes here either.
    const list = document.createElement('div');
    list.id = 'wt-list';
    body.append(list);
    await actions.reload(project);
    expect(Array.from(body.children)).toEqual([list]);
    expect(list.childNodes).toHaveLength(0);
  });

  test('Detach of a main checkout asks first: Detach goes on, Cancel stops', async () => {
    const calls: unknown[][] = [];
    win.api = {
      detachWorktreeFromProject: (...args: unknown[]): Promise<WtApiResult> => {
        calls.push(args);
        return Promise.resolve({ ok: true });
      },
      getProjectWorktrees: (): Promise<WtApiResult> => Promise.resolve({ ok: true, repositories: [] }),
    };
    const actions = createWorktreeActions();
    const repo = { id: 'r', name: 'app', mainPath: '/code/app' };
    const wt = { path: '/code/app', isMain: true, branch: 'main' };

    const refused = actions.detach(project, repo, wt);
    expect(pickOf(HTMLHeadingElement, '.wt-dialog h3').textContent).toBe('Detach app from the project?');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
    expect(await refused).toBeNull();
    expect(calls).toEqual([]);

    const accepted = actions.detach(project, repo, wt);
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await act(async () => {
      await accepted;
    });
    expect(calls).toEqual([[project.id, '/code/app']]);
  });
});

describe('opening a folder in the Git views', () => {
  test('the Git Graph state is left alone when the page has none', () => {
    pageHas.gitGraphState = false;
    const tab = vi.spyOn(pageDeps, 'gitTabState').mockReturnValue({ selectedRepo: null });
    const graph = vi.spyOn(pageDeps, 'gitGraphState');
    const view = vi.spyOn(pageDeps, 'setProjectGitView').mockReturnValue(undefined);
    createWorktreeActions().openInGitTab(project, { path: '/code/app' });
    expect(tab).toHaveBeenCalledWith(project.id);
    expect(graph).not.toHaveBeenCalled();
    expect(view).not.toHaveBeenCalled();
  });

  test('its Uncommitted Changes are asked of the History, in place of a commit asked for before', () => {
    vi.spyOn(pageDeps, 'gitTabState').mockReturnValue({ selectedRepo: null });
    vi.spyOn(pageDeps, 'setProjectGitView').mockReturnValue(undefined);
    vi.spyOn(pageDeps, 'showProjectTab').mockReturnValue(undefined);
    const state = gitGraphState('asked-changes');
    gitGraphAsk(state, { pendingFocusHash: 'a1' });
    vi.spyOn(pageDeps, 'gitGraphState').mockReturnValue(state);
    createWorktreeActions().openInGitTab(project, { path: '/code/app' });
    expect(state.pendingUncommittedRepo).toBe('/code/app');
    expect(state.pendingFocusHash).toBeUndefined();
  });
});

describe('a read just asked for', () => {
  test('is remembered for a moment, and only when somebody asked', async () => {
    const state = wtTabState('just-read');
    const actions = createWorktreeActions({ activeBody: () => null });
    await actions.reload({ id: 'just-read' }, { passive: true });
    state.repositories = [];
    expect(wtJustRead(state)).toBe(false);
    await actions.reload({ id: 'just-read' });
    state.repositories = [];
    expect(wtJustRead(state)).toBe(true);
    // Once: the next redraw is for another change, and reads again.
    expect(wtJustRead(state)).toBe(false);
    await actions.reload({ id: 'just-read' });
    state.repositories = null;
    expect(wtJustRead(state)).toBe(false);
  });
});
