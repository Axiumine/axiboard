// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's auto-refresh and progress streaming (watcher.ts): bound once, it marks the Histories that are not
// on screen as stale, reads the one that is again (a repository, or one slice of several), and writes the text of a
// fetch, push or pull into the progress bar of the right tab.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadGraph: vi.fn(() => Promise.resolve()),
  reloadSlice: vi.fn(() => Promise.resolve()),
  stillActive: vi.fn(() => true),
  notify: vi.fn(),
  uncommittedOpen: vi.fn(() => false),
}));

vi.mock('./data', () => ({ gitGraphLoadGraph: mocks.loadGraph, gitGraphReloadSlice: mocks.reloadSlice, gitGraphStillActive: mocks.stillActive }));
vi.mock('./root', () => ({ gitGraphNotify: mocks.notify }));
vi.mock('./details', () => ({ gitGraphIsUncommittedOpen: mocks.uncommittedOpen }));

type Handlers = {
  changed?: (folder: string, info?: { workingTree?: boolean } | null) => void;
  progress?: (event?: { folderPath?: string; actionId?: unknown; text?: string }) => void;
};

/** A fresh watcher module (it binds once per load), the page's events captured, and the module's own state and page deps. */
async function load(api: Record<string, unknown> | undefined) {
  vi.resetModules();
  const handlers: Handlers = {};
  Reflect.set(
    window,
    'api',
    api === undefined
      ? undefined
      : {
          ...api,
          ...(api.onGitGraphRepoChanged === undefined
            ? {}
            : {
                onGitGraphRepoChanged: (h: NonNullable<Handlers['changed']>) => {
                  handlers.changed = h;
                },
              }),
          ...(api.onGitGraphActionProgress === undefined
            ? {}
            : {
                onGitGraphActionProgress: (h: NonNullable<Handlers['progress']>) => {
                  handlers.progress = h;
                },
              }),
        },
  );
  const watcher = await import('./watcher');
  const stateModule = await import('./state');
  const { pageDeps } = await import('./page-deps');
  (await import('../../app/wire/git-graph')).wireGitGraph();
  return { watcher, stateModule, pageDeps, handlers };
}
const BOTH = { onGitGraphRepoChanged: true, onGitGraphActionProgress: true };

// Each test loads the page's modules again: the first load can be slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let n = 0;
beforeEach(() => {
  document.body.innerHTML = '<div id="git-workspace-view"></div>';
  mocks.stillActive.mockReturnValue(true);
  mocks.uncommittedOpen.mockReturnValue(false);
});
afterEach(() => {
  for (const fn of Object.values(mocks)) fn.mockClear();
  vi.restoreAllMocks();
});

describe('binding', () => {
  test('once for the page; without events or without a window api nothing is bound', async () => {
    const bound = await load(BOTH);
    bound.watcher.gitGraphEnsureWatcherBound();
    const first = bound.handlers.changed;
    bound.watcher.gitGraphEnsureWatcherBound();
    expect(bound.handlers.changed).toBe(first);
    expect(first).toBeTypeOf('function');
    const none = await load(undefined);
    none.watcher.gitGraphEnsureWatcherBound();
    expect(none.handlers.changed).toBeUndefined();
    const bare = await load({});
    bare.watcher.gitGraphEnsureWatcherBound();
    expect(bare.handlers).toEqual({});
  });
});

describe('a repository that changed', () => {
  /** A tab state of a project that shows `repos`, selected on the page. */
  async function setup(repos: string[], options: { selected?: boolean } = {}) {
    const bound = await load(BOTH);
    const id = `watch-${n++}`;
    const state = bound.stateModule.gitGraphState(id);
    state.repositories = repos.map((path) => ({ path, git: true }));
    state.selectedRepo = repos[0] ?? null;
    vi.spyOn(bound.pageDeps, 'gitRepoSelectionOf').mockReturnValue({ primary: repos[0] ?? null, paths: repos });
    vi.spyOn(bound.pageDeps, 'selectedProject').mockReturnValue(options.selected === false ? null : { id });
    bound.watcher.gitGraphEnsureWatcherBound();
    return { ...bound, id, state };
  }

  test('every History that shows it is marked stale, the others are left alone', async () => {
    const a = await setup(['/w/a'], { selected: false });
    const other = a.stateModule.gitGraphState('watch-other');
    other.repositories = [{ path: '/w/x', git: true }];
    other.stale = false;
    const noList = a.stateModule.gitGraphState('watch-nolist');
    noList.repositories = null;
    a.handlers.changed?.('/w/a');
    expect(a.state.stale).toBe(true);
    expect(other.stale).toBe(false);
    expect(noList.stale).toBe(false);
    expect(mocks.loadGraph).not.toHaveBeenCalled();
  });

  test('the tab on screen reads it again from the start, keeping the scroll when only the working tree moved or the Uncommitted Changes are open', async () => {
    const a = await setup(['/w/a']);
    const body = document.getElementById('git-workspace-view');
    a.handlers.changed?.('/w/a');
    expect(mocks.loadGraph).toHaveBeenLastCalledWith({ id: a.id }, a.state, body, { reset: true, keepScroll: false });
    a.handlers.changed?.('/w/a', { workingTree: true });
    expect(mocks.loadGraph).toHaveBeenLastCalledWith({ id: a.id }, a.state, body, { reset: true, keepScroll: true });
    a.handlers.changed?.('/w/a', null);
    expect(mocks.loadGraph).toHaveBeenLastCalledWith({ id: a.id }, a.state, body, { reset: true, keepScroll: false });
    mocks.uncommittedOpen.mockReturnValue(true);
    a.handlers.changed?.('/w/a', {});
    expect(mocks.loadGraph).toHaveBeenLastCalledWith({ id: a.id }, a.state, body, { reset: true, keepScroll: true });
  });

  test('with several repositories shown only the one that changed is read again', async () => {
    const a = await setup(['/w/a', '/w/b']);
    a.handlers.changed?.('/w/b', { workingTree: true });
    expect(mocks.reloadSlice).toHaveBeenCalledWith(expect.objectContaining({ project: { id: a.id }, state: a.state, body: document.getElementById('git-workspace-view') }), '/w/b', { keepScroll: true });
    expect(mocks.loadGraph).not.toHaveBeenCalled();
  });

  test('nothing is read when no project is selected, when its tab is not the one active, when it does not show the repository, or when the page has no place for it', async () => {
    const gone = await setup(['/w/a'], { selected: false });
    gone.handlers.changed?.('/w/a');
    const a = await setup(['/w/a']);
    mocks.stillActive.mockReturnValue(false);
    a.handlers.changed?.('/w/a');
    mocks.stillActive.mockReturnValue(true);
    a.handlers.changed?.('/w/elsewhere');
    a.stateModule.gitGraphTabState.delete(a.id);
    a.handlers.changed?.('/w/a');
    document.body.innerHTML = '';
    const b = await setup(['/w/a']);
    b.handlers.changed?.('/w/a');
    expect(mocks.loadGraph).not.toHaveBeenCalled();
    expect(mocks.reloadSlice).not.toHaveBeenCalled();
  });
});

describe('the progress of an action', () => {
  async function setup(progress: unknown) {
    const bound = await load(BOTH);
    const id = `progress-${n++}`;
    const state = bound.stateModule.gitGraphState(id);
    state.selectedRepo = '/w/a';
    Object.assign(state, { progress });
    vi.spyOn(bound.pageDeps, 'selectedProject').mockReturnValue({ id });
    bound.watcher.gitGraphEnsureWatcherBound();
    return { ...bound, id, state };
  }

  test('its text goes into the bar of the action that is running, in the repository it was asked for or the selected one, and the bar redraws', async () => {
    const withFolder = await setup({ folderPath: '/w/b', actionId: 'pull', text: '' });
    withFolder.handlers.progress?.({ folderPath: '/w/b', actionId: 'pull', text: 'Receiving 40%' });
    expect(withFolder.state.progress?.text).toBe('Receiving 40%');
    expect(mocks.notify).toHaveBeenCalledWith(withFolder.state, 'progress');
    const byDefault = await setup({ actionId: 'fetch', text: '' });
    byDefault.handlers.progress?.({ folderPath: '/w/a', actionId: 'fetch', text: 'Counting' });
    expect(byDefault.state.progress?.text).toBe('Counting');
  });

  test('another action, another repository, no action running, no event, a tab that is not on screen or a project that is not selected: nothing is written', async () => {
    const a = await setup({ folderPath: '/w/a', actionId: 'pull', text: 'x' });
    a.handlers.progress?.({ folderPath: '/w/a', actionId: 'push', text: 'no' });
    a.handlers.progress?.({ folderPath: '/w/other', actionId: 'pull', text: 'no' });
    a.handlers.progress?.();
    a.handlers.progress?.({});
    mocks.stillActive.mockReturnValue(false);
    a.handlers.progress?.({ folderPath: '/w/a', actionId: 'pull', text: 'no' });
    mocks.stillActive.mockReturnValue(true);
    a.state.progress = null;
    a.handlers.progress?.({ folderPath: '/w/a', actionId: 'pull', text: 'no' });
    a.stateModule.gitGraphTabState.delete(a.id);
    a.handlers.progress?.({ folderPath: '/w/a', actionId: 'pull', text: 'no' });
    vi.spyOn(a.pageDeps, 'selectedProject').mockReturnValue(null);
    a.handlers.progress?.({ folderPath: '/w/a', actionId: 'pull', text: 'no' });
    expect(mocks.notify).not.toHaveBeenCalled();
  });
});
