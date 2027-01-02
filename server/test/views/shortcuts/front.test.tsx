// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's commands offered over every view: its pages, new sessions where the user is and the app's own, each on
// what is in front as it runs.
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../../src/ui/app';
import type { ViewDefinition, ViewTarget } from '../../../src/ui/contract';
import { VIEWS as SHORTCUTS } from '../../../src/views/shortcuts/index';
import { createDemoLink } from '../../support/demo-data';
import type { Answers, FakeLink, FakeLinkOptions } from '../../support/fake-link';
import { createFakeLink } from '../../support/fake-link';
import { draw } from '../../support/harness';

const Nothing = (): null => null;
const view = (id: string, title: string, scope: ViewDefinition['scope']): ViewDefinition => ({ id, title, scope, component: Nothing });

const VIEWS: readonly ViewDefinition[] = [
  ...SHORTCUTS,
  view('sessions.list', 'Sessions', 'app'),
  view('sessions.new', 'New session', 'app'),
  view('projects.new', 'New project', 'app'),
  view('sessions.squad', 'New squad', 'project'),
  view('schedules.edit-project', 'Schedule', 'project'),
  view('agents.list', 'Agents', 'app'),
  view('agents.ask', 'Ask an agent', 'app'),
  view('settings.settings', 'Settings', 'app'),
  view('overview.main', 'Overview', 'project'),
  view('plan.todos', 'Todos', 'project'),
  view('terminal.live', 'Terminal', 'session'),
  view('sessions.chat', 'Chat', 'session'),
];

const HARNESSES = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: true },
  { id: 'off', label: 'Off', enabled: false },
];
const project = (id: string, name: string, defaultCwd: string | null) => ({ id, name, root: `/work/${name}`, defaultCwd, status: 'active', folders: [], tracks: [], schedules: [], sessions: [] });
const TREE = { projects: [project('harbor', 'harbor-app', '/work/harbor-app/api'), project('notes', 'field-notes', null)] };

const METHODS: readonly RemoteMethod[] = ['get-harnesses', 'get-project-tree', 'get-projects', 'launch-session', 'get-effective-settings', 'get-codex-models', 'set-global-settings', 'compact-database', 'updater-check', 'create-track'];

/** `first` answers what only the computer has, before the interface is drawn. */
async function open(answers: Answers = {}, options: FakeLinkOptions = {}, first: (link: FakeLink) => void = () => {}) {
  const demo = createDemoLink();
  const link = options.missing ? createFakeLink({}, options) : demo;
  const given: Answers = { 'get-harnesses': HARNESSES, 'get-project-tree': TREE, 'launch-session': { sessionId: 'n1' }, ...answers };
  for (const method of METHODS.filter((one) => one in given)) link.answer(method, given[method]);
  first(link);
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 34 });
  const offered = () => hosts.commands.offered.get().flat();
  const commandOf = (id: string) => offered().find((one) => one.id === id);
  const run = async (id: string): Promise<void> => {
    const command = commandOf(id) ?? assert.fail(`not offered: ${id}`);
    await screen.run(command.run);
  };
  const go = (viewId: string, target: ViewTarget) => screen.run(() => hosts.navigation.navigation.open(viewId, target));
  const asked = () => hosts.dialogs.asked.get()[0];
  const reply = (value: string | null): Promise<void> =>
    screen.run(() => {
      const dialog = asked();
      if (dialog?.kind === 'pick' || dialog?.kind === 'prompt') dialog.answer(value);
    });
  const choices = () => {
    const dialog = asked();
    return dialog?.kind === 'pick' ? dialog.choices.map((choice) => choice.title) : [];
  };
  const place = () => hosts.navigation.places.get().top;
  const launched = () => link.callsOf('launch-session').map(([spec]) => spec);
  const projectsChanged = (): Promise<void> => screen.run(() => link.emit('projects-changed'));
  return { ...screen, link, hosts, commandOf, run, projectsChanged, go, asked, reply, choices, place, launched };
}

test('the pages of the desktop are commands, those of a project with one in front', async () => {
  const shell = await open();
  assert.equal(shell.commandOf('project-overview'), undefined);
  await shell.run('tab-sessions');
  assert.equal(shell.place().viewId, 'sessions.list');
  await shell.run('search');
  assert.deepEqual(shell.place().target.focusOn, { search: '1' });
  await shell.run('settings:features');
  assert.deepEqual([shell.place().viewId, shell.place().target.focusOn], ['settings.settings', { tab: 'features' }]);
  await shell.go('sessions.list', { projectId: 'notes' });
  assert.equal(shell.commandOf('project-overview')?.group, 'Project tabs · field-notes');
  await shell.run('project-overview');
  assert.deepEqual([shell.place().viewId, shell.place().target.projectId], ['overview.main', 'notes']);
  await shell.destroy();
});

test('a page the computer cannot show has no command', async () => {
  const shell = await open({}, { missing: ['get-project-tree', 'launch-session', 'get-usage', 'read-session-entries', 'get-agents', 'set-global-settings', 'compact-database', 'updater-check'] });
  for (const id of ['tab-projects', 'tab-stats', 'new', 'messages', 'ask-agent', 'theme', 'compact', 'check-updates']) assert.equal(shell.commandOf(id), undefined, id);
  await shell.destroy();
});

test('a new session starts in the folder of the project in front, or of the session in front', async () => {
  const shell = await open();
  await shell.go('overview.main', { projectId: 'harbor' });
  assert.equal(shell.commandOf('new-claude-session')?.group, 'New · harbor-app');
  await shell.run('new-claude-session');
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('new-terminal');
  // What was started is in front by now: back to the project.
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('new');
  assert.deepEqual(shell.launched(), [
    { mode: 'new', projectPath: '/work/harbor-app/api', projectId: 'harbor', runtime: 'claude' },
    { mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'terminal' },
    { mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'claude' },
  ]);
  // In a session, "New" is the session's own, and a session of no project starts in its folder.
  await shell.go('terminal.live', { sessionId: 'free' });
  shell.link.answer('get-projects', [{ folder: 'f', projectPath: '/work/loose', sessions: [{ sessionId: 'free', name: 'Loose', projectPath: '/work/loose' }] }]);
  await shell.projectsChanged();
  await shell.run('new-codex-session');
  assert.deepEqual(shell.launched().at(-1), { mode: 'new', projectPath: '/work/loose', runtime: 'codex' });
  await shell.destroy();
});

test('on a tab where the desktop’s "New" makes no session, none is offered here', async () => {
  const shell = await open();
  await shell.go('plan.todos', { projectId: 'notes' });
  assert.equal(shell.commandOf('new'), undefined);
  assert.equal(shell.commandOf('new-claude-session')?.group, 'New · field-notes');
  await shell.destroy();
});

test('"New" with no project in front makes a project', async () => {
  const shell = await open();
  assert.equal(shell.commandOf('new')?.group, 'New');
  assert.equal(shell.commandOf('new-claude-session'), undefined);
  await shell.run('new');
  assert.equal(shell.place().viewId, 'projects.new');
  await shell.destroy();
});

test('the new menu has a session of each CLI that is on, a terminal, the form and the project’s own', async () => {
  const shell = await open({ 'create-track': null });
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('new-menu');
  assert.deepEqual(shell.choices(), ['New Claude Code session', 'New Codex session', 'New OpenCode session', 'New terminal', 'New session…', 'New track…', 'New squad', 'New scheduled task…']);
  const pickOf = async (id: string): Promise<void> => {
    await shell.go('overview.main', { projectId: 'notes' });
    if (!shell.asked()) await shell.run('new-menu');
    await shell.reply(id);
  };
  await pickOf('cli:codex');
  await pickOf('terminal');
  assert.equal(shell.launched().length, 2);
  await pickOf('form');
  assert.deepEqual([shell.place().viewId, shell.place().target.projectId], ['sessions.new', 'notes']);
  await pickOf('squad');
  assert.equal(shell.place().viewId, 'sessions.squad');
  await pickOf('schedule');
  assert.equal(shell.place().viewId, 'schedules.edit-project');
  await pickOf('track');
  assert.equal(shell.asked()?.kind, 'prompt');
  await shell.reply(null);
  await pickOf('nothing');
  // A session of no project has no project's own.
  shell.link.answer('get-projects', [{ folder: 'f', projectPath: '/work/loose', sessions: [{ sessionId: 'free', name: 'Loose', projectPath: '/work/loose' }] }]);
  await shell.projectsChanged();
  await shell.go('terminal.live', { sessionId: 'free' });
  await shell.run('new-menu');
  assert.equal(shell.choices().at(-1), 'New session…');
  await shell.reply('form');
  assert.deepEqual([shell.place().viewId, shell.place().target.folder], ['sessions.new', '/work/loose']);
  await shell.destroy();
});

test('with no project in front the new menu asks for one first, or opens a form that asks', async () => {
  const done = { ...project('old', 'done-work', null), status: 'done' };
  const shell = await open({ 'get-project-tree': { projects: [...TREE.projects, done] } });
  await shell.go('settings.settings', {});
  assert.equal(shell.commandOf('new-menu')?.group, 'New');
  await shell.run('new-menu');
  // A finished project starts nothing.
  assert.deepEqual(shell.choices(), ['In field-notes…', 'In harbor-app…', 'New session…', 'New project']);
  await shell.reply('project:notes');
  assert.deepEqual(shell.choices().slice(0, 2), ['New Claude Code session', 'New Codex session']);
  await shell.reply('cli:codex');
  assert.deepEqual(shell.launched(), [{ mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'codex' }]);
  await shell.go('agents.list', {});
  await shell.run('new-menu');
  await shell.reply('form');
  assert.deepEqual([shell.place().viewId, shell.place().target], ['sessions.new', {}]);
  await shell.go('sessions.list', {});
  await shell.run('new-menu');
  await shell.reply('new-project');
  assert.equal(shell.place().viewId, 'projects.new');
  await shell.go('sessions.list', {});
  await shell.run('new-menu');
  await shell.reply(null);
  assert.equal(shell.place().viewId, 'sessions.list');
  await shell.destroy();
});

test('a computer that makes no project offers none in the new menu', async () => {
  const shell = await open({}, { missing: ['create-project'] });
  await shell.run('new-menu');
  assert.equal(shell.choices().at(-1), 'New session…');
  await shell.reply(null);
  await shell.destroy();
});

test('a CLI the user added is in the new menu and in the palette, and is only started', async () => {
  const shell = await open({}, {}, (link) => {
    link.answer('get-other-clis', [{ id: 'mine', name: 'Mine', command: 'mine' }]);
    link.answer('start-other-cli', { sessionId: 'n2' });
  });
  await shell.go('overview.main', { projectId: 'notes' });
  assert.equal(shell.commandOf('other-cli:mine')?.label, 'New Mine session (Start only)');
  await shell.run('new-menu');
  assert.deepEqual(shell.choices().slice(3, 5), ['New Mine session (Start only)', 'New terminal']);
  // The row says what Start only means.
  const menu = shell.asked();
  assert.match((menu?.kind === 'pick' && menu.choices[3]?.detail) || '', /^Start only\. Axiboard opens it in a terminal/);
  await shell.reply('other:mine');
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('other-cli:mine');
  const place = { projectPath: '/work/field-notes', projectId: 'notes' };
  assert.deepEqual(shell.link.callsOf('start-other-cli'), [
    ['mine', place],
    ['mine', place],
  ]);
  await shell.destroy();
});

test('"Start a session…" asks the CLI, then the model, with the folder’s defaults', async () => {
  const catalog = [{ slug: 'gpt-x', label: 'GPT X' }, { slug: 'plain' }, { slug: 'hidden', visible: false }, { label: 'no slug' }];
  const shell = await open({ 'get-effective-settings': { permissionMode: 'plan', unknown: 1 }, 'get-codex-models': catalog });
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('session:start');
  assert.deepEqual(shell.choices(), ['Claude Code', 'Codex', 'OpenCode']);
  await shell.reply('claude');
  assert.deepEqual(shell.choices(), ['fable', 'opus', 'sonnet']);
  await shell.reply('opus');
  assert.deepEqual(shell.launched().at(-1), { mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'claude', options: { permissionMode: 'plan', runtime: 'claude', model: 'opus' } });
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('session:start');
  await shell.reply('codex');
  assert.deepEqual(shell.choices(), ['GPT X', 'plain']);
  await shell.reply('gpt-x');
  assert.deepEqual(shell.launched().at(-1), { mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'codex', options: { permissionMode: 'plan', runtime: 'codex', codexModel: 'gpt-x' } });
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('session:start');
  await shell.reply('opencode');
  assert.deepEqual(shell.launched().at(-1), { mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'opencode' });
  const started = shell.launched().length;
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('session:start');
  await shell.reply(null);
  await shell.run('session:start');
  await shell.reply('claude');
  await shell.reply(null);
  shell.link.answer('get-codex-models', null);
  await shell.run('session:start');
  await shell.reply('codex');
  assert.equal(shell.launched().length, started + 1);
  await shell.destroy();
});

test('the theme is picked from the list and saved on the computer', async () => {
  const shell = await open({ 'set-global-settings': { ok: true } });
  await shell.run('theme');
  assert.equal(shell.choices()[0], 'Axiboard (default)');
  await shell.reply(null);
  await shell.run('theme');
  await shell.reply('light-modern');
  assert.deepEqual(shell.link.callsOf('set-global-settings'), [[{ appTheme: 'light-modern' }]]);
  await shell.destroy();
});

test('the database is compacted and an update looked for from anywhere', async () => {
  const shell = await open({ 'compact-database': { before: 2048, after: 1024 }, 'updater-check': {} });
  await shell.run('compact');
  assert.match(await shell.frame(), /It took/);
  shell.link.answer('compact-database', { error: 'busy' });
  await shell.run('compact');
  assert.match(await shell.frame(), /busy/);
  await shell.run('check-updates');
  assert.deepEqual([shell.place().viewId, shell.place().target.focusOn], ['settings.settings', { tab: 'application', row: 'update-version' }]);
  await shell.run('tab-sessions');
  shell.link.answer('updater-check', () => {
    throw new Error('offline');
  });
  await shell.run('check-updates');
  assert.equal(shell.place().viewId, 'sessions.list');
  await shell.destroy();
});

test('a session in front offers its messages; with none an agent is asked from where the user is', async () => {
  const shell = await open();
  await shell.run('ask-agent');
  assert.deepEqual([shell.place().viewId, shell.place().target.projectId], ['agents.ask', undefined]);
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('ask-agent');
  assert.equal(shell.place().target.projectId, 'notes');
  await shell.run('new-agent');
  assert.deepEqual([shell.place().viewId, shell.place().target.focusOn], ['agents.list', { new: '1' }]);
  await shell.go('terminal.live', { sessionId: 's1' });
  assert.equal(shell.commandOf('messages')?.group, 'Session · Add the tide table');
  await shell.run('messages');
  assert.equal(shell.place().viewId, 'sessions.chat');
  await shell.destroy();
});

test('with no catalog of Codex models, a Codex session starts on its own default', async () => {
  const shell = await open({}, { missing: ['get-codex-models'] });
  shell.link.answer('get-projects', []);
  await shell.projectsChanged();
  await shell.go('overview.main', { projectId: 'notes' });
  await shell.run('session:start');
  await shell.reply('codex');
  assert.deepEqual(shell.launched(), [{ mode: 'new', projectPath: '/work/field-notes', projectId: 'notes', runtime: 'codex' }]);
  await shell.destroy();
});
