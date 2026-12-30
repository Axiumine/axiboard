// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-dialogs.tsx: the tab's default host, the preload call, the markup helpers and the Remove dialog (what it
// asks for each kind of worktree, what it answers, the notices and the second question about an unmerged branch).
// Run: npx vitest run src/renderer/views/worktrees/worktrees-dialogs.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import { wtActions } from './wt-actions';
import { wtTabState } from './worktrees-actions';
import { dialogListHtml } from '../../ui/dialog-list';
import { defaultDialogHost, wtApi, wtAttr, wtCheck, wtRemoveDialog, wtWithDialog } from './worktrees-dialogs';
import type { WtDialogHost, WtDialogTabState } from './worktrees-dialogs';
import type { LiveSession, Worktree, WorktreeRepo } from './worktrees-list';
import { unchecked } from '../../../../testing/stand-in';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const project = { id: 'cov-dialogs' };
const repo: WorktreeRepo = { id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [] };
const win: { api?: object } = window;

let tab: WtDialogTabState;
let live: Map<string, LiveSession[]>;
let host: WtDialogHost;
const notices: unknown[] = [];
const reloads: unknown[] = [];

beforeEach(() => {
  tab = { repositories: [repo], settings: null, dialogOpen: false };
  live = new Map();
  notices.length = 0;
  reloads.length = 0;
  host = {
    tabState: () => tab,
    setNotice: (_project, notice) => {
      notices.push(notice);
    },
    reload: () => {
      reloads.push(true);
      return Promise.resolve();
    },
    sessionsByWorktree: () => live,
  };
  win.api = {};
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
const wt = (over: Partial<Worktree> = {}): Worktree => ({ path: '/code/app.worktrees/fix', exists: true, branch: 'fix', ...over });

describe('the default host and the preload call', () => {
  test("the host reads the tab's state, notices, reloads and the sessions by worktree", () => {
    expect(defaultDialogHost.tabState(project.id)).toBe(wtTabState(project.id));
    const setNotice = vi.spyOn(wtActions(), 'setNotice').mockReturnValue(undefined);
    defaultDialogHost.setNotice(project, { kind: 'ok', text: 'Done' });
    expect(setNotice).toHaveBeenCalledWith(project, { kind: 'ok', text: 'Done' });
    const reload = vi.spyOn(wtActions(), 'reload').mockResolvedValue(undefined);
    void defaultDialogHost.reload(project);
    expect(reload).toHaveBeenCalledWith(project);
    expect(defaultDialogHost.sessionsByWorktree(null)).toBeInstanceOf(Map);
  });

  test('a call with no window, no such method, a throw or no answer comes back as an error', async () => {
    expect(await wtApi('nothing')).toEqual({ error: 'This version of Axiboard cannot do that.' });
    vi.stubGlobal('window', undefined);
    expect(await wtApi('nothing')).toEqual({ error: 'This version of Axiboard cannot do that.' });
    vi.unstubAllGlobals();
    win.api = {
      answer: () => Promise.resolve({ ok: true }),
      silent: () => Promise.resolve(undefined),
      broken: () => {
        throw new Error('boom');
      },
      plain: () => {
        throw unchecked<Error>('text');
      },
      nothing: () => {
        throw unchecked<Error>(null);
      },
    };
    expect(await wtApi('answer', 1)).toEqual({ ok: true });
    expect(await wtApi('silent')).toEqual({ error: 'No answer from Axiboard.' });
    expect(await wtApi('broken')).toEqual({ error: 'boom' });
    expect(await wtApi('plain')).toEqual({ error: 'text' });
    expect(await wtApi('nothing')).toEqual({ error: 'null' });
  });
});

describe('the markup helpers', () => {
  test('wtAttr escapes what a quoted attribute cannot hold and reads nothing as empty', () => {
    expect(wtAttr(`a&b"c'd<e>`)).toBe('a&amp;b&quot;c&#39;d&lt;e&gt;');
    expect(wtAttr(null)).toBe('');
    expect(wtAttr(undefined)).toBe('');
    expect(wtAttr(3)).toBe('3');
  });

  test('a dialog list is capped and says how many more', () => {
    expect(dialogListHtml(['a<b'])).toBe('<div class="np-tree mono done-running-list"><span class="np-tree-item">a&lt;b</span></div>');
    expect(dialogListHtml(['a', 'b', 'c'], 2)).toContain('<em>+ 1 more</em>');
    expect(dialogListHtml(Array.from({ length: 9 }, (_, i) => String(i)))).toContain('<em>+ 1 more</em>');
  });

  test('a check box line has its help only when it has one, and may be checked', () => {
    expect(wtCheck('x', 'Label')).toBe('<label class="wt-check"><input type="checkbox" id="x" ><span>Label</span></label>');
    expect(wtCheck('y"', 'Label', '<b>help</b>', true)).toBe('<label class="wt-check"><input type="checkbox" id="y&quot;" checked><span>Label<span class="wt-check-help"><b>help</b></span></span></label>');
  });

  test('the tab is marked busy while a dialog is open, even when it fails', async () => {
    expect(await wtWithDialog(project, () => Promise.resolve(tab.dialogOpen), host)).toBe(true);
    expect(tab.dialogOpen).toBe(false);
    await expect(wtWithDialog(project, () => Promise.reject(new Error('no')), host)).rejects.toThrow('no');
    expect(tab.dialogOpen).toBe(false);
    // The default host reads the tab's own state.
    expect(await wtWithDialog(project, () => Promise.resolve(wtTabState(project.id).dialogOpen))).toBe(true);
  });
});

describe('the Remove dialog', () => {
  test('a worktree with everything shows every warning and every box, and Cancel answers null', async () => {
    live.set('/code/app.worktrees/fix', [{ sessionId: 's1', name: 'Fixing' }, { sessionId: 's2', summary: 'Summary' }, { sessionId: 's3' }]);
    tab.settings = { preRemoveCmd: 'npm run clean' };
    const answer = wtRemoveDialog(project, repo, wt({ locked: true, lockReason: 'on a USB drive', dirty: true, attached: true }), host);
    const text = pick('.wt-dialog-body').textContent;
    expect(text).toContain('3 running sessions here will lose their folder.');
    expect(text).toContain('Fixing');
    expect(text).toContain('Summary');
    expect(text).toContain('s3');
    expect(text).toContain('Locked: on a USB drive');
    expect(text).toContain('They are lost');
    expect(text).toContain('Runs npm run clean first.');
    expect(text).toContain('It is detached from the project too.');
    expect(pick('#wt-r-branch').closest('label')?.textContent).toContain('fix');
    expect(tab.dialogOpen).toBe(true);
    // Locked and dirty: the button waits for both boxes.
    expect(confirm().disabled).toBe(true);
    fireEvent.click(pick('#wt-r-unlock'));
    expect(confirm().disabled).toBe(true);
    fireEvent.click(pick('#wt-r-force'));
    expect(confirm().disabled).toBe(false);
    expect(confirm().textContent).toBe('Remove and discard changes');
    cancel();
    expect(await answer).toBeNull();
    expect(tab.dialogOpen).toBe(false);
  });

  test('one session says its folder; a lock without a reason and a clean worktree have their own help', async () => {
    live.set('/code/app.worktrees/fix', [{ sessionId: 's1' }]);
    const answer = wtRemoveDialog(project, repo, wt({ locked: true, branch: null }), host);
    const text = pick('.wt-dialog-body').textContent;
    expect(text).toContain('1 running session here will lose its folder.');
    expect(text).toContain('It is locked.');
    expect(text).toContain('Only needed if it has any.');
    expect(document.querySelector('#wt-r-branch')).toBeNull();
    expect(document.querySelector('.wt-hint code')).toBeNull();
    cancel();
    await answer;
  });

  test('a folder that is already gone says so and has no boxes to discard', async () => {
    const answer = wtRemoveDialog(project, repo, wt({ exists: false }), host);
    expect(pick('.wt-dialog-body').textContent).toContain('The folder is already gone');
    expect(document.querySelector('#wt-r-force')).toBeNull();
    expect(confirm().disabled).toBe(false);
    cancel();
    await answer;
  });

  test('git answering that the worktree is dirty, or failing, keeps the dialog open with why', async () => {
    const remove = vi.fn().mockResolvedValueOnce({ dirty: true }).mockResolvedValueOnce({ ok: false, error: 'locked', output: 'details' }).mockResolvedValueOnce({ ok: false });
    win.api = { removeWorktree: remove };
    const answer = wtRemoveDialog(project, repo, wt(), host);
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toContain('It has uncommitted changes.');
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('locked\n\ndetails');
    fireEvent.click(confirm());
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not remove the worktree.');
    expect(remove).toHaveBeenCalledWith(project.id, '/code/app.worktrees/fix', { unlock: false, force: false, deleteBranch: false });
    cancel();
    expect(await answer).toBeNull();
  });

  test('a removal tells the notice and reloads; the boxes are passed on', async () => {
    const remove = vi.fn().mockResolvedValue({ ok: true, branchDeleted: true, branch: 'fix' });
    win.api = { removeWorktree: remove };
    const answer = wtRemoveDialog(project, repo, wt({ locked: true }), host);
    fireEvent.click(pick('#wt-r-unlock'));
    fireEvent.click(pick('#wt-r-force'));
    fireEvent.click(pick('#wt-r-branch'));
    fireEvent.click(confirm());
    expect(await answer).toEqual({ ok: true, branchDeleted: true, branch: 'fix' });
    expect(remove).toHaveBeenCalledWith(project.id, '/code/app.worktrees/fix', { unlock: true, force: true, deleteBranch: true });
    expect(notices).toEqual([{ kind: 'ok', text: 'Removed fix and the branch fix' }]);
    expect(reloads).toHaveLength(1);
  });

  test('a branch that stays is told, and an unmerged one is asked about again', async () => {
    win.api = { removeWorktree: vi.fn().mockResolvedValue({ ok: true, branchError: 'checked out elsewhere' }) };
    const first = wtRemoveDialog(project, repo, wt(), host);
    fireEvent.click(confirm());
    await first;
    expect(notices.at(-1)).toEqual({ kind: 'error', text: 'Removed fix, but the branch stays: checked out elsewhere' });

    notices.length = 0;
    win.api = { removeWorktree: vi.fn().mockResolvedValue({ ok: true, unmerged: true, branch: 'fix', branchError: 'not fully merged\nmore' }) };
    const second = wtRemoveDialog(project, repo, wt(), host);
    fireEvent.click(confirm());
    await settle();
    await settle();
    expect(pick('.wt-dialog h3').textContent).toBe('Delete fix anyway?');
    cancel();
    await second;
    expect(notices).toEqual([{ kind: 'ok', text: 'Removed fix' }]);
  });

  test('a worktree with no branch asks about a missing one with an empty name', async () => {
    win.api = { removeWorktree: vi.fn().mockResolvedValue({ ok: true, unmerged: true }) };
    const answer = wtRemoveDialog(project, repo, wt({ branch: null }), host);
    fireEvent.click(confirm());
    await settle();
    await settle();
    expect(must(document.querySelector('.wt-dialog h3')).textContent).toBe('Delete  anyway?');
    cancel();
    await answer;
  });
});
