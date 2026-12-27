// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees-create.tsx, the controls: wireCreateForm over the markup of the form body with a stand-in preload api and
// fake timers: the mode switch, the folder suggestion (and answers that arrive late), the branch lists and the
// local files, Choose…, the repository select and the submit.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-create.coverage-b.test.tsx
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must, pick, pickOf } from '../../../../testing/cov24-helpers';
import { createDialogHtml, readCreateForm, wireCreateForm } from './worktrees-create';
import type { CreateApi, ApiAnswer, CreateFormHandle } from './worktrees-create';
import type { WorktreeRepo } from './worktrees-list';
import { unchecked } from '../../../../testing/stand-in';

const app: WorktreeRepo = { id: '/code/app/.git', name: 'app', mainPath: '/code/app', worktrees: [] };
const lib: WorktreeRepo = { id: '/code/lib/.git', name: 'lib', mainPath: '/code/lib', worktrees: [] };
const BRANCHES = { ok: true, mainBranch: 'main', local: [{ name: 'main' }, { name: 'dev' }], remote: [{ name: 'origin/x', remote: 'origin' }], checkedOut: { main: '/code/app' } };

let answers: Record<string, unknown>;
let calls: [string, unknown[]][];
let errors: string[];
let dialog: HTMLElement;
let handle: CreateFormHandle;

const api: CreateApi = (name, ...args) => {
  calls.push([name, args]);
  const answer = answers[name];
  const value: unknown = typeof answer === 'function' ? Reflect.apply(answer, undefined, args) : answer;
  // Each test says what main answers, also what the type rules out (a picked folder is a text).
  return Promise.resolve(unchecked<ApiAnswer | undefined>(value));
};
const callsOf = (name: string) => calls.filter(([n]) => n === name);

/** Draw the form body and wire it, as the dialog's onReady does. */
function open(repos: readonly WorktreeRepo[] = [app, lib], start: WorktreeRepo = app, wired: readonly WorktreeRepo[] = repos): void {
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the test renders markup the app itself built, to read it back
  const view = render(<div dangerouslySetInnerHTML={{ __html: createDialogHtml(repos, start, {}, '') }} />);
  dialog = must(view.container.firstElementChild instanceof HTMLElement ? view.container.firstElementChild : null);
  handle = wireCreateForm(
    {
      dialog,
      setError: (text) => {
        errors.push(text);
      },
    },
    { projectId: 'p', repos: wired, start, api },
  );
}
const flush = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  errors = [];
  answers = {
    listWorktreeBranches: BRANCHES,
    listEnvFiles: { files: ['.env', '.env.local'], defaults: ['.env'] },
    suggestWorktreePath: { ok: true, path: '/code/app.worktrees/suggested' },
    createWorktree: { ok: true, worktree: { path: '/code/app.worktrees/feat' } },
  };
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('opening the form', () => {
  test('it reads the branches and the local files, fills the lists and focuses the branch name', async () => {
    open();
    await flush();
    expect(document.activeElement).toBe(pick('#wt-c-branch'));
    expect([...dialog.querySelectorAll('#wt-c-start option')].map((o) => o.textContent)).toEqual(['HEAD of the main worktree (main)', 'main', 'dev', 'origin/x']);
    expect(pickOf(HTMLSelectElement, '#wt-c-existing').value).toBe('dev');
    expect(pickOf(HTMLInputElement, '#wt-c-local').value).toBe('x');
    expect([...dialog.querySelectorAll<HTMLInputElement>('#wt-c-env input')].map((i) => i.checked)).toEqual([true, false]);
    // The folder is suggested once the branches are in, after the pause.
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('');
    await flush(150);
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('/code/app.worktrees/suggested');
    expect(callsOf('suggestWorktreePath')[0]?.[1]).toEqual(['p', '/code/app', '']);
  });

  test('a read of the branches that fails says why, or says it could not', async () => {
    answers.listWorktreeBranches = { ok: false, error: 'not a git repository' };
    open();
    await flush();
    expect(errors).toEqual(['not a git repository']);
    answers.listWorktreeBranches = null;
    open([app], app);
    await flush();
    expect(errors.at(-1)).toBe('Could not read the branches.');
  });

  test('no local files, or an answer with none, leaves the list out; defaults may be missing', async () => {
    answers.listEnvFiles = { files: [] };
    open();
    await flush();
    expect(dialog.querySelector('#wt-c-env input')).toBeNull();
    answers.listEnvFiles = undefined;
    open();
    await flush();
    expect(dialog.querySelector('#wt-c-env input')).toBeNull();
    answers.listEnvFiles = { files: ['.env'] };
    open();
    await flush();
    expect(dialog.querySelectorAll('#wt-c-env input:checked')).toHaveLength(0);
  });
});

describe('the folder suggestion', () => {
  test('the mode switch shows its fields and suggests again; the fields change it too', async () => {
    open();
    await flush(200);
    answers.suggestWorktreePath = (...args: unknown[]) => ({ ok: true, path: `/s/${String(args[2])}` });
    fireEvent.click(pickOf(HTMLInputElement, 'input[name="wt-c-mode"][value="existing"]'));
    expect(dialog.querySelector<HTMLElement>('[data-for="existing"]')?.hidden).toBe(false);
    expect(dialog.querySelector<HTMLElement>('[data-for="new"]')?.hidden).toBe(true);
    await flush(150);
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('/s/dev');
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-existing'), { target: { value: 'main' } });
    await flush(150);
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('/s/main');
    fireEvent.click(pickOf(HTMLInputElement, 'input[name="wt-c-mode"][value="detached"]'));
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-detach'), { target: { value: 'dev' } });
    await flush(150);
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('/s/dev');
    fireEvent.click(pickOf(HTMLInputElement, 'input[name="wt-c-mode"][value="new"]'));
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'feat/y' } });
    await flush(150);
    expect(pickOf(HTMLInputElement, '#wt-c-path').value).toBe('/s/feat/y');
  });

  test('picking a remote branch names the local one and suggests; typing the local name suggests again', async () => {
    open();
    await flush(200);
    fireEvent.click(pickOf(HTMLInputElement, 'input[name="wt-c-mode"][value="remote"]'));
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-remote'), { target: { value: 'origin/x' } });
    expect(pickOf(HTMLInputElement, '#wt-c-local').value).toBe('x');
    const before = callsOf('suggestWorktreePath').length;
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-local'), { target: { value: 'mine' } });
    await flush(150);
    expect(callsOf('suggestWorktreePath').length).toBeGreaterThan(before);
  });

  test('a folder the user typed is not replaced, and clearing it gives the suggestion back', async () => {
    open();
    await flush(200);
    const path = pickOf(HTMLInputElement, '#wt-c-path');
    fireEvent.input(path, { target: { value: '/mine' } });
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'a' } });
    await flush(150);
    expect(path.value).toBe('/mine');
    fireEvent.input(path, { target: { value: '  ' } });
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'b' } });
    await flush(150);
    expect(path.value).toBe('/code/app.worktrees/suggested');
  });

  test('a suggestion that fails, or that was typed over while it was read, is dropped', async () => {
    open();
    await flush(200);
    const path = pickOf(HTMLInputElement, '#wt-c-path');
    path.value = '';
    answers.suggestWorktreePath = { ok: false };
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'a' } });
    await flush(150);
    expect(path.value).toBe('');
    // The user types a folder while the answer is on its way.
    let release: (value: unknown) => void = () => {};
    answers.suggestWorktreePath = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'b' } });
    await flush(150);
    fireEvent.input(path, { target: { value: '/typed' } });
    release({ ok: true, path: '/late' });
    await flush();
    expect(path.value).toBe('/typed');
  });

  test('an older answer does not overwrite a newer one', async () => {
    open();
    await flush(200);
    const path = pickOf(HTMLInputElement, '#wt-c-path');
    const releases: ((value: unknown) => void)[] = [];
    answers.suggestWorktreePath = () =>
      new Promise((resolve) => {
        releases.push(resolve);
      });
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'a' } });
    await flush(150);
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'b' } });
    await flush(150);
    must(releases[1])({ ok: true, path: '/second' });
    await flush();
    must(releases[0])({ ok: true, path: '/first' });
    await flush();
    expect(path.value).toBe('/second');
  });
});

describe('Choose…, the repository and the submit', () => {
  test('Choose… sets the folder from the parent picked; a cancelled or odd pick does nothing', async () => {
    open();
    await flush(200);
    const path = pickOf(HTMLInputElement, '#wt-c-path');
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'feat/z' } });
    answers.browseFolder = null;
    path.value = '';
    fireEvent.click(pick('#wt-c-browse'));
    await flush();
    answers.browseFolder = 7;
    fireEvent.click(pick('#wt-c-browse'));
    await flush();
    expect(path.value).toBe('');
    answers.browseFolder = '/media/disk/';
    fireEvent.click(pick('#wt-c-browse'));
    await flush();
    expect(path.value).toBe('/media/disk/feat-z');
    // The folder was picked: it is not suggested over any more.
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'other' } });
    await flush(150);
    expect(path.value).toBe('/media/disk/feat-z');
  });

  test('another repository clears the error and reads its own branches and files; an unknown one keeps the current', async () => {
    open();
    await flush(200);
    calls.length = 0;
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-repo'), { target: { value: '1' } });
    await flush();
    expect(errors).toEqual(['']);
    expect(callsOf('listWorktreeBranches')[0]?.[1]).toEqual(['p', '/code/lib']);
    expect(callsOf('listEnvFiles')[0]?.[1]).toEqual(['/code/lib']);
  });

  test('an option the form has but the dialog was not given keeps the current repository', async () => {
    open([app, lib], app, [app]);
    await flush(200);
    calls.length = 0;
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-repo'), { target: { value: '1' } });
    await flush();
    expect(callsOf('listWorktreeBranches')[0]?.[1]).toEqual(['p', '/code/app']);
  });

  test('an answer about a repository left behind is ignored', async () => {
    open();
    await flush(200);
    const branchReleases: ((value: unknown) => void)[] = [];
    const envReleases: ((value: unknown) => void)[] = [];
    answers.listWorktreeBranches = () =>
      new Promise((resolve) => {
        branchReleases.push(resolve);
      });
    answers.listEnvFiles = () =>
      new Promise((resolve) => {
        envReleases.push(resolve);
      });
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-repo'), { target: { value: '1' } });
    fireEvent.change(pickOf(HTMLSelectElement, '#wt-c-repo'), { target: { value: '0' } });
    must(branchReleases[1])({ ...BRANCHES, local: [{ name: 'fresh' }] });
    must(envReleases[1])({ files: ['.fresh'] });
    await flush();
    must(branchReleases[0])({ ...BRANCHES, local: [{ name: 'stale' }] });
    must(envReleases[0])({ files: ['.stale'] });
    await flush();
    expect(pickOf(HTMLSelectElement, '#wt-c-existing').value).toBe('fresh');
    expect(dialog.querySelector('#wt-c-env')?.textContent).toContain('.fresh');
    expect(dialog.querySelector('#wt-c-env')?.textContent).not.toContain('.stale');
  });

  test('a form with one repository has no select to change', async () => {
    open([app], app);
    await flush(200);
    expect(dialog.querySelector('#wt-c-repo')).toBeNull();
  });

  test("Create worktree answers the error of the form, or git's, or the outcome", async () => {
    open();
    await flush(200);
    expect(await handle.submit()).toEqual({ error: 'Name the new branch.' });
    fireEvent.input(pickOf(HTMLInputElement, '#wt-c-branch'), { target: { value: 'feat' } });
    answers.createWorktree = { ok: false, error: 'branch exists' };
    expect(await handle.submit()).toEqual({ error: 'branch exists' });
    answers.createWorktree = null;
    expect(await handle.submit()).toEqual({ error: 'Could not create the worktree.' });
    answers.createWorktree = { ok: true, worktree: { path: '/w' } };
    fireEvent.click(pick('#wt-c-attach'));
    const done = await handle.submit();
    expect(done).toEqual({ result: { ok: true, worktree: { path: '/w' } }, runPost: false, after: 'none' });
    const spec = must(callsOf('createWorktree').at(-1))[1][1];
    expect(spec).toMatchObject({ repoPath: '/code/app', mode: 'new', branch: 'feat', startPoint: '', attach: true, copyEnv: ['.env'] });
  });
});

describe('reading the form', () => {
  test('a form with no mode chosen is a new branch, and one with no boxes has them off', () => {
    const view = render(<div dangerouslySetInnerHTML={{ __html: createDialogHtml([app], app) }} />);
    const root = must(view.container.firstElementChild instanceof HTMLElement ? view.container.firstElementChild : null);
    for (const id of ['#wt-c-attach']) must(root.querySelector(id)).remove();
    pickOf(HTMLInputElement, 'input[name="wt-c-mode"]:checked', root).checked = false;
    const values = readCreateForm(root);
    expect(values.mode).toBe('new');
    expect(values.attach).toBe(false);
    expect(values.post).toBe(false);
    expect(values.envChecked).toEqual([]);
  });
});
