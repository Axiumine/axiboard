// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is offered of the session in front: its actions in the palette and on ctrl+] m, and the menu of a right click.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { App, createAppHosts } from '../../src/ui/app';
import { VIEWS as SESSIONS } from '../../src/views/sessions/index';
import { VIEWS as TERMINAL } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import type { FakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

const VIEWS = [...TERMINAL, ...SESSIONS];

const later = { until: '2099-01-01T09:00:00Z', note: '' };

// A project as the engine gives it, with its lists: its menu reads them.
const project = (id: string, name: string) => ({ id, name, root: `/work/${name}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });
const PROJECTS = [{ ...project('harbor', 'harbor-app'), starred: true }, project('notes', 'field-notes')];

function engine(): FakeLink {
  const link = createDemoLink();
  link.answer('get-project-tree', { projects: PROJECTS });
  link.answer('get-sessions-later', { isOn: true, bySession: { s2: later } });
  link.answer('get-session-pull-requests', { bySession: {} });
  link.answer('get-changed-sessions', ['s1']);
  link.answer('list-pending-diffs', []);
  link.answer('get-session-previews', {});
  link.answer('toggle-star', null);
  return link;
}

async function open(link: FakeLink, width = 120) {
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width, height: 40 });
  return { ...screen, hosts };
}

test('the session in front has its actions on ctrl+] m and in the palette', async () => {
  const link = engine();
  const shell = await open(link);
  await shell.click('Add the tide table');
  await shell.press('ctrl+]');
  assert.match(await shell.frame(), /m session/);
  await shell.press('m');
  assert.match(await shell.frame(), /Add the tide table[\s\S]*Rename…[\s\S]*Changes it made/);
  await shell.press('escape');
  const reads = link.callsOf('get-sessions-later').length;
  await shell.press('ctrl+]', 'space');
  await shell.type('Pin');
  await shell.press('return');
  assert.deepEqual(link.callsOf('toggle-star'), [['s1']]);
  // What an action changes is read again.
  assert.ok(link.callsOf('get-sessions-later').length > reads);
  await shell.press('ctrl+]', 'space');
  await shell.type('Session actions');
  await shell.press('return');
  assert.match(await shell.frame(), /Mark as unread|Mark as read/);
  await shell.destroy();
});

test('a right click on a session of the side bar opens its menu, where the interface is', async () => {
  const link = engine();
  const shell = await open(link, 80);
  await shell.rightClick('Fix the map zoom');
  assert.match(await shell.frame(), /─ Fix the map zoom ─/);
  const [menu] = shell.hosts.dialogs.asked.get();
  assert.ok(menu?.kind === 'pick' && menu.choices.some((choice) => choice.title === 'Stop'));
  assert.equal(shell.hosts.navigation.places.get().top.target.sessionId, undefined);
  await shell.press('escape');
  // A project of the side bar has its menu too.
  await shell.rightClick('field-notes');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'field-notes');
  await shell.press('escape');
  await shell.run(() => shell.hosts.commands.openMenu({ sessionId: 'nobody' }));
  await shell.run(() => shell.hosts.commands.openMenu({ projectId: 'nowhere' }));
  await shell.run(() => shell.hosts.commands.openMenu({}));
  assert.equal(shell.hosts.dialogs.asked.get().length, 0);
  link.answer('get-sessions-later', () => {
    throw new Error('no marks');
  });
  await shell.rightClick('Add the tide table');
  assert.equal(shell.hosts.dialogs.notice.get()?.text, 'no marks');
  await shell.destroy();
});

test('an older engine with no marks, and a session only the archive has', async () => {
  const full = engine();
  const missing: ReadonlySet<RemoteMethod> = new Set(['get-sessions-later', 'get-session-pull-requests', 'get-changed-sessions']);
  const old = { sessionId: 's9', name: 'Old one', projectPath: '/work/harbor-app', archived: 1 };
  full.answer('get-projects', (archived: unknown) => (archived ? [{ folder: 'f', projectPath: '/work/harbor-app', sessions: [old] }] : []));
  const link: FakeLink = { ...full, has: (method) => !missing.has(method) };
  const shell = await open(link);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 's9' }));
  await shell.press('ctrl+]', 'm');
  assert.match(await shell.frame(), /Old one[\s\S]*Unarchive/);
  assert.equal(full.callsOf('get-changed-sessions').length, 0);
  await shell.press('escape');
  // An archived session is in no list the shell reads: what an action changed is read again.
  const archived = (): number => full.callsOf('get-projects').filter(([all]) => all === true).length;
  const before = archived();
  await shell.press('ctrl+]', 'space');
  await shell.type('Pin');
  await shell.press('return');
  assert.ok(archived() > before);
  await shell.run(() => shell.hosts.navigation.navigation.open('terminal.live', { sessionId: 'gone' }));
  await shell.press('ctrl+]', 'm');
  assert.equal(shell.hosts.dialogs.asked.get().length, 0);
  await shell.destroy();
});

test('marks that cannot be read leave the actions of the session there', async () => {
  const link = engine();
  link.answer('get-changed-sessions', () => {
    throw new Error('no marks');
  });
  const shell = await open(link);
  await shell.click('Add the tide table');
  await shell.press('ctrl+]', 'm');
  assert.equal(shell.hosts.dialogs.asked.get()[0]?.title, 'Add the tide table');
  await shell.destroy();
});

test('the message being written goes with the session to its new id', async () => {
  const link = engine();
  const shell = await open(link);
  shell.hosts.drafts.keep('chat:s1', 'half');
  await shell.run(() => link.emit('session-detected', 's1', 'real'));
  assert.equal(shell.hosts.drafts.read('chat:real'), 'half');
  await shell.run(() => link.emit('session-forked', 'real', 'forked'));
  await shell.run(() => link.emit('session-forked', 7, 'x'));
  await shell.run(() => link.emit('session-forked', 'forked', 7));
  assert.equal(shell.hosts.drafts.read('chat:forked'), 'half');
  await shell.destroy();
});

test('a right click on a session of the Sessions list opens its menu', async () => {
  const link = engine();
  const screen = await renderView(viewIn(SESSIONS, 'sessions.list'), {}, link, { width: 120, height: 30 });
  await screen.rightClick('Export to Markdown');
  assert.equal(screen.hosts.dialogs.asked.get()[0]?.title, 'Export to Markdown');
  await screen.destroy();
});

test('the palette makes a project, a track in the project in front and a scheduled task', async () => {
  const link = engine();
  link.answer('create-track', null);
  const shell = await open(link);
  const palette = async (name: string): Promise<void> => {
    await shell.press('ctrl+]', 'space');
    await shell.type(name);
    await shell.press('return');
  };
  const asked = (): string | undefined => shell.hosts.dialogs.asked.get()[0]?.title;
  const reply = (value: string | null): Promise<void> =>
    shell.run(() => {
      const [dialog] = shell.hosts.dialogs.asked.get();
      if (dialog?.kind === 'pick' || dialog?.kind === 'prompt') dialog.answer(value);
    });
  await palette('New project');
  assert.equal(shell.hosts.navigation.places.get().top.viewId, 'projects.new');
  // No project in front: the task asks where, and may be left.
  await palette('New scheduled task');
  assert.equal(asked(), 'New scheduled task in');
  await reply(null);
  await palette('New scheduled task');
  await reply('');
  await reply('/work/loose');
  const outside = shell.hosts.navigation.places.get().top;
  assert.deepEqual([outside.viewId, outside.target.focusOn], ['schedules.edit', { cwd: '/work/loose' }]);
  await shell.run(() => shell.hosts.navigation.navigation.open('sessions.project', { projectId: 'notes' }));
  await palette('New track');
  // What to type, with an example, and the word of the act.
  assert.match(await shell.frame(), /Name, such as Build[\s\S]*enter creates/);
  await reply('API');
  assert.deepEqual(link.callsOf('create-track'), [['notes', { name: 'API' }]]);
  await palette('New scheduled task');
  const { viewId, target } = shell.hosts.navigation.places.get().top;
  assert.deepEqual([viewId, target.projectId], ['schedules.edit-project', 'notes']);
  await shell.destroy();
});

test('the form that resumes a session with options is named so, not "New session"', async () => {
  const shell = await open(engine());
  await shell.run(() => shell.hosts.navigation.navigation.open('sessions.new', { focusOn: { resume: 's1' } }));
  await shell.press('tab');
  assert.match(await shell.frame(), /^ Resume /m);
  assert.doesNotMatch(await shell.frame(), /^ New session /m);
  await shell.destroy();
});
