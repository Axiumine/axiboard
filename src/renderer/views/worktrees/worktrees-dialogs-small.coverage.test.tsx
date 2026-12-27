// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lock, Move and Delete-the-branch dialogs of worktrees-dialogs.tsx: what each asks, what git answers, and a form
// that is not the one the dialog made (the form shell is a stand-in for those cases).
// Run: npx vitest run src/renderer/views/worktrees/worktrees-dialogs-small.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import type { WtFormOptions, WtFormUi } from './WtFormDialog';

const shell = vi.hoisted(() => ({ stand: null as null | ((options: WtFormOptions) => Promise<unknown>) }));
vi.mock('./WtFormDialog', async (importActual) => {
  const actual = await importActual<typeof import('./WtFormDialog')>();
  return { ...actual, wtFormDialog: (options: WtFormOptions) => (shell.stand ? shell.stand(options) : actual.wtFormDialog(options)) };
});

import { wtForceDeleteBranchDialog, wtLockDialog, wtMoveDialog } from './worktrees-dialogs';
import type { WtDialogHost, WtDialogTabState } from './worktrees-dialogs';
import type { Worktree, WorktreeRepo } from './worktrees-list';

const project = { id: 'cov-small' };
const repo: WorktreeRepo = { id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [] };
const win: { api?: object } = window;
const wt = (over: Partial<Worktree> = {}): Worktree => ({ path: '/code/app.worktrees/fix', exists: true, branch: 'fix', ...over });

let tab: WtDialogTabState;
let host: WtDialogHost;
const notices: unknown[] = [];

beforeEach(() => {
  tab = { repositories: [repo], settings: null, dialogOpen: false };
  notices.length = 0;
  host = {
    tabState: () => tab,
    setNotice: (_project, notice) => {
      notices.push(notice);
    },
    reload: () => Promise.resolve(),
    sessionsByWorktree: () => new Map(),
  };
  win.api = {};
});

afterEach(() => {
  shell.stand = null;
  vi.restoreAllMocks();
  delete win.api;
  document.body.innerHTML = '';
});

const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const confirm = (): HTMLButtonElement => pickOf(HTMLButtonElement, '.add-project-add-btn');
const cancel = (): void => {
  fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
};

/** A form shell that hands onReady and submit a dialog the test built, and resolves with what submit gave. */
function standIn(dialog: HTMLElement): { ready(): void; submit(): Promise<unknown>; options(): WtFormOptions } {
  let seen: WtFormOptions | null = null;
  const ui: WtFormUi = { dialog, confirmBtn: document.createElement('button'), setError: () => {}, setConfirm: () => {} };
  shell.stand = (options) => {
    seen = options;
    return Promise.resolve(null);
  };
  return {
    ready: () => {
      must(seen).onReady?.(ui);
    },
    submit: async () => await must(seen).submit(ui),
    options: () => must(seen),
  };
}

describe('the Delete the branch dialog', () => {
  test('it names the branch and the first line of why; Delete removes it, notices and reloads', async () => {
    const del = vi.fn().mockResolvedValue({ ok: true });
    win.api = { deleteWorktreeBranch: del };
    const answer = wtForceDeleteBranchDialog(project, repo, { branch: 'fix', why: 'not fully merged\nsecond line' }, host);
    expect(pick('.wt-dialog h3').textContent).toBe('Delete fix anyway?');
    expect(pick('.wt-dialog-body').textContent).toContain('not fully merged');
    expect(pick('.wt-dialog-body').textContent).not.toContain('second line');
    fireEvent.click(confirm());
    expect(await answer).toBe(true);
    expect(del).toHaveBeenCalledWith(project.id, '/code/app', 'fix', { force: true });
    expect(notices).toEqual([{ kind: 'ok', text: 'Deleted the branch fix' }]);
  });

  test('without a reason, and when git refuses, the dialog stays open with its error; Cancel answers null', async () => {
    win.api = { deleteWorktreeBranch: vi.fn().mockResolvedValue({ ok: false }) };
    const answer = wtForceDeleteBranchDialog(project, repo, { branch: 'fix', why: undefined }, host);
    expect(document.querySelector('.wt-hint')).toBeNull();
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not delete the branch.');
    cancel();
    expect(await answer).toBeNull();
    expect(notices).toEqual([]);
  });

  test("git's own reason is shown when it gives one", async () => {
    win.api = { deleteWorktreeBranch: vi.fn().mockResolvedValue({ ok: false, error: 'branch is checked out' }) };
    const answer = wtForceDeleteBranchDialog(project, repo, { branch: 'fix', why: 'why' }, host);
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('branch is checked out');
    cancel();
    await answer;
  });
});

describe('the Lock dialog', () => {
  test('Lock sends the reason, trimmed, then notices and reloads', async () => {
    const lock = vi.fn().mockResolvedValue({ ok: true });
    win.api = { lockWorktree: lock };
    const answer = wtLockDialog(project, wt(), host);
    expect(pick('.wt-dialog h3').textContent).toBe('Lock fix');
    fireEvent.change(pickOf(HTMLInputElement, '#wt-l-reason'), { target: { value: '  on the USB drive ' } });
    fireEvent.click(confirm());
    expect(await answer).toBe(true);
    expect(lock).toHaveBeenCalledWith(project.id, '/code/app.worktrees/fix', 'on the USB drive');
    expect(notices).toEqual([{ kind: 'ok', text: 'Locked fix' }]);
  });

  test("a refusal stays open with git's reason or ours; Cancel answers null", async () => {
    win.api = { lockWorktree: vi.fn().mockResolvedValueOnce({ ok: false, error: 'already locked' }).mockResolvedValueOnce({ ok: false }) };
    const answer = wtLockDialog(project, wt(), host);
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('already locked');
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not lock the worktree.');
    cancel();
    expect(await answer).toBeNull();
  });

  test('a form with no reason field locks with an empty reason', async () => {
    const lock = vi.fn().mockResolvedValue({ ok: true });
    win.api = { lockWorktree: lock };
    const form = standIn(document.createElement('div'));
    await wtLockDialog(project, wt(), host);
    await form.submit();
    expect(lock).toHaveBeenCalledWith(project.id, '/code/app.worktrees/fix', '');
  });
});

describe('the Move dialog', () => {
  test("it starts on the worktree's folder, with the cursor at the end, and Move asks git", async () => {
    const move = vi.fn().mockResolvedValue({ ok: true, path: '/code/moved' });
    win.api = { moveWorktree: move };
    const answer = wtMoveDialog(project, wt({ attached: true }), host);
    const input = pickOf(HTMLInputElement, '#wt-m-path');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
    expect(pick('.wt-dialog-body').textContent).toContain('default folder and track folders follow');
    fireEvent.change(input, { target: { value: ' /code/moved ' } });
    fireEvent.click(confirm());
    expect(await answer).toEqual({ ok: true, path: '/code/moved' });
    expect(move).toHaveBeenCalledWith(project.id, '/code/app.worktrees/fix', '/code/moved');
    expect(notices).toEqual([{ kind: 'ok', text: 'Moved fix to /code/moved' }]);
  });

  test('the same folder, an empty one and a refusal stay open with their error; Cancel answers null', async () => {
    win.api = { moveWorktree: vi.fn().mockResolvedValueOnce({ ok: false, error: 'target exists' }).mockResolvedValueOnce({ ok: false }) };
    const answer = wtMoveDialog(project, wt(), host);
    const input = pickOf(HTMLInputElement, '#wt-m-path');
    expect(pick('.wt-dialog-body').textContent).not.toContain('default folder');
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Choose a different folder.');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Choose a different folder.');
    fireEvent.change(input, { target: { value: '/elsewhere' } });
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('target exists');
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not move the worktree.');
    cancel();
    expect(await answer).toBeNull();
  });

  test("Choose… puts the picked folder and the worktree's name in the field; a cancelled or odd pick changes nothing", async () => {
    const browse = vi.fn().mockResolvedValueOnce('/media/disk//').mockResolvedValueOnce(null).mockResolvedValueOnce(42);
    win.api = { browseFolder: browse };
    const answer = wtMoveDialog(project, wt(), host);
    const input = pickOf(HTMLInputElement, '#wt-m-path');
    fireEvent.click(pick('#wt-m-browse'));
    await settle();
    expect(input.value).toBe('/media/disk/fix');
    fireEvent.click(pick('#wt-m-browse'));
    await settle();
    fireEvent.click(pick('#wt-m-browse'));
    await settle();
    expect(input.value).toBe('/media/disk/fix');
    cancel();
    await answer;
  });

  test('a form with no path field or no Choose button is left alone, and submits an empty folder', async () => {
    const bare = document.createElement('div');
    const form = standIn(bare);
    await wtMoveDialog(project, wt(), host);
    expect(() => {
      form.ready();
    }).not.toThrow();
    expect(await form.submit()).toEqual({ error: 'Choose a different folder.' });

    const field = document.createElement('input');
    field.id = 'wt-m-path';
    field.value = '/x';
    const withField = document.createElement('div');
    withField.append(field);
    document.body.append(withField);
    const second = standIn(withField);
    await wtMoveDialog(project, wt(), host);
    expect(() => {
      second.ready();
    }).not.toThrow();
    expect(document.activeElement).toBe(field);
  });

  test('a field without selection support is only focused', async () => {
    const field = document.createElement('input');
    field.id = 'wt-m-path';
    field.value = '/x';
    Object.defineProperty(field, 'setSelectionRange', { value: undefined });
    const host2 = document.createElement('div');
    host2.append(field);
    document.body.append(host2);
    const form = standIn(host2);
    await wtMoveDialog(project, wt(), host);
    expect(() => {
      form.ready();
    }).not.toThrow();
    expect(document.activeElement).toBe(field);
  });
});
