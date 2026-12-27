// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-action-dialogs.tsx beyond the goldens: the default environment (the real form dialog, the template preview and
// the pattern text), the settings dialog end to end, Remove merged with failures, and forms that lack a part the
// dialog expects.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-action-dialogs.coverage.test.tsx
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import { createWorktreeActionDialogs, defaultDialogEnv } from './worktrees-action-dialogs';
import type { WtActionDialogsEnv, WtDialogUi, WtFormDialogOptions } from './worktrees-action-dialogs';
import { wtTabState } from './worktrees-actions';
import type { WtActionProject } from './worktrees-actions';
import type { WorktreeRepo } from './worktrees-list';

const project: WtActionProject & { root: string } = { id: 'cov-adlg', root: '/proj' };
const repo: WorktreeRepo = { id: '/w/shop/.git', name: 'shop', mainPath: '/w/shop', worktrees: [] };
const win: { api?: object } = window;
const actions = { setNotice: vi.fn(), reload: vi.fn(() => Promise.resolve()) };

beforeEach(() => {
  win.api = {};
  actions.setNotice.mockClear();
  actions.reload.mockClear();
  Object.assign(wtTabState(project.id), { repositories: [repo], settings: null, dialogOpen: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete win.api;
  document.body.innerHTML = '';
});

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  });

/** A form shell that keeps the options it is given and answers `answer`; `ui` is built over `dialog`. */
function standIn(dialog: HTMLElement, answer: unknown = null): { env: Partial<WtActionDialogsEnv>; options(): WtFormDialogOptions; ui: WtDialogUi } {
  let seen: WtFormDialogOptions | null = null;
  const ui: WtDialogUi = { dialog, confirmBtn: document.createElement('button'), setError: vi.fn(), setConfirm: vi.fn() };
  return {
    env: {
      formDialog: (options) => {
        seen = options;
        return Promise.resolve(answer);
      },
    },
    options: () => must(seen),
    ui,
  };
}

describe('the default environment', () => {
  test('the template is previewed and the patterns are written as the dialogs do', () => {
    expect(defaultDialogEnv.previewTemplate('$BASE_NAME/$REF_NAME', repo, 'feat/x', '/proj')).toBe('shop/feat-x');
    expect(defaultDialogEnv.patternsText(['.env*', 'config/local.json'])).toBe('.env*\nconfig/local.json');
    expect(defaultDialogEnv.patternsText(undefined)).toBe('');
  });

  test('a dialog marks the tab busy while it is open, even when it fails', async () => {
    const state = wtTabState(project.id);
    expect(await defaultDialogEnv.withDialog(project, () => Promise.resolve(state.dialogOpen))).toBe(true);
    expect(state.dialogOpen).toBe(false);
    await expect(defaultDialogEnv.withDialog(project, () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(state.dialogOpen).toBe(false);
  });

  test("the form dialog is the page's: it opens and Cancel answers null", async () => {
    const answer = defaultDialogEnv.formDialog({ title: 'Hello', html: '<p>x</p>', submit: () => true });
    expect(pick('.wt-dialog h3').textContent).toBe('Hello');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
    expect(await answer).toBeNull();
  });
});

describe('the settings dialog', () => {
  test('it shows the settings, previews the template as it is typed and saves what was typed', async () => {
    Object.assign(wtTabState(project.id), { settings: { pathTemplate: '$BASE_PATH.wt/$REF_NAME', copyPatterns: ['.env'], copyIgnores: ['.env.example'], postCreateCmd: 'npm i', preRemoveCmd: 'npm run bye', startAfterCreate: 'claude' } });
    const setSettings = vi.fn().mockResolvedValue({ ok: true, settings: { pathTemplate: '/t' } });
    win.api = { setWorktreeSettings: setSettings };
    const d = createWorktreeActionDialogs(actions);
    const answer = d.settings(project);
    expect(pickOf(HTMLInputElement, '#wt-s-template').value).toBe('$BASE_PATH.wt/$REF_NAME');
    expect(pick('#wt-s-preview').textContent).toBe('/w/shop.wt/feature-example');
    expect(pickOf(HTMLTextAreaElement, '#wt-s-copy').value).toBe('.env');
    expect(pickOf(HTMLSelectElement, '#wt-s-after').value).toBe('claude');
    fireEvent.input(pickOf(HTMLInputElement, '#wt-s-template'), { target: { value: '' } });
    expect(pick('#wt-s-preview').textContent).toBe('/w/shop.worktrees/feature-example');
    fireEvent.input(pickOf(HTMLInputElement, '#wt-s-template'), { target: { value: ' $PROJECT_ROOT/wt ' } });
    expect(pick('#wt-s-preview').textContent).toBe(' /proj/wt ');
    expect(pickOf(HTMLInputElement, '#wt-s-post-agents').checked).toBe(false);
    fireEvent.click(pickOf(HTMLInputElement, '#wt-s-post-agents'));
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await answer;
    expect(setSettings).toHaveBeenCalledWith(project.id, {
      pathTemplate: '$PROJECT_ROOT/wt',
      copyPatterns: '.env',
      copyIgnores: '.env.example',
      postCreateCmd: 'npm i',
      postCreateForAgents: true,
      preRemoveCmd: 'npm run bye',
      startAfterCreate: 'claude',
    });
    expect(wtTabState(project.id).settings).toEqual({ pathTemplate: '/t' });
    expect(actions.setNotice).toHaveBeenCalledWith(project, { kind: 'ok', text: 'Saved the worktree settings' });
  });

  test('the command for agents is shown ticked when it is on, and unticking it saves it off', async () => {
    Object.assign(wtTabState(project.id), { settings: { postCreateForAgents: true } });
    const setSettings = vi.fn().mockResolvedValue({ ok: true });
    win.api = { setWorktreeSettings: setSettings };
    const answer = createWorktreeActionDialogs(actions).settings(project);
    expect(pickOf(HTMLInputElement, '#wt-s-post-agents').checked).toBe(true);
    fireEvent.click(pickOf(HTMLInputElement, '#wt-s-post-agents'));
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await answer;
    expect(setSettings).toHaveBeenCalledWith(project.id, expect.objectContaining({ postCreateForAgents: false }));
  });

  test('with no repository to sample there is no preview line; a refusal stays open with its reason; Cancel changes nothing', async () => {
    Object.assign(wtTabState(project.id), { repositories: [{ ...repo, error: 'broken' }] });
    win.api = { setWorktreeSettings: vi.fn().mockResolvedValueOnce({ ok: false, error: 'read only' }).mockResolvedValueOnce({ ok: false }) };
    const d = createWorktreeActionDialogs(actions);
    const answer = d.settings(project);
    expect(document.querySelector('#wt-s-preview')).toBeNull();
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('read only');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await settle();
    expect(pick('.wt-dialog-error').textContent).toBe('Could not save the settings.');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-cancel-btn'));
    expect(await answer).toBeNull();
    expect(actions.setNotice).not.toHaveBeenCalled();
  });

  test('a form without its fields is wired and read as empty', async () => {
    const setSettings = vi.fn().mockResolvedValue({ ok: true });
    win.api = { setWorktreeSettings: setSettings };
    const form = standIn(document.createElement('div'), true);
    const d = createWorktreeActionDialogs(actions, form.env);
    await d.settings(project);
    expect(() => {
      must(form.options().onReady)(form.ui);
    }).not.toThrow();
    await form.options().submit(form.ui);
    expect(setSettings).toHaveBeenCalledWith(project.id, { pathTemplate: '', copyPatterns: '', copyIgnores: '', postCreateCmd: '', postCreateForAgents: false, preRemoveCmd: '', startAfterCreate: '' });
  });

  test('a form with a template field and no preview line wires only the field', async () => {
    const field = document.createElement('input');
    field.id = 'wt-s-template';
    const dialog = document.createElement('div');
    dialog.append(field);
    const form = standIn(dialog, null);
    await createWorktreeActionDialogs(actions, form.env).settings(project);
    expect(() => {
      must(form.options().onReady)(form.ui);
    }).not.toThrow();
    expect(() => {
      field.dispatchEvent(new Event('input'));
    }).not.toThrow();
  });
});

describe('Remove merged', () => {
  const merged = {
    ok: true,
    base: 'main',
    worktrees: [
      { path: '/w/a', branch: 'a', eligible: true },
      { path: '/w/b', branch: 'b', eligible: true },
      { path: '/w/c', branch: 'c', eligible: true },
    ],
  };

  test('failures are told with the removals that went through, and the list is reloaded', async () => {
    const remove = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: false, error: 'locked' }).mockResolvedValueOnce({ ok: true, branchError: 'not fully merged\nmore' });
    win.api = {
      getMergedWorktrees: () => Promise.resolve(merged),
      listWorktreeBranches: () => Promise.resolve({ ok: true, local: [{ name: 'main' }], remote: [] }),
      removeWorktree: remove,
    };
    const d = createWorktreeActionDialogs(actions);
    const answer = d.merged(project, repo);
    await settle();
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await settle();
    await settle();
    await answer;
    expect(remove).toHaveBeenCalledTimes(3);
    expect(actions.setNotice).toHaveBeenCalledWith(project, {
      kind: 'error',
      text: 'Removed 1 merged worktree; 3 problems',
      output: 'a: failed\nb: locked\nc: removed, but the branch stays: not fully merged',
    });
    expect(actions.reload).toHaveBeenCalledWith(project);
  });

  test('a removal with nothing wrong is told as done, and nothing is ticked to remove with no box', async () => {
    win.api = {
      getMergedWorktrees: () => Promise.resolve(merged),
      listWorktreeBranches: () => Promise.resolve({ ok: true }),
      removeWorktree: vi.fn().mockResolvedValue({ ok: true }),
    };
    const answer = createWorktreeActionDialogs(actions).merged(project, repo);
    await settle();
    expect(pickOf(HTMLSelectElement, '#wt-x-base').value).toBe('main');
    fireEvent.click(pickOf(HTMLButtonElement, '.add-project-add-btn'));
    await settle();
    await settle();
    await answer;
    expect(actions.setNotice).toHaveBeenCalledWith(project, { kind: 'ok', text: 'Removed 3 merged worktrees' });
  });

  test('a form with no list or base select is wired without them; a submit with nothing ticked asks for one', async () => {
    win.api = {
      getMergedWorktrees: () => Promise.resolve(merged),
      listWorktreeBranches: () => Promise.resolve({ ok: true, local: [{ name: 'main' }], remote: [] }),
    };
    const form = standIn(document.createElement('div'), null);
    await createWorktreeActionDialogs(actions, form.env).merged(project, repo);
    expect(() => {
      must(form.options().onReady)(form.ui);
    }).not.toThrow();
    expect(form.ui.setConfirm).toHaveBeenCalledWith(null, false);
    expect(await form.options().submit(form.ui)).toEqual({ error: 'Tick at least one worktree.' });
  });
});
