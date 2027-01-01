// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The palette's rows of the views, the desktop's names where they have one, and from a session's chat to its terminal
// and back.
import type { Project } from '@axiboard/shared/remote/dto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition, ViewProps } from '../../src/ui/contract';
import { choicesFor, commandsOf } from '../../src/ui/palette-model';
import { createDemoLink } from '../support/demo-data';
import { draw } from '../support/harness';

const Nothing = (): null => null;
const view = (id: string, title: string, scope: ViewDefinition['scope']): ViewDefinition => ({ id, title, scope, component: Nothing });

test('a view of the Git tab has the desktop’s name, and one an offered command goes to has no row of its own', () => {
  const views = [view('git.graph', 'History', 'project'), view('plan.plan', 'Plan', 'project'), view('usage.main', 'Stats', 'app')];
  const rows = (ids: string[]) =>
    commandsOf({ views, target: { projectId: 'p' }, data: { projects: [], folders: [] }, open: () => undefined, actions: ids.map((id) => ({ id, label: id, group: 'G', run: () => undefined })) })
      .filter((command) => command.id.startsWith('view:'))
      .map((command) => `${command.group}/${command.label}`);
  assert.deepEqual(rows([]), ['Git/Git: History', 'Project/Plan', 'Axiboard/Stats']);
  // "New agent" goes to a view and asks something of it: the view keeps its row.
  assert.deepEqual(rows(['project-plan', 'tab-stats']), ['Git/Git: History']);
});

test('a row of a project says which one', () => {
  const views = [view('git.graph', 'History', 'project'), view('factory.factory', 'Factory', 'project'), view('usage.main', 'Stats', 'app')];
  const project: Project = { id: 'p', name: 'gamma', root: '/work/gamma', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };
  const actions = [
    { id: 'new-track', label: 'New track…', group: 'Project', run: () => undefined },
    { id: 'zoom', label: 'Zoom', group: 'Shell', run: () => undefined },
  ];
  const named = (projects: readonly Project[]) =>
    commandsOf({ views, target: { projectId: 'p' }, data: { projects, folders: [] }, open: () => undefined, actions })
      .filter((command) => !command.id.startsWith('project:'))
      .map((command) => `${command.group}/${command.label}`);
  assert.deepEqual(named([project]), ['Git · gamma/Git: History', 'Project · gamma/Factory', 'Axiboard/Stats', 'Project · gamma/New track…', 'Shell/Zoom']);
  assert.deepEqual(named([]), ['Git/Git: History', 'Project/Factory', 'Axiboard/Stats', 'Project/New track…', 'Shell/Zoom']);
});

test('the command and its key switch a session between its chat and its terminal', async () => {
  const shown = (name: string) =>
    function Shown({ target }: ViewProps) {
      return <text>{`[${name}] ${target.sessionId ?? ''}`}</text>;
    };
  const views: ViewDefinition[] = [
    { id: 'terminal.live', title: 'Terminal', scope: 'session', component: shown('terminal') },
    { id: 'sessions.chat', title: 'Chat', scope: 'session', component: shown('chat') },
  ];
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.click('Add the tide table');
  await screen.press('ctrl+]', 'shift+h');
  assert.match(await screen.frame(), /\[chat] s1/);
  await screen.press('ctrl+]', 'shift+h');
  assert.match(await screen.frame(), /\[terminal] s1/);
  await screen.destroy();
});

test('a session is named with its agent, and no control character of a title is drawn', () => {
  const session = { sessionId: 's', name: 'Tide\u001b[31m table', agentName: 'Reviewer', projectPath: '/work/demo' };
  const data = { projects: [], folders: [{ folder: 'f', projectPath: '/work/demo', sessions: [session] }] };
  const commands = commandsOf({ views: [], target: {}, data, open: () => undefined, actions: [] });
  assert.deepEqual(
    choicesFor(commands, [], 'reviewer').map(({ title }) => title),
    ['Tide table · Reviewer'],
  );
});

test('a plain terminal has no chat to switch to', async () => {
  const link = createDemoLink();
  link.answer('get-projects', [{ folder: 'f', projectPath: '/work/demo', sessions: [{ sessionId: 's1', name: 'Shell', type: 'terminal', projectPath: '/work/demo' }] }]);
  const views = [view('terminal.live', 'Terminal', 'session')];
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={link} views={views} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.click('Shell');
  assert.equal(hosts.navigation.places.get().top.target.sessionId, 's1');
  assert.equal(
    hosts.commands.offered
      .get()
      .flat()
      .find(({ id }) => id === 'chat-terminal'),
    undefined,
  );
  await screen.destroy();
});
