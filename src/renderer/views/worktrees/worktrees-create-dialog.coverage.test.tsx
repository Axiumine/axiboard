// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-create-dialog.tsx: the host the dialog reads from the tab (through a proxy, made when first used), a
// repository list with nothing to choose, the dialog's own state, and what follows each way it can close.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-create-dialog.coverage.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/cov24-helpers';
import type { WtFormOptions, WtFormUi } from './WtFormDialog';

const shell = vi.hoisted(() => ({ stand: null as null | ((options: WtFormOptions) => Promise<unknown>) }));
vi.mock('./WtFormDialog', async (importActual) => {
  const actual = await importActual<typeof import('./WtFormDialog')>();
  return { ...actual, wtFormDialog: (options: WtFormOptions) => (shell.stand ? shell.stand(options) : actual.wtFormDialog(options)) };
});

import { defaultCreateHost, wtCreateDialog } from './worktrees-create-dialog';
import type { WtCreateHost } from './worktrees-create-dialog';
import { wtActions } from './wt-actions';
import type { WorktreeRepo } from './worktrees-list';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const repo: WorktreeRepo = { id: '/w/shop/.git', name: 'shop', mainPath: '/w/shop', attachedFolders: ['/w/shop'], worktrees: [] };
const win: { api?: object } = window;

let state: { repositories: WorktreeRepo[]; settings: Record<string, unknown> | null; dialogOpen: boolean; selectedRepos: string[] };
let notices: unknown[];
let started: unknown[][];
let host: WtCreateHost;

beforeEach(() => {
  state = { repositories: [repo], settings: null, dialogOpen: false, selectedRepos: ['/w/shop'] };
  notices = [];
  started = [];
  host = {
    tabState: () => state,
    setNotice: (_project, notice) => {
      notices.push(notice);
    },
    reload: () => Promise.resolve(),
    sessionsByWorktree: () => new Map(),
    startSession: (...args: unknown[]) => {
      started.push(args);
      return Promise.resolve();
    },
  };
  win.api = {
    listWorktreeBranches: () => Promise.resolve({ ok: true, mainBranch: 'main', local: [{ name: 'main' }], remote: [], checkedOut: {} }),
    listEnvFiles: () => Promise.resolve({ files: [] }),
    suggestWorktreePath: () => Promise.resolve({ ok: true, path: '/w/shop.worktrees/x' }),
    createWorktree: () => Promise.resolve({ ok: true, worktree: { path: '/w/shop.worktrees/feat', branch: 'feat' } }),
  };
});

afterEach(() => {
  shell.stand = null;
  vi.restoreAllMocks();
  delete win.api;
  document.body.innerHTML = '';
});

const ui = (): WtFormUi => ({ dialog: document.createElement('div'), confirmBtn: document.createElement('button'), setError: () => {}, setConfirm: () => {} });

describe('the default host', () => {
  test("it has what the dialogs' host has and the session start, read through the tab's actions", () => {
    expect(typeof defaultCreateHost.tabState).toBe('function');
    expect('startSession' in defaultCreateHost).toBe(true);
    expect('nothing' in defaultCreateHost).toBe(false);
    expect(Reflect.ownKeys(defaultCreateHost)).toEqual(expect.arrayContaining(['tabState', 'setNotice', 'reload', 'sessionsByWorktree', 'startSession']));
    const descriptor = must(Reflect.getOwnPropertyDescriptor(defaultCreateHost, 'tabState'));
    expect(descriptor.configurable).toBe(true);
    expect(Reflect.getOwnPropertyDescriptor(defaultCreateHost, 'nothing')).toBeUndefined();
    const start = vi.spyOn(wtActions(), 'startSession').mockResolvedValue('started');
    void defaultCreateHost.startSession({ id: 'p' }, { path: '/w/x' }, 'claude');
    expect(start).toHaveBeenCalledWith({ id: 'p' }, { path: '/w/x' }, 'claude');
  });
});

describe('wtCreateDialog', () => {
  test('with no repository that can take a worktree it opens nothing', () => {
    state.repositories = [{ ...repo, error: 'not a repository' }];
    expect(wtCreateDialog({ id: 'p' }, null, host)).toBeNull();
    state.repositories = [];
    expect(wtCreateDialog({ id: 'p' }, null, host)).toBeNull();
    expect(document.querySelector('.wt-dialog')).toBeNull();
  });

  test('a cancelled dialog, or one closed with true, ends with nothing made; the tab is marked busy while it is open', async () => {
    const given: WtFormOptions[] = [];
    shell.stand = (options) => {
      given.push(options);
      expect(state.dialogOpen).toBe(true);
      return Promise.resolve(null);
    };
    expect(await wtCreateDialog({ id: 'p' }, repo, host, '/w')).toBeNull();
    expect(must(given[0]).title).toBe('New worktree');
    expect(state.dialogOpen).toBe(false);
    shell.stand = () => Promise.resolve(true);
    expect(await wtCreateDialog({ id: 'p' }, null, host)).toBeNull();
    expect(notices).toEqual([]);
  });

  test('a submit before the form is wired says it is not ready', async () => {
    const seen: WtFormOptions[] = [];
    shell.stand = (options) => {
      seen.push(options);
      return Promise.resolve(null);
    };
    await wtCreateDialog({ id: 'p' }, null, host);
    expect(await must(seen[0]).submit(ui())).toEqual({ error: 'Not ready.' });
  });

  test('a made worktree is told, the tab reloads, the session asked for is started, and the dialog answers with the result', async () => {
    state.settings = { startAfterCreate: 'none' };
    shell.stand = () => Promise.resolve({ result: { worktree: { path: '/w/shop.worktrees/feat', branch: 'feat' } }, runPost: false, after: 'claude' });
    const made = await wtCreateDialog({ id: 'p' }, null, host);
    expect(made).toEqual({ worktree: { path: '/w/shop.worktrees/feat', branch: 'feat' } });
    expect(notices).toEqual([{ kind: 'ok', text: 'Created feat' }]);
    expect(started).toEqual([[{ id: 'p' }, { path: '/w/shop.worktrees/feat' }, 'claude']]);
  });

  test('the real form with no settings makes the worktree through the preload api', async () => {
    const answer = wtCreateDialog({ id: 'p' }, null, host, '/w');
    await new Promise((resolve) => {
      setTimeout(resolve, 30);
    });
    const branch = document.querySelector('#wt-c-branch');
    expect(branch).toBeInstanceOf(HTMLInputElement);
    if (branch instanceof HTMLInputElement) branch.value = 'feat';
    const confirm = document.querySelector('.add-project-add-btn');
    expect(confirm).toBeInstanceOf(HTMLButtonElement);
    if (confirm instanceof HTMLButtonElement) confirm.click();
    expect(await answer).toEqual({ ok: true, worktree: { path: '/w/shop.worktrees/feat', branch: 'feat' } });
    expect(notices).toEqual([{ kind: 'ok', text: 'Created feat' }]);
  });
});
