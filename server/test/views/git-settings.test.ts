// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Git settings: the repository's, its remotes, Git's user and the preferences of the graph.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { keys, open, repository, type Opened } from './git-fixtures';

const answers = (extra: Answers = {}): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-git-graph-repo-config': { config: { perRemoteVisibility: { fork: false }, fetchAndPruneTags: true } },
  'set-git-graph-repo-config': { ok: true },
  'export-git-graph-repo-config': { ok: true, path: '/work/app/.git-graph.json' },
  'get-git-graph-remotes': {
    remotes: [
      { name: 'origin', url: 'https://example.com/r.git' },
      { name: 'fork', url: 'https://example.com/f.git' },
    ],
  },
  'run-git-graph-action': { ok: true },
  'get-git-graph-user-details': { details: { local: { name: 'Ann', email: 'ann@example.com' } } },
  'get-git-graph-global-preferences': { preferences: { graphColours: ['#111111'] } },
  'set-git-graph-global-preferences': { ok: true },
  'clear-git-graph-avatar-cache': null,
  ...extra,
});

const view = (extra: Answers = {}, options = {}): Promise<Opened> => open('git.settings', answers(extra), options);

const last = (opened: Opened, method: Parameters<Opened['link']['callsOf']>[0]): unknown[] => [...(opened.link.callsOf(method).at(-1) ?? [])];

const remotes = (opened: Opened): Promise<string> => keys(opened, 'ctrl+n');
const user = (opened: Opened): Promise<string> => keys(opened, 'ctrl+n', 'ctrl+n');
const global = (opened: Opened): Promise<string> => keys(opened, 'ctrl+p');

test('saves what changed of a repository, and nothing when nothing did', async () => {
  const opened = await view();
  assert.match(await opened.see(), /Custom display name/);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('set-git-graph-repo-config').length, 0);
  await opened.type('My app');
  assert.match(await keys(opened, 'ctrl+s'), /Saved/);
  assert.deepEqual(last(opened, 'set-git-graph-repo-config')[2], { customDisplayName: 'My app' });
  assert.match(await keys(opened, 'ctrl+o'), /Exported: \/work\/app\/\.git-graph\.json/);
  await opened.destroy();
});

test('a refusal to save or export is said', async () => {
  const opened = await view({ 'set-git-graph-repo-config': { error: 'read only' }, 'export-git-graph-repo-config': { ok: true } });
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /read only/);
  assert.match(await keys(opened, 'ctrl+o'), /in the repository/);
  await opened.destroy();
  const none = await view({}, { missing: ['export-git-graph-repo-config'] });
  await keys(none, 'ctrl+o');
  assert.equal(none.link.callsOf('export-git-graph-repo-config').length, 0);
  await none.destroy();
});

test('adds, edits, deletes and fetches remotes, and shows or hides them in the graph', async () => {
  const opened = await view();
  assert.match(await remotes(opened), /\[ \] fork/);
  // One form, with both fields, as the desktop's dialog.
  const form = await keys(opened, 'n');
  assert.match(form, /Add Remote[\s\S]*Name[\s\S]*URL/);
  await opened.type('up');
  await keys(opened, 'return');
  await opened.type('https://example.com/u.git');
  await keys(opened, 'return');
  assert.deepEqual(last(opened, 'run-git-graph-action').slice(2), ['addRemote', { name: 'up', url: 'https://example.com/u.git' }]);
  assert.match(await keys(opened, 'e'), /Edit Remote origin/);
  await keys(opened, 'return', 'return');
  assert.deepEqual(last(opened, 'run-git-graph-action').slice(2), ['editRemote', { oldName: 'origin', newName: 'origin', url: 'https://example.com/r.git' }]);
  await keys(opened, 'n', 'escape');
  // With no address nothing is added, and the form says why.
  await keys(opened, 'n');
  await opened.type('half');
  assert.match(await keys(opened, 'return', 'return'), /URL is required\./);
  await keys(opened, 'escape');
  assert.equal(last(opened, 'run-git-graph-action')[2], 'editRemote');
  await keys(opened, 'd', 'y');
  assert.equal(last(opened, 'run-git-graph-action')[2], 'deleteRemote');
  assert.match(await keys(opened, 'd', 'n', 'f'), /Fetch Remote origin/);
  await keys(opened, 'space', 'ctrl+s');
  assert.deepEqual(last(opened, 'run-git-graph-action')[3], { remote: 'origin', prune: true, pruneTags: false });
  await keys(opened, 'n');
  await opened.type('-x');
  assert.match(await keys(opened, 'return', 'return'), /cannot start with "-"/);
  await keys(opened, 'escape', 'space');
  assert.deepEqual(last(opened, 'set-git-graph-repo-config')[2], { perRemoteVisibility: { fork: false, origin: false } });
  await opened.destroy();
});

test('a repository with no remotes and no settings', async () => {
  const opened = await view({ 'get-git-graph-remotes': {}, 'get-git-graph-repo-config': {}, 'run-git-graph-action': { error: 'no' } });
  assert.match(await remotes(opened), /No remotes configured/);
  await keys(opened, 'e', 'd', 'f');
  assert.equal(opened.link.callsOf('run-git-graph-action').length, 0);
  // What git refuses stays in the form.
  await keys(opened, 'n');
  await opened.type('up');
  await keys(opened, 'return');
  await opened.type('https://example.com/u.git');
  assert.match(await keys(opened, 'return'), /Error: no/);
  await opened.destroy();
});

test('remotes or settings that cannot be read say why', async () => {
  for (const method of ['get-git-graph-remotes', 'get-git-graph-repo-config']) {
    const opened = await view({ [method]: { error: 'broken config' } });
    assert.match(await remotes(opened), /broken config/);
    assert.doesNotMatch(await opened.see(), /No remotes configured/);
    await opened.destroy();
  }
});

test('saves the user name and email, for this repository or for all', async () => {
  const opened = await view();
  assert.match(await user(opened), /Ann/);
  await keys(opened, 'ctrl+s');
  assert.deepEqual(last(opened, 'run-git-graph-action')[3], { global: false, name: 'Ann', email: 'ann@example.com' });
  await keys(opened, 'ctrl+r', 'ctrl+s');
  assert.deepEqual(last(opened, 'run-git-graph-action')[3], { global: true, name: null, email: null });
  await opened.destroy();
});

test('a refusal to save the user is said', async () => {
  const opened = await view({ 'run-git-graph-action': { error: 'denied' }, 'get-git-graph-user-details': {} });
  await user(opened);
  assert.match(await keys(opened, 'ctrl+s'), /denied/);
  await opened.destroy();
});

test('saves the global preferences, and clears the avatar cache', async () => {
  const opened = await view();
  assert.match(await global(opened), /Date format/);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('set-git-graph-global-preferences').length, 0);
  assert.match(await keys(opened, 'right', 'ctrl+s'), /Saved/);
  assert.deepEqual(last(opened, 'set-git-graph-global-preferences')[0], { dateFormat: 'date-only' });
  await keys(opened, 'ctrl+l');
  assert.equal(opened.link.callsOf('clear-git-graph-avatar-cache').length, 1);
  await opened.destroy();
});

test('preferences that cannot be read say so, and an engine with no cache to clear offers none', async () => {
  const failed = await view({ 'get-git-graph-global-preferences': { error: 'gone' } }, { missing: ['clear-git-graph-avatar-cache'] });
  assert.match(await global(failed), /gone/);
  await keys(failed, 'ctrl+l');
  assert.equal(failed.link.callsOf('clear-git-graph-avatar-cache').length, 0);
  await failed.destroy();
});

test('what was typed and not saved is not lost with a tab or a scope unless said yes', async () => {
  const opened = await view();
  await opened.type('My app');
  assert.match(await keys(opened, 'ctrl+n'), /Not saved: the repository settings/);
  await keys(opened, 'n');
  assert.match(await opened.see(), /My app/);
  assert.match(await keys(opened, 'ctrl+n', 'y'), /\[ \] fork/);
  await keys(opened, 'ctrl+n');
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+r'), /Not saved: the user details/);
  assert.match(await keys(opened, 'y'), /all repositories/);
  await keys(opened, 'ctrl+n', 'right');
  assert.match(await keys(opened, 'ctrl+n'), /Not saved: the graph preferences/);
  await keys(opened, 'y');
  await opened.destroy();
});

test('a Mercurial project has none of these settings', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } });
  assert.match(await opened.see(), /this project uses Mercurial/);
  assert.equal(opened.link.callsOf('get-git-graph-repo-config').length, 0);
});

test('a folder with no repository says so', async () => {
  const opened = await view({ 'get-project-git-info': { repositories: [repository({ git: false })] } });
  assert.match(await opened.see(), /No Git repository here/);
  await opened.destroy();
});

test('an Issue Regex that does not compile, or a provider with no branch, is not saved', async () => {
  const opened = await view({ 'get-git-graph-repo-config': { config: { issueLinking: { regex: '(', url: 'u' }, pullRequestProvider: { kind: 'github', destBranch: 'main' } } } });
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /Issue Regex is not a valid regular expression/);
  assert.equal(opened.link.callsOf('set-git-graph-repo-config').length, 0);
  await opened.destroy();
});
