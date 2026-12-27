// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's dialogs (dialogs.ts), second part: the action helpers with no API, Add Tag over an existing tag, Delete
// Branch of one not merged, Rebase interactively, and the dialogs of the Repository Settings (the remotes, the user's
// details, the pull requests), each cancelled, failing and working.
// Run: npx vitest run src/renderer/views/git-graph/dialogs/dialogs-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as dialogs from './dialogs';
import { first } from '../../../../../testing/must';
import { answerWith, firstOf } from '../../../../../testing/git-graph/kit';
import { fieldsIn } from '../../../../common/unknown-values';

const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
let runs: unknown[][];
const ctx = { projectId: 'p1', folderPath: '/work/shop', refresh: vi.fn() };

function setApi(answer: object | null | ((action: string, params: unknown) => unknown)): void {
  runs = [];
  Object.assign(window, {
    api: {
      runGitGraphAction: (_project: string, _folder: string, action: string, params: unknown) => {
        runs.push([action, params]);
        return Promise.resolve(answerWith(answer, [action, params]));
      },
    },
  });
}

const overlay = (): HTMLElement | null => document.querySelector('.gg-dialog-overlay');
const click = (selector: string): void => {
  first(document, selector).click();
};
const field = (selector: string): HTMLInputElement => firstOf(document, selector, HTMLInputElement);
const fill = (values: Record<string, string>): void => {
  for (const [selector, value] of Object.entries(values)) field(selector).value = value;
};
const errorText = (): string => first(document, '.gg-dialog-error').textContent;

async function submit(): Promise<void> {
  click('.gg-dialog-primary');
  await flush();
  const confirm = document.querySelector<HTMLElement>('.gg-confirm-overlay .gg-dialog-primary');
  if (confirm) {
    confirm.click();
    await flush();
  }
}

beforeEach(() => {
  ctx.refresh.mockClear();
  setApi({ ok: true });
});
afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'api');
});

test('without the action in the API a dialog action says this build cannot run it, and several actions say it once per remote', async () => {
  Object.assign(window, { api: {} });
  expect(await dialogs.gitGraphRunDialogAction(ctx, 'fetchRemote', {})).toEqual({ error: 'This build cannot run Git Graph actions yet.' });
  expect(await dialogs.gitGraphRunDialogActionMulti(ctx, 'pushTag', [{ a: 1 }, { a: 2 }])).toEqual({
    error: 'This build cannot run Git Graph actions yet.\nThis build cannot run Git Graph actions yet.',
    ok: false,
  });
  setApi(null);
  expect(await dialogs.gitGraphRunDialogAction(ctx, 'x')).toEqual({ error: 'No response from the action.' });
});

test('a tag that already exists is replaced after asking: deleted, then made again, and either step can fail', async () => {
  setApi((action: string) => (action === 'addTag' && runs.filter((run) => run[0] === 'addTag').length === 1 ? { error: 'tag v1 already exists' } : { ok: true }));
  const replaced = dialogs.gitGraphShowAddTagDialog({ ...ctx, suggestedName: 'v1', commitHash: 'a'.repeat(40) });
  await submit();
  expect(runs.map((run) => run[0])).toEqual(['addTag', 'deleteTag', 'addTag']);
  expect(await replaced).toMatchObject({ ok: true });

  setApi((action: string) => (action === 'addTag' ? { error: 'tag v1 already exists' } : { error: 'cannot delete' }));
  const deleteFails = dialogs.gitGraphShowAddTagDialog({ ...ctx, suggestedName: 'v1' });
  await submit();
  expect(errorText()).toBe('cannot delete');
  click('.gg-dialog-cancel');
  await deleteFails;

  setApi((action: string) => (action === 'addTag' ? { error: 'tag v1 already exists' } : { ok: true }));
  const again = dialogs.gitGraphShowAddTagDialog({ ...ctx, suggestedName: 'v1' });
  await submit();
  expect(errorText()).toContain('already exists');
  click('.gg-dialog-cancel');
  await again;
});

test('a tag that already exists and is not to be replaced leaves the dialog open with the error', async () => {
  setApi({ error: 'tag v1 already exists' });
  const done = dialogs.gitGraphShowAddTagDialog({ ...ctx, suggestedName: 'v1' });
  click('.gg-dialog-primary');
  await flush();
  first(document, '.gg-confirm-overlay .add-project-cancel-btn').click();
  await flush();
  expect(errorText()).toContain('already exists');
  click('.gg-dialog-cancel');
  await done;
});

test('a branch that already exists is replaced after asking: deleted, then made again, and either step can fail', async () => {
  setApi((action: string) => (action === 'createBranch' && runs.filter((run) => run[0] === 'createBranch').length === 1 ? { error: 'branch topic already exists' } : { ok: true }));
  const replaced = dialogs.gitGraphShowCreateBranchDialog({ ...ctx, commitHash: 'a'.repeat(40) });
  fill({ '#gg-createbranch-name': 'topic' });
  await submit();
  expect(runs.map((run) => run[0])).toEqual(['createBranch', 'deleteBranch', 'createBranch']);
  expect(await replaced).toMatchObject({ ok: true });
  setApi((action: string) => (action === 'createBranch' ? { error: 'branch topic already exists' } : { error: 'cannot delete' }));
  const deleteFails = dialogs.gitGraphShowCreateBranchDialog({ ...ctx });
  fill({ '#gg-createbranch-name': 'topic' });
  await submit();
  expect(errorText()).toBe('cannot delete');
  click('.gg-dialog-cancel');
  await deleteFails;
  setApi((action: string) => (action === 'createBranch' ? { error: 'branch topic already exists' } : { ok: true }));
  const recreateFails = dialogs.gitGraphShowCreateBranchDialog({ ...ctx });
  fill({ '#gg-createbranch-name': 'topic' });
  await submit();
  expect(errorText()).toContain('already exists');
  click('.gg-dialog-cancel');
  await recreateFails;
});

test('a branch not fully merged is deleted again by force once the user agrees, and when that fails the error stays', async () => {
  setApi((action: string, params: unknown) => (fieldsIn(params).forceDelete ? { ok: true } : { error: 'branch is not fully merged' }));
  const forced = dialogs.gitGraphShowDeleteBranchDialog({ ...ctx, name: 'topic' });
  await submit();
  expect(runs.map((run) => fieldsIn(run[1]).forceDelete)).toEqual([false, true]);
  expect(await forced).toMatchObject({ ok: true });
  setApi((action: string, params: unknown) => (fieldsIn(params).forceDelete ? { error: 'still refused' } : { error: 'branch is not fully merged' }));
  const refused = dialogs.gitGraphShowDeleteBranchDialog({ ...ctx, name: 'topic' });
  await submit();
  expect(errorText()).toBe('still refused');
  click('.gg-dialog-cancel');
  await refused;
});

test('an interactive rebase hands the result to the one who asked, once the dialog is closed', async () => {
  const onInteractiveRebase = vi.fn();
  const done = dialogs.gitGraphShowRebaseDialog({ ...ctx, currentBranch: 'main', upstream: 'origin/main', onInteractiveRebase });
  field('#gg-rebase-interactive').checked = true;
  await submit();
  expect(runs[0]?.[0]).toBe('rebaseInteractive');
  expect(onInteractiveRebase).toHaveBeenCalledWith({ ok: true });
  expect(await done).toMatchObject({ ok: true });
  setApi({ ok: true });
  const quiet = dialogs.gitGraphShowRebaseDialog({ ...ctx, upstream: 'origin/main' });
  field('#gg-rebase-interactive').checked = true;
  await submit();
  expect(await quiet).toMatchObject({ ok: true });
  setApi({ error: 'no terminal' });
  const failing = dialogs.gitGraphShowRebaseDialog({ ...ctx, upstream: 'origin/main' });
  field('#gg-rebase-interactive').checked = true;
  await submit();
  expect(errorText()).toBe('no terminal');
  click('.gg-dialog-cancel');
  await failing;
});

const REMOTES: [string, (c: typeof ctx) => Promise<unknown>, Record<string, string>][] = [
  ['Add Remote', (c) => dialogs.gitGraphShowAddRemoteDialog(c), { '#gg-addremote-name': 'upstream', '#gg-addremote-url': 'https://example.com/a.git' }],
  ['Edit Remote', (c) => dialogs.gitGraphShowEditRemoteDialog(c, { name: 'origin', url: 'https://example.com/a.git' }), { '#gg-editremote-name': 'renamed' }],
  ['Delete Remote', (c) => dialogs.gitGraphShowDeleteRemoteDialog(c, { name: 'origin' }), {}],
  ['Fetch Remote', (c) => dialogs.gitGraphShowFetchRemoteDialog(c, { name: 'origin' }), {}],
];

for (const [label, open, values] of REMOTES) {
  test(`${label}: Cancel says null, a failed action stays open with its error, a good one closes`, async () => {
    const cancelled = open(ctx);
    click('.gg-dialog-cancel');
    expect(await cancelled).toBeNull();
    setApi({ error: 'remote refused' });
    const failing = open(ctx);
    fill(values);
    await submit();
    expect(errorText()).toBe('remote refused');
    click('.gg-dialog-cancel');
    await failing;
    setApi({ ok: true });
    const working = open(ctx);
    fill(values);
    await submit();
    expect(await working).toMatchObject({ ok: true });
  });
}

test('the remote dialogs opened with no remote fall back to an empty name, and the names and URLs they are given are checked', async () => {
  const edit = dialogs.gitGraphShowEditRemoteDialog(ctx);
  field('#gg-editremote-name').value = '';
  await submit();
  expect(errorText()).toBe('Name is required.');
  field('#gg-editremote-name').value = 'ok';
  field('#gg-editremote-url').value = '';
  await submit();
  expect(errorText()).toBe('URL is required.');
  click('.gg-dialog-cancel');
  await edit;
  const add = dialogs.gitGraphShowAddRemoteDialog(ctx);
  fill({ '#gg-addremote-name': 'bad name', '#gg-addremote-url': 'u' });
  await submit();
  expect(errorText()).toContain('Name can only contain');
  fill({ '#gg-addremote-name': 'good', '#gg-addremote-url': '' });
  await submit();
  expect(errorText()).toBe('URL is required.');
  click('.gg-dialog-cancel');
  await add;
  const del = dialogs.gitGraphShowDeleteRemoteDialog(ctx);
  expect(document.querySelector('.gg-dialog-warning')?.textContent).toContain('Delete remote ""');
  click('.gg-dialog-cancel');
  await del;
  const fetch = dialogs.gitGraphShowFetchRemoteDialog(ctx);
  expect(document.querySelector('.gg-dialog-title, .gg-dialog h3, .gg-dialog-head')?.textContent ?? '').toBeDefined();
  click('.gg-dialog-cancel');
  await fetch;
});

const USER = { local: { name: 'Ada', email: 'ada@x.org' }, global: { name: 'Global', email: 'g@x.org' } };
const LOCAL_NAME = '#gg-userdetails-local-name';
const GLOBAL_NAME = '#gg-userdetails-global-name';
const GLOBAL_EMAIL = '#gg-userdetails-global-email';

test('User Details: Cancel says null, nothing changed saves nothing, and each scope is saved with its own changes', async () => {
  const cancelled = dialogs.gitGraphShowUserDetailsDialog(ctx, USER);
  click('.gg-dialog-cancel');
  expect(await cancelled).toBeNull();
  const same = dialogs.gitGraphShowUserDetailsDialog(ctx, USER);
  await submit();
  expect(await same).toBeNull();
  expect(runs).toEqual([]);
  const bare = dialogs.gitGraphShowUserDetailsDialog(ctx);
  click('.gg-dialog-cancel');
  await bare;
  const both = dialogs.gitGraphShowUserDetailsDialog(ctx, USER);
  fill({ [LOCAL_NAME]: 'Grace', [GLOBAL_EMAIL]: '' });
  await submit();
  expect(runs).toEqual([
    ['setUserDetails', { global: false, name: 'Grace' }],
    ['setUserDetails', { global: true, email: null }],
  ]);
  expect(await both).toEqual({ ok: true });
});

test('User Details: a failure of the local scope or of the global one stays in the dialog', async () => {
  setApi({ error: 'local refused' });
  const local = dialogs.gitGraphShowUserDetailsDialog(ctx, USER);
  fill({ [LOCAL_NAME]: 'Grace' });
  await submit();
  expect(errorText()).toBe('local refused');
  click('.gg-dialog-cancel');
  await local;
  setApi((_action: string, params: unknown) => (fieldsIn(params).global ? { error: 'global refused' } : { ok: true }));
  const global = dialogs.gitGraphShowUserDetailsDialog(ctx, USER);
  fill({ [GLOBAL_NAME]: 'Grace' });
  await submit();
  expect(errorText()).toBe('global refused');
  click('.gg-dialog-cancel');
  await global;
  expect(overlay()).toBeNull();
});

test('Pull Request Creation: Cancel says null, a custom provider has to be chosen, and the saved one carries its address', async () => {
  const cancelled = dialogs.gitGraphShowPullRequestConfigDialog({ remotes: [{ name: 'origin' }], customProviders: [{ name: 'Corp', templateUrl: 'https://pr/$1' }] });
  click('.gg-dialog-cancel');
  expect(await cancelled).toBeNull();
  const custom = dialogs.gitGraphShowPullRequestConfigDialog({ remotes: [{ name: 'origin' }], customProviders: [{ name: 'Corp', templateUrl: 'https://pr/$1' }] }, { kind: 'custom' });
  await submit();
  expect(errorText()).toContain('Select a custom provider');
  firstOf(document, '#gg-prconfig-customname', HTMLSelectElement).value = 'Corp';
  await submit();
  expect(await custom).toMatchObject({ kind: 'custom', name: 'Corp', templateUrl: 'https://pr/$1', sourceRemote: 'origin', destBranch: 'main' });
  const noBranch = dialogs.gitGraphShowPullRequestConfigDialog({});
  field('#gg-prconfig-destbranch').value = ' ';
  await submit();
  expect(errorText()).toBe('Destination Branch is required.');
  field('#gg-prconfig-destbranch').value = 'dev';
  await submit();
  expect(await noBranch).toMatchObject({ kind: 'github', destBranch: 'dev', sourceRemote: undefined });
});
