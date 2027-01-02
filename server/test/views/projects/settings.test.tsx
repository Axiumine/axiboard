// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Settings tab: every row of the desktop's, and what Enter does on each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import type { Project } from '@axiboard/shared/remote/dto';
import { VIEWS } from '../../../src/views/projects/index';
import { copyRepoPage } from '../../../src/views/projects/repo-page';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { show, type Shown } from '../../support/work';
import { assertInOrder } from '../../support/in-order';
import { shifted, viewIn } from '../support/pick';
import { fakeDeps } from '../support/fakes';
import { answers, SETTINGS } from './fixtures';

async function open(changes: Partial<Project> = {}, more: Answers = {}, link: FakeLinkOptions = {}): Promise<Shown> {
  return show(VIEWS, { projectId: 'p1' }, answers(changes, more), { width: 120, height: 70, link });
}

/** The cursor goes to the row that reads so, and Enter opens it. */
async function openRow(screen: Shown, text: string): Promise<void> {
  await screen.press('home');
  if (text !== 'Name') await screen.click(text);
  await screen.press('return');
}

const opened = (screen: Shown): string => screen.place().viewId;

test('the settings of a project, in the order of the desktop', async () => {
  const screen = await open();
  const frame = await screen.frame();
  assertInOrder(frame, 'Project ', 'Name', 'Icon', 'Initials WE', 'Project folder', 'Sessions start in', 'Project folder (web)', 'Claude account', 'Automatic', 'Default agent', 'None', 'Review before landing');
  assert.match(frame, /Folders[\s\S]*app[\s\S]*on main · modified · \/code\/app[\s\S]*⎇ wt[\s\S]*on feat · from \/code\/api[\s\S]*Attach folder…[\s\S]*Worktree branch[\s\S]*web · same in every repo/);
  assert.match(frame, /Tracks[\s\S]*Core[\s\S]*starts in web · Claude Code[\s\S]*Old[\s\S]*done · starts in app · gone[\s\S]*Free[\s\S]*starts in web · Ask each time[\s\S]*New track…/);
  assert.match(frame, /Activity[\s\S]*\[x] Index of the actions[\s\S]*Download the history…[\s\S]*Data[\s\S]*About 2 KB of the database[\s\S]*Delete old data…/);
  assert.match(frame, /Language servers[\s\S]*Changes save as you make them[\s\S]*Mark as done[\s\S]*Remove project…/);
  await screen.destroy();
});

test('a project with nothing attached, a chosen start folder and a snooze says so', async () => {
  const screen = await open({ folders: [], tracks: [], defaultCwd: '/r/other', claudeConfigDir: 'gone', sharedBranch: false, snoozedUntil: '2099-01-01T09:00:00Z', status: 'active' });
  const frame = await screen.frame();
  assert.match(frame, /Sessions start in[\s\S]*\/r\/other[\s\S]*Claude account[\s\S]*gone/);
  assert.match(frame, /None attached\.[\s\S]*Sessions run in the project folder\.[\s\S]*each worktree names its own[\s\S]*No tracks\./);
  assert.match(frame, /Wake now[\s\S]*Mark as done/);
  // What a track is stands under the list, where it wraps, with the cursor on the row that makes one.
  await screen.click('New track…');
  assert.match(await screen.frame(), /A track is one line of work with its own sessions, start folder and CLI\./);
  await openRow(screen, 'Wake now');
  assert.deepEqual(screen.link.callsOf('update-project'), [['p1', { snoozedUntil: null }]]);
  await screen.destroy();
});

test('what the engine has not is left out, and a finished project reopens', async () => {
  const missing = ['get-claude-accounts', 'get-harnesses', 'get-agents', 'get-activity-settings', 'get-project-data', 'lsp-project-servers', 'get-agent-landing-settings', 'get-project-git-status', 'import-project-icon', 'get-project-icon'] as const;
  const screen = await open({ status: 'done', slug: '', icon: '1' }, {}, { missing });
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Claude account|Default agent|Review before landing|Activity|Delete old data|Language servers/);
  assert.match(frame, /Reopen project/);
  assert.match(frame, /Web · same in every repo/);
  // A track has no agent to choose where the engine has no agents.
  await openRow(screen, 'Core');
  assert.deepEqual(screen.offered(), ['new-schedule', 'rename', 'done', 'cwd', 'cli', 'delete']);
  await screen.answer(null);
  // A row with nothing to change takes Enter all the same.
  await openRow(screen, 'Icon');
  assert.equal(screen.asked(), '');
  await openRow(screen, 'Reopen project');
  assert.deepEqual(screen.link.callsOf('update-project'), [['p1', { status: 'active' }]]);
  await screen.destroy();
});

test('the name, the icon, the folder and where sessions start', async () => {
  const screen = await open({ icon: '1' }, { 'get-project-icon': { icon: '1', dataUrl: null }, 'remove-project-icon': { ok: true } });
  await openRow(screen, 'Name');
  assert.match(screen.asked(), /Rename project/);
  await screen.answer(null);
  await openRow(screen, 'Icon');
  assert.deepEqual(screen.offered(), ['choose', 'remove']);
  assert.match(await screen.frame(), /A PNG, JPEG, GIF or WebP in place of the initials, at most 1024 × 1024 pixels and 1 MB\./);
  await screen.answer('choose');
  assert.match(screen.asked(), /Icon from a file/);
  await screen.answer(null);
  await openRow(screen, 'Icon');
  await screen.answer('remove');
  await screen.answer(true);
  assert.equal(screen.link.callsOf('remove-project-icon').length, 1);
  await openRow(screen, 'Icon');
  await screen.answer(null);
  await openRow(screen, 'Sessions start in');
  assert.match(screen.asked(), /Sessions start in/);
  await screen.answer(null);
  await openRow(screen, 'Project folder');
  assert.equal(opened(screen), 'files.tree');
  await openRow(screen, 'Review before landing');
  assert.equal(opened(screen), 'landing.rules');
  await screen.destroy();
});

test('a picture is chosen for a project with none', async () => {
  const screen = await open({}, {}, { missing: ['remove-project-icon'] });
  await openRow(screen, 'Icon');
  assert.deepEqual(screen.offered(), ['choose']);
  await screen.answer(null);
  await screen.destroy();
});

test('the Claude account is one there is, Automatic, or a new folder', async () => {
  const added = (folder: string) => (folder === '~/full' ? { ok: false, confirm: 'It has files.' } : { ok: true, id: 'n' });
  const screen = await open({ claudeConfigDir: 'w' }, { 'add-claude-folder': added });
  await openRow(screen, 'Claude account');
  assert.deepEqual(screen.offered(), ['', 'w', 'h', 'new']);
  assert.match(await screen.frame(), /local\.sh or the shell: last time Work[\s\S]*\/h · not signed in/);
  await screen.answer('h');
  assert.deepEqual(screen.link.callsOf('update-project'), [['p1', { claudeConfigDir: 'h' }]]);
  await openRow(screen, 'Claude account');
  await screen.answer('new');
  await screen.answer('~/work');
  assert.deepEqual(screen.link.callsOf('update-project')[1], ['p1', { claudeConfigDir: 'n' }]);
  for (const last of [null, '~/full']) {
    await openRow(screen, 'Claude account');
    await screen.answer('new');
    await screen.answer(last);
  }
  // The folder with other files asked once more, and the no left the account as it was.
  await screen.answer(false);
  await openRow(screen, 'Claude account');
  await screen.answer('');
  assert.deepEqual(screen.link.callsOf('update-project').slice(2), [['p1', { claudeConfigDir: null }]]);
  await openRow(screen, 'Claude account');
  await screen.answer(null);
  screen.link.answer('get-claude-accounts', { accounts: [], current: '', pending: false });
  await screen.run(() => screen.link.emit('claude-accounts-changed', null));
  await openRow(screen, 'Claude account');
  assert.match(await screen.frame(), /local\.sh or the shell(?!:)/);
  await screen.answer(null);
  await screen.destroy();
});

test('the default agent of the project and of a track', async () => {
  const defaults = { project: 'a2', tracks: { t1: 'a1' } };
  const screen = await open({}, { 'get-agent-defaults': defaults });
  assert.match(await screen.frame(), /Draft \(cannot start\)/);
  await openRow(screen, 'Default agent');
  assert.deepEqual(screen.offered(), ['', 'a2', 'a1']);
  await screen.answer('a1');
  await openRow(screen, 'Default agent');
  await screen.answer('');
  await openRow(screen, 'Default agent');
  await screen.answer(null);
  await openRow(screen, 'Core');
  await screen.answer('agent');
  assert.deepEqual(screen.offered(), ['', 'a1']);
  await screen.answer('');
  await openRow(screen, 'Free');
  await screen.answer('agent');
  await screen.answer(null);
  assert.deepEqual(screen.link.callsOf('set-agent-default'), [
    ['project', 'p1', 'a1'],
    ['project', 'p1', null],
    ['track', 't1', null],
  ]);
  await screen.destroy();
});

test('a default that can start, and no agent at all', async () => {
  const chosen = await open({}, { 'get-agent-defaults': { project: 'a1', tracks: {} } });
  assert.match(await chosen.frame(), /Default agent\s+Reviewer/);
  await chosen.destroy();
  const none = await open({}, { 'get-agent-profiles': [] });
  assert.doesNotMatch(await none.frame(), /Default agent/);
  await none.destroy();
});

test('a folder is looked in, linked to its repository and detached', async () => {
  const web = (folder: string) => (folder === '/code/app' ? { ok: true, url: 'https://example.com/acme/app' } : { ok: true, url: null });
  const screen = await open({}, {}, { computer: { 'get-folder-repo-url': web } });
  await openRow(screen, 'app');
  assert.deepEqual(screen.offered(), ['detach', 'files', 'web', 'settings']);
  assert.match(await screen.frame(), /https:\/\/example\.com\/acme\/app/);
  await screen.answer('web');
  assert.equal(screen.noticed(), 'https://example.com/acme/app');
  await openRow(screen, '⎇ wt');
  assert.deepEqual(screen.offered(), ['detach', 'delete', 'files', 'web', 'settings']);
  await screen.answer('web');
  assert.match(screen.noticed(), /no web page/);
  await openRow(screen, 'app');
  await screen.answer('files');
  assert.deepEqual(screen.place().target, { projectId: 'p1', folder: '/code/app' });
  await openRow(screen, 'app');
  await screen.answer('settings');
  assert.equal(opened(screen), 'settings.folder');
  await screen.destroy();
});

test('a folder whose page cannot be asked has none, and an engine with no folder settings offers none', async () => {
  const screen = await open({}, {}, { computer: { 'get-folder-repo-url': () => Promise.reject(new Error('no git')) }, missing: ['set-folder-settings'] });
  await openRow(screen, 'app');
  assert.deepEqual(screen.offered(), ['detach', 'files', 'web']);
  await screen.answer('web');
  assert.match(screen.noticed(), /no web page/);
  await screen.destroy();
});

test('with no clipboard the address is said all the same', async () => {
  const deps = fakeDeps({}, [], {});
  deps.link.answer('get-folder-repo-url', { ok: true, url: 'https://example.com/acme/app' });
  await copyRepoPage(deps, '/code/app');
  assert.deepEqual(deps.dialogs.notices, ['https://example.com/acme/app']);
});

test('branches, tracks, the history, old data, language servers, done and removal', async () => {
  const screen = await open({}, { 'list-folders': { path: '/code', parent: null, folders: [] } });
  await openRow(screen, 'Attach folder…');
  assert.notEqual(screen.asked(), '');
  await screen.answer(null);
  await openRow(screen, 'Worktree branch');
  assert.match(screen.asked(), /Worktree branches/);
  await screen.answer(null);
  await openRow(screen, 'New track…');
  await screen.answer(null);
  await openRow(screen, 'Download the history…');
  await screen.answer(null);
  await openRow(screen, 'Delete old data…');
  assert.equal(opened(screen), 'database.project-data');
  assert.deepEqual(screen.place().target, { projectId: 'p1', focusOn: { delete: 'old' } });
  await openRow(screen, 'Language servers of the editor…');
  assert.equal(opened(screen), 'knowledge.language-servers');
  await openRow(screen, 'Space');
  assert.equal(screen.asked(), '');
  screen.link.answer('get-session-states', 'no list');
  await openRow(screen, 'Mark as done');
  assert.match(screen.asked(), /Mark Web as done\?/);
  await screen.answer(false);
  screen.link.answer('get-session-states', () => Promise.reject(new Error('gone')));
  await openRow(screen, 'Mark as done');
  await screen.answer(false);
  await openRow(screen, 'Remove project…');
  await screen.answer(null);
  assert.equal(screen.link.callsOf('delete-project').length, 0);
  await shifted(screen, 'r');
  await screen.destroy();
});

test('a switch of the activity turns at once, and those that need the index wait for it', async () => {
  const screen = await open();
  await openRow(screen, 'Tokens and cost');
  assert.deepEqual(screen.link.callsOf('save-activity-setting'), [['p1', 'cost', false]]);
  await openRow(screen, 'Index of the actions');
  assert.match(screen.asked(), /Turn off the index\?/);
  await screen.answer(false);
  await screen.destroy();
  const off = await open({}, { 'get-activity-settings': { ...SETTINGS, index: false } });
  await openRow(off, 'Tokens and cost');
  // The help under the list wraps where the screen ends.
  assertInOrder((await off.frame()).replace(/\s+/g, ' '), '[ ] Tokens and cost', 'Needs the index of the actions.');
  assert.equal(off.link.callsOf('save-activity-setting').length, 0);
  await off.destroy();
});

test('a project that is gone is said, and the command adds a folder to the session lists from anywhere', async () => {
  const gone = await open({ id: 'other' });
  assert.match(await gone.frame(), /This project is gone\./);
  await gone.destroy();
  const definition = viewIn(VIEWS, 'projects.settings');
  const Front = definition.front;
  assert.ok(Front);
  const link = createFakeLink({ 'list-folders': { path: '/code', parent: null, folders: [] } }, { computer: { 'add-project': { ok: true } } });
  let reloads = 0;
  const reload = (): void => {
    reloads += 1;
  };
  const data = { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload };
  const screen = await renderView({ ...definition, component: () => createElement(Front, { target: {}, data }) }, {}, link);
  const [command] = screen.hosts.stores.commands.offered.get().flat();
  assert.ok(command);
  assert.equal(command.label, 'Add a folder to the session lists…');
  await screen.run(() => command.run());
  await screen.press('return');
  assert.deepEqual(link.callsOf('add-project'), [['/code']]);
  assert.equal(reloads, 1);
  await screen.destroy();
});

test('the Data group is there while the room is counted, and says why it could not be', async () => {
  const counting = await open({}, { 'get-project-data': () => new Promise(() => undefined) });
  assert.match(await counting.frame(), /Space\s+Reading…[\s\S]*Delete old data…/);
  await counting.destroy();
  const failed = await open({}, { 'get-project-data': { error: 'locked' } });
  assert.match(await failed.frame(), /Space\s+locked[\s\S]*Delete old data…/);
  await failed.destroy();
});

test('at 80 columns the Data row keeps its number, and the whole sentence stands under the list', async () => {
  const screen = await show(VIEWS, { projectId: 'p1' }, answers(), { width: 80, height: 24 });
  await screen.press('end', 'up', 'up', 'up', 'up');
  const frame = await screen.frame();
  assert.match(frame, /Space\s+About 2 KB of the database(?!:)/);
  assert.match(frame, /of the database:\s+the\s+activity/);
  assert.match(frame, /sessions\s+are\s+not\s+counted\./);
  await screen.destroy();
});

test('asked for the Activity rows, the cursor goes to the first of them, and only the first time', async () => {
  const target = { projectId: 'p1', focusOn: { row: 'activity' } };
  const first = await show(VIEWS, target, answers(), { width: 120, height: 70 });
  await first.press('return');
  assert.match(first.asked(), /Turn off the index\?/);
  await first.destroy();
  // Coming back, the cursor is where the list starts.
  const again = await show(VIEWS, target, answers(), { width: 120, height: 70 });
  await again.press('return');
  assert.match(again.asked(), /Rename project/);
  await again.destroy();
});
