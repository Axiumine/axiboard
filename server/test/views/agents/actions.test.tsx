// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of an agent: written, ordered, deleted, run from its page or from the palette.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type ReactNode } from 'react';
import { runAction } from '../../../src/ui/agent-action';
import { useAgentCommands } from '../../../src/ui/agent-commands';
import { SHORTCUTS } from '../../../src/ui/commands';
import type { ViewTarget } from '../../../src/ui/contract';
import { runAfterPrefix } from '../../../src/ui/prefix';
import type { Command } from '../../../src/ui/palette-model';
import { fakeShell } from '../../support/shell-fake';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { action, agent, engine, open, project, row, type Computer } from './fixtures';

const two = [action(), action({ id: 'x2', name: 'Explain', opens: 'session', prompt: 'Explain\n\n{{selection}}', shortcut: 'CmdOrCtrl+E' })];

async function tab(actions = two, over: Computer = {}, profile = agent()) {
  const link = engine({ 'get-agent-profile': profile, 'get-agent-profiles': [row()], 'get-agent-actions': actions, 'get-agent-sessions': { rows: [], total: 0 }, 'save-agent-action': {}, 'remove-agent-action': {}, 'move-agent-action': {}, ...over });
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('5');
  return { link, screen };
}

test('an action moves only inside the list', async () => {
  const { screen, link } = await tab();
  assert.match(await screen.frame(), /ask · Check the work/);
  await screen.press('shift+up');
  await screen.press('down', 'shift+down');
  assert.equal(link.callsOf('move-agent-action').length, 0);
  await screen.press('shift+up', 'up', 'shift+down');
  assert.deepEqual(link.callsOf('move-agent-action'), [
    ['x2', 0],
    ['x1', 1],
  ]);
});

test('a new action is written step by step, and leaving at any step saves nothing', async () => {
  const { screen, link } = await tab([]);
  assert.match(await screen.frame(), /No actions\. n makes one\./);
  for (const script of [[null], [' '], ['Name', null], ['Name', ' '], ['Name', 'Prompt', null]]) {
    await screen.press('n');
    for (const step of script) await answer(screen, step);
  }
  assert.equal(link.callsOf('save-agent-action').length, 0);
  await screen.press('n');
  await answer(screen, ' Name ');
  await answer(screen, ' Prompt ');
  await answer(screen, 'session');
  assert.deepEqual(link.callsOf('save-agent-action'), [['a1', { name: 'Name', prompt: 'Prompt', opens: 'session' }]]);
});

test('editing keeps the id and the shortcut the desktop set; deleting asks first', async () => {
  const { screen, link } = await tab();
  await screen.press('down', 'e');
  await answer(screen, 'Explain it');
  await answer(screen, 'Why?');
  await answer(screen, 'ask');
  assert.deepEqual(link.callsOf('save-agent-action'), [['a1', { id: 'x2', shortcut: 'CmdOrCtrl+E', name: 'Explain it', prompt: 'Why?', opens: 'ask' }]]);
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete the action "Explain"?');
  await answer(screen, false);
  assert.equal(link.callsOf('remove-agent-action').length, 0);
  await screen.press('delete');
  await answer(screen, true);
  assert.equal(link.callsOf('remove-agent-action').length, 1);
});

test('enter runs the action in New session, asking what a terminal does not know', async () => {
  const { screen } = await tab();
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), 'The text it is about');
  await answer(screen, 'a(b)');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'a1', prompt: 'Explain\n\na(b)' } } });
});

test('an agent that cannot start a session runs no action, and says why', async () => {
  const { screen } = await tab(two, {}, agent({ approved: false }));
  await screen.press('return');
  assert.equal(screen.place().viewId, 'agents.page');
  assert.match(notice(screen) ?? '', /waits for your approval/);
});

const asked = { id: 'x1', profileId: 'a1', prompt: 'On {{branch}} of {{project}}: {{selection}}', opens: 'session' as const };

test('an action asks for the project, the text and the branch it names, and stops where the user leaves', async () => {
  const projects = [project(), project({ id: 'p9', name: 'Over', status: 'done' })];
  const run = async (replies: unknown[], prompt = asked.prompt) => {
    const shell = fakeShell({}, replies);
    await runAction({ dialogs: shell.dialogs, navigation: shell.navigation, projects }, { ...asked, prompt });
    return shell;
  };
  for (const replies of [[null], ['p1', null], ['p1', 'text', null]]) assert.equal((await run(replies)).opened.length, 0);
  const done = await run(['p1', 'text', 'main']);
  assert.deepEqual(
    done.asked.map((one) => one.title),
    ['In which project?', 'The text it is about', 'Which branch?'],
  );
  assert.deepEqual(
    done.asked[0]?.choices?.map((one) => one.id),
    ['p1'],
  );
  assert.deepEqual(done.opened[0], { viewId: 'sessions.new', target: { projectId: 'p1', focusOn: { agent: 'a1', prompt: 'On main of Fernwood Shop: text' } } });
  assert.deepEqual((await run([], 'Just go')).opened[0]?.target, { focusOn: { agent: 'a1', prompt: 'Just go' } });
});

/** The palette's commands of the agents, as the workspace reads them. */
async function commands(link: ReturnType<typeof createFakeLink>, here: ViewTarget = {}) {
  let found: readonly Command[] = [];
  function Probe(): ReactNode {
    found = useAgentCommands([project()], here);
    return null;
  }
  const hosts = createHosts(link, 'probe', {});
  const screen = await renderInShell(createElement(Probe), hosts);
  return { screen, get: () => found };
}

test('the palette goes to active agents, and starts and runs actions only of the approved ones', async () => {
  const agents = [row(), row({ id: 'a2', name: 'Waiting', approved: false }), row({ id: 'a3', name: 'Old', status: 'archived' })];
  const actions = [action(), action({ id: 'x2', profileId: 'a2' }), action({ id: 'x3', profileId: 'a3' })];
  const link = createFakeLink({}, { computer: { 'get-agent-profiles': agents, 'get-agent-actions': actions } });
  const { screen, get } = await commands(link);
  assert.deepEqual(
    get().map((one) => one.id),
    ['agent-ask', 'agent:a1', 'agent:a2', 'agent-new:a1', 'agent-action:x1'],
  );
  assert.equal(get().at(-1)?.group, 'Action · Reviewer');
  await screen.run(() => get().forEach((one) => one.run()));
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { focusOn: { agent: 'a1', action: 'x1' } } });
  await screen.run(() => get()[0]?.run());
  assert.equal(screen.place().viewId, 'agents.ask');
  await screen.run(() => get()[1]?.run());
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1' } } });
  await screen.destroy();
});

test('from the palette a session with an agent, and a question, are of the project the user is in', async () => {
  const link = createFakeLink({}, { computer: { 'get-agent-profiles': [row()], 'get-agent-actions': [] } });
  const { screen, get } = await commands(link, { projectId: 'p1', sessionId: 's1' });
  const run = (id: string) =>
    screen.run(() =>
      get()
        .find((one) => one.id === id)
        ?.run(),
    );
  await run('agent-new:a1');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { projectId: 'p1', focusOn: { agent: 'a1' } } });
  await run('agent-ask');
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { projectId: 'p1' } });
  await screen.destroy();
});

test('with no agent that may start, the palette offers no question', async () => {
  const link = createFakeLink({}, { computer: { 'get-agent-profiles': [row({ approved: false })], 'get-agent-actions': [] } });
  const { screen, get } = await commands(link);
  assert.deepEqual(
    get().map((one) => one.id),
    ['agent:a1'],
  );
  await screen.destroy();
  const none = createFakeLink({}, { missing: ['get-agents'] });
  const without = await commands(none);
  assert.deepEqual(without.get(), []);
  assert.equal(none.calls.length, 0);
  await without.screen.destroy();
});

test('an action that asks opens Ask with its prompt as the question, in the project it names', async () => {
  const shell = fakeShell({}, [null, 'p1']);
  const named = { id: 'x1', profileId: 'a1', prompt: 'Explain {{selection}} of {{project}} on {{branch}}', opens: 'ask' as const };
  const deps = { dialogs: shell.dialogs, navigation: shell.navigation, projects: [project()] };
  await runAction(deps, named);
  assert.equal(shell.opened.length, 0);
  await runAction(deps, named);
  assert.deepEqual(shell.opened, [{ viewId: 'agents.ask', target: { projectId: 'p1', focusOn: { agent: 'a1', action: 'x1' } } }]);
  const plain = await tab();
  await plain.screen.press('return');
  assert.deepEqual(plain.screen.place(), { viewId: 'agents.ask', target: { focusOn: { agent: 'a1', action: 'x1' } } });
});

test('b gives an action a key after the prefix, says what is taken, and lets go the keys of actions that are gone', async () => {
  const { screen } = await tab();
  const kept = () => screen.hosts.stores.preferences.get(SHORTCUTS);
  await screen.run(() => screen.hosts.stores.preferences.set(SHORTCUTS, { 'agent-action:gone': 'y', zoom: 'u' }));
  await screen.press('b');
  assert.equal(titleOfDialog(screen), 'Key of "Check it"');
  await answer(screen, null);
  assert.deepEqual(kept(), { zoom: 'u' });
  await screen.press('b');
  await answer(screen, 'k');
  assert.match(notice(screen) ?? '', /k is taken: Previous session/);
  await screen.press('b');
  await answer(screen, 'r');
  assert.equal(notice(screen), 'Check it: ctrl+] r');
  assert.match(await screen.frame(), /ask · ctrl\+\] r · Check the work/);
  await screen.press('down', 'b');
  await answer(screen, 'r');
  assert.match(notice(screen) ?? '', /r is taken: an action of an agent/);
});

test('a deleted action lets go of its key', async () => {
  const { screen } = await tab();
  await screen.run(() => screen.hosts.stores.preferences.set(SHORTCUTS, { 'agent-action:x1': 'y', 'agent-action:x2': 'r' }));
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(screen.hosts.stores.preferences.get(SHORTCUTS), { 'agent-action:x2': 'r' });
});

test('the key given to an action runs it after the prefix', () => {
  const ran: string[] = [];
  const commands = [{ id: 'agent-action:x1', label: 'Check it', group: 'Agent', run: () => ran.push('x1') }];
  runAfterPrefix('y', 'ctrl+]', { commands, shortcuts: { 'agent-action:x1': 'y' }, tabAt: () => undefined });
  assert.deepEqual(ran, ['x1']);
});

test('from a session in front, an action runs on its project and asks about the session', async () => {
  const actions = [action({ prompt: 'Explain {{project}}' }), action({ id: 'x2', opens: 'session', prompt: 'Go in {{project}}' })];
  const link = createFakeLink({}, { computer: { 'get-agent-profiles': [row()], 'get-agent-actions': actions } });
  const { screen, get } = await commands(link, { projectId: 'p1', sessionId: 's1' });
  await screen.run(() =>
    get()
      .find((one) => one.id === 'agent-action:x1')
      ?.run(),
  );
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { projectId: 'p1', focusOn: { agent: 'a1', action: 'x1', from: 's1' } } });
  await screen.run(() =>
    get()
      .find((one) => one.id === 'agent-action:x2')
      ?.run(),
  );
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { projectId: 'p1', focusOn: { agent: 'a1', prompt: 'Go in Fernwood Shop' } } });
  await screen.destroy();
});
