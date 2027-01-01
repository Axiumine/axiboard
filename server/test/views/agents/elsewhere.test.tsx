// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where agents show in the other views: the rows of the sessions, "Filter & view", the chat and the plan.
import { sessionTitle, type Session } from '@axiboard/shared/session-rows';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectPlan } from '@axiboard/shared/remote/dto';
import { defaults } from '@axiboard/shared/session-view-model';
import { AGENT_COMPUTER } from '../../../src/link/agent-methods';
import { sidebarRows } from '../../../src/ui/sidebar-model';
import type { LiveSessions } from '../../../src/ui/live-sessions';
import { VIEWS as PLAN } from '../../../src/views/plan/index';
import { VIEWS as SESSIONS } from '../../../src/views/sessions/index';
import { agentChoices, settingsOf } from '../../../src/views/sessions/view-choices';
import { createFakeLink } from '../../support/fake-link';
import { answer, notice, titleOfDialog } from '../screen';
import { at, shifted, viewIn, wait } from '../support/pick';
import { renderView } from '../support/screens';
import { fakeDeps } from '../support/fakes';
import { menuOf } from '../../../src/views/sessions/session-menu';
import { row, store } from './fixtures';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const run: Session = { sessionId: 's1', projectPath: '/w', name: 'Chatty', runtime: 'claude', agentId: 'a1', agentName: 'Reviewer' };

test('a session of an agent says whose it is in the side bar', () => {
  const data: LiveSessions = { projects: [], folders: [{ folder: 'f', projectPath: '/w', sessions: [run] }], live: { s1: { busy: false, attention: false, exited: false, starting: false } }, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined };
  const found = sidebarRows(data).find((one) => one.title === sessionTitle(run));
  assert.equal(found?.detail, '◇ Reviewer');
});

test('the list of sessions can be filtered by agent, and the filter can be taken off when its sessions are gone', () => {
  const sessions = [run, { agentId: 'a2' }, { agentId: 'a0', agentName: 'Coder' }, {}];
  const agents = agentChoices(sessions);
  assert.deepEqual(agents, [
    { id: 'a2', title: 'Agent' },
    { id: 'a0', title: 'Coder' },
    { id: 'a1', title: 'Reviewer' },
  ]);
  const view = defaults();
  assert.ok(!settingsOf(view, false).some((setting) => setting.title === 'Agent'));
  const setting = settingsOf(view, false, agents).find((one) => one.title === 'Agent');
  assert.equal(setting?.now, '');
  const filtered = setting.set(view, 'a1');
  assert.equal(filtered.filters.agent, 'a1');
  // Its sessions were deleted: no session names an agent any more.
  const off = settingsOf(filtered, false, []).find((one) => one.title === 'Agent');
  assert.equal(off?.now, 'a1');
  assert.ok(!('agent' in off.set(filtered, '').filters));
});

test('“Filter & view” of the sessions offers the agents that ran one, and the rows are marked', async () => {
  const link = createFakeLink(store([], [{ folder: 'f', projectPath: '/w', sessions: [run, { sessionId: 's2', projectPath: '/w', name: 'Plain' }] }]), { missing: ['search-sessions', 'get-session-previews', 'get-sessions-later', 'get-session-pull-requests', 'list-pending-diffs', 'get-changed-sessions'] });
  const screen = await renderView(viewIn(SESSIONS, 'sessions.list'), {}, link, { width: 140, height: 40 });
  assert.match(await screen.frame(), /◇ Reviewer/);
  await screen.press('v');
  assert.equal(titleOfDialog(screen), 'Filter & view');
  await answer(screen, 'Agent');
  await answer(screen, 'a1');
  await answer(screen, 'done');
  const frame = await screen.frame();
  assert.match(frame, /Chatty/);
  assert.ok(!frame.includes('Plain'));
});

const chat = (missing: readonly 'get-agents'[] = []) =>
  createFakeLink(
    {
      ...store([], [{ folder: 'f', projectPath: '/p', sessions: [{ sessionId: 's1', projectPath: '/p', name: 'Chatty' }] }]),
      'read-session-tail': {
        entries: [
          { type: 'user', uuid: 'u1', message: { role: 'user', content: 'First line\nsecond' } },
          { type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'text', text: 'An answer' }] } },
        ],
        cursor: 2,
      },
    },
    { missing },
  );

test('a in the chat asks an agent about a message picked, or about a text written there', async () => {
  const screen = await renderView(viewIn(SESSIONS, 'sessions.chat'), { sessionId: 's1' }, chat(), { width: 100, height: 40 });
  await screen.press('a');
  const [asked] = screen.hosts.dialogs.asked.get();
  const choices = asked?.kind === 'pick' ? asked.choices : [];
  assert.match(at(choices, 1).title, /An answer/);
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('a');
  await answer(screen, at(choices, 1).id);
  assert.equal(screen.place().viewId, 'agents.ask');
  assert.match(screen.place().target.focusOn?.['text'] ?? '', /An answer/);
  assert.equal(screen.place().target.focusOn?.['from'], 's1');
  await screen.press('a');
  await answer(screen, '');
  assert.equal(screen.place().target.focusOn?.['text'], '');
});

test('the chat of an engine without agents has no such key', async () => {
  const screen = await renderView(viewIn(SESSIONS, 'sessions.chat'), { sessionId: 's1' }, chat(['get-agents']), { width: 100, height: 40 });
  assert.ok(!screen.hints().some((hint) => hint.label === 'ask an agent'));
});

const plan: ProjectPlan = {
  plan: { phases: [{ id: 'p1', title: 'Set up', line: 1, headingDone: null, ticked: 0, done: false, items: [] }], done: 0, total: 1, next: null },
  todos: [{ id: 't1', line: 1, text: 'Write the docs', done: false }],
  planPath: 'plan.md',
  trackerPath: 'plan-tracker.md',
  todosPath: 'todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
};

async function todos(agents: unknown, missing: readonly 'get-agents'[] = []) {
  const link = createFakeLink({ 'get-project-plan': plan }, { missing, computer: { 'get-agent-profiles': agents } });
  const screen = await renderView(viewIn(PLAN, 'plan.todos'), { projectId: 'w' }, link, { width: 100, height: 30 });
  await screen.run(() => wait(10));
  return { screen, link };
}

test('shift+s starts a line with an agent picked among those that may start', async () => {
  const { screen } = await todos([row(), row({ id: 'a2', name: 'Waiting', approved: false }), row({ id: 'a3', name: 'Bare', role: '' })]);
  await shifted(screen, 's');
  assert.equal(titleOfDialog(screen), 'Start “Write the docs” with');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => [one.title, one.detail]), [
    ['Reviewer', 'Reads the changes'],
    ['Bare', undefined],
  ]);
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'plan.todos');
  await shifted(screen, 's');
  await answer(screen, 'a1');
  assert.equal(screen.place().viewId, 'sessions.new');
  assert.equal(screen.place().target.focusOn?.['agent'], 'a1');
  assert.equal(screen.place().target.focusOn?.['planFile'], 'todos');
});

test('shift+s with no agent that may start says where to make one, and a failure is said', async () => {
  const { screen } = await todos([row({ approved: false })]);
  await shifted(screen, 's');
  assert.equal(notice(screen), 'No agent can start a session yet: make one in Agents.');
  const failed = await todos({ error: 'No database' });
  await shifted(failed.screen, 's');
  assert.equal(notice(failed.screen), 'No database');
});

test('an engine without agents offers no "start with"', async () => {
  const { screen } = await todos([], ['get-agents']);
  assert.ok(!screen.hints().some((hint) => hint.label === 'start with'));
});

test('every channel of the agents that the terminal calls has a handler in the engine', () => {
  const main = join(import.meta.dirname, '..', '..', '..', '..', 'src', 'main');
  const source = readdirSync(main, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => readFileSync(join(main, file), 'utf8'))
    .join('\n');
  assert.deepEqual(
    Object.keys(AGENT_COMPUTER).filter((channel) => !source.includes(`'${channel}'`)),
    [],
  );
});

test('the menu of a session offers no question to an engine without agents', () => {
  const ids = (missing: readonly 'get-agents'[]) => menuOf(fakeDeps({}, [], { missing }), run, { running: false, unread: false, projects: [], later: undefined, pulls: [], changed: false }).map((item) => item.id);
  assert.ok(ids([]).includes('ask-agent'));
  assert.ok(!ids(['get-agents']).includes('ask-agent'));
});
