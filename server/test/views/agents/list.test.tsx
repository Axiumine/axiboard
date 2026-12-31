// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of agents: what it shows, what each key asks of the computer, and how a refusal is said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentDetail, agentRow, cliName, mayStartSessions, plural, runsWith } from '../../../src/views/agents/model';
import type { Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { shifted } from '../support/pick';
import { engine, figures, open, project, row, store, type Computer } from './fixtures';

const AGENTS = [row(), row({ id: 'a2', name: 'Night triage', cli: 'codex', role: '' }), row({ id: 'a3', name: 'Old one', status: 'archived' })];

async function list(computer: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine({ 'get-agent-profiles': AGENTS, ...computer }, answers);
  const screen = await open('agents.list', {}, link);
  return { link, screen };
}

const dialogChoices = (screen: Rendered): string[] => {
  const [asked] = screen.hosts.dialogs.asked.get();
  return asked?.kind === 'pick' ? asked.choices.map((one) => one.title) : [];
};

test('an agent reads with what waits for the user before what it is', () => {
  assert.equal(plural(1, 'agent'), '1 agent');
  assert.equal(runsWith({ cli: 'claude', model: 'opus', effort: 'high' }), 'Claude Code · opus · high');
  assert.equal(runsWith({ cli: 'codex', model: '', effort: '' }), 'Codex · default model');
  assert.equal(cliName('a CLI of tomorrow'), 'a CLI of tomorrow');
  const busy = row({ approved: false, scheduled: true, status: 'archived', figures: figures({ proposals: 2, running: 1 }) });
  assert.equal(agentDetail(busy), 'to approve · 2 proposals · 1 running · scheduled · archived · Claude Code · Reads the changes');
  assert.equal(agentRow(row({ figures: figures({ attention: 1 }), approved: false })).mark, '!');
  assert.equal(agentRow(row({ approved: false, figures: figures({ running: 1 }) })).mark, '?');
  assert.equal(agentRow(row({ figures: figures({ running: 1 }) })).mark, '●');
  assert.equal(agentRow(row({ status: 'archived' })).tone, 'muted');
  assert.equal(agentRow(row()).tone, 'accent');
  assert.ok(mayStartSessions(row()));
  assert.ok(!mayStartSessions(row({ approved: false })));
  assert.ok(!mayStartSessions(row({ status: 'archived' })));
});

test('archived agents are counted and show on request; only an agent that may start offers a new session', async () => {
  const { screen } = await list();
  let frame = await screen.frame();
  assert.match(frame, /2 agents · 1 archived/);
  assert.ok(!frame.includes('Old one'));
  await screen.press('v');
  frame = await screen.frame();
  assert.match(frame, /3 agents/);
  assert.match(frame, /Old one/);
  assert.ok(screen.hints().some((hint) => hint.label === 'new session'));
  await screen.press('down', 'down');
  assert.ok(!screen.hints().some((hint) => hint.label === 'new session'));
  assert.ok(screen.hints().some((hint) => hint.label === 'restore'));
  await screen.press('up', 'up', 's');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'a1' } } });
});

test('enter opens the page, d opens the copy, a archives and restores', async () => {
  const { screen, link } = await list({ 'duplicate-agent-profile': { id: 'copy' }, 'set-agent-profile-status': {} });
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1' } } });
  await screen.press('d');
  assert.deepEqual(screen.place().target, { focusOn: { id: 'copy' } });
  await screen.press('a', 'v', 'down', 'down', 'a');
  assert.deepEqual(link.callsOf('set-agent-profile-status'), [
    ['a1', 'archived'],
    ['a3', 'active'],
  ]);
});

test('deleting asks first, says what goes with it and how many tasks were paused', async () => {
  const { screen, link } = await list({ 'delete-agent-profile': { pausedSchedules: 2 } });
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete this agent?');
  await answer(screen, false);
  assert.equal(link.callsOf('delete-agent-profile').length, 0);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('delete-agent-profile'), [['a1']]);
  assert.equal(notice(screen), 'Deleted. Scheduled tasks paused: 2');
  link.answer('delete-agent-profile', { pausedSchedules: 0 });
  await screen.run(() => screen.hosts.dialogs.notice.set(() => null));
  await screen.press('delete');
  await answer(screen, true);
  assert.equal(notice(screen), undefined);
});

test('an agent moves only among those of its status', async () => {
  const { screen, link } = await list({ 'move-agent-profile': {} });
  await screen.press('shift+up');
  assert.equal(link.callsOf('move-agent-profile').length, 0);
  await screen.press('shift+down');
  assert.deepEqual(link.callsOf('move-agent-profile'), [['a1', 1]]);
  await screen.press('down', 'shift+down');
  assert.equal(link.callsOf('move-agent-profile').length, 1);
  await screen.press('shift+up');
  assert.deepEqual(link.callsOf('move-agent-profile').at(-1), ['a2', 0]);
});

test('what the computer refuses is said in its words, and the list stays', async () => {
  const { screen } = await list({ 'set-agent-profile-status': { error: 'It is running' } });
  await screen.press('a');
  assert.equal(notice(screen), 'It is running');
  assert.match(await screen.frame(), /Reviewer/);
});

test('a new agent is empty or from a template, and opens once made', async () => {
  const templates = [{ id: 'tpl', name: 'Test writer', text: 'Writes tests' }];
  const { screen, link } = await list({ 'get-agent-templates': templates, 'create-agent-profile': { id: 'new' } });
  await screen.press('n');
  assert.deepEqual(dialogChoices(screen), ['Empty agent', 'Test writer']);
  await answer(screen, null);
  await screen.press('n');
  await answer(screen, 'blank');
  await answer(screen, '   ');
  await screen.press('n');
  await answer(screen, 'blank');
  await answer(screen, null);
  assert.equal(link.callsOf('create-agent-profile').length, 0);
  await screen.press('n');
  await answer(screen, 'tpl');
  await answer(screen, ' Mine ');
  assert.deepEqual(link.callsOf('create-agent-profile'), [[{ name: 'Mine', templateId: 'tpl' }]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'new' } } });
  await screen.press('n');
  await answer(screen, 'blank');
  await answer(screen, 'Plain');
  assert.deepEqual(link.callsOf('create-agent-profile').at(-1), [{ name: 'Plain' }]);
});

const tracked = project({
  tracks: [
    { id: 't1', name: 'API', status: 'active', cwd: null, cli: null, sessions: [] },
    { id: 't2', name: 'Gone', status: 'done', cwd: null, cli: null, sessions: [] },
  ],
});

test('p sets the default of a project or of a track that is open, and takes it off when picked again', async () => {
  const defaults = { project: 'a1', tracks: {} };
  const { screen, link } = await list({ 'get-agent-defaults': defaults, 'set-agent-default': {} }, store([tracked, project({ id: 'p9', name: 'Done', status: 'done' })]));
  await screen.press('p');
  assert.deepEqual(dialogChoices(screen), ['Fernwood Shop']);
  await answer(screen, null);
  await screen.press('p');
  await answer(screen, 'p1');
  assert.deepEqual(dialogChoices(screen), ['The project', 'API']);
  await answer(screen, null);
  assert.equal(link.callsOf('set-agent-default').length, 0);
  await screen.press('p');
  await answer(screen, 'p1');
  await answer(screen, 't1');
  assert.equal(notice(screen), 'Reviewer is now the default');
  await screen.press('p');
  await answer(screen, 'p1');
  await answer(screen, 'p1');
  assert.equal(notice(screen), 'No default agent there now');
  assert.deepEqual(link.callsOf('set-agent-default'), [
    ['track', 't1', 'a1'],
    ['project', 'p1', null],
  ]);
});

test('a project with no track is set at once, and with no project that is said', async () => {
  const { screen, link } = await list({ 'set-agent-default': {} });
  await screen.press('p');
  await answer(screen, 'p1');
  assert.deepEqual(link.callsOf('set-agent-default'), [['project', 'p1', 'a1']]);
  const bare = await list({}, store([]));
  await bare.screen.press('p');
  assert.equal(notice(bare.screen), 'No projects on this computer yet');
});

test('with no agent there is nothing to act on, and n still makes one', async () => {
  const { screen } = await list({ 'get-agent-profiles': [] });
  assert.match(await screen.frame(), /No agents yet\. n makes one\./);
  assert.deepEqual(
    screen.hints().filter((hint) => ['duplicate', 'delete'].includes(hint.label)),
    [],
  );
  await shifted(screen, 'n');
});

test('on an engine without agents the list is empty and nothing is asked of it', async () => {
  const link = engine({}, {}, { missing: ['get-agents'] });
  const screen = await open('agents.list', {}, link);
  assert.match(await screen.frame(), /No agents yet/);
  assert.equal(link.callsOf('get-agent-profiles').length, 0);
});

test('a list that cannot be read says why', async () => {
  const link = engine({ 'get-agent-profiles': { error: 'The database is busy' } });
  const screen = await open('agents.list', {}, link);
  assert.match(await screen.frame(), /The database is busy/);
});

test('an answer that is nothing at all is not taken for one', async () => {
  const link = engine({ 'get-agent-profiles': AGENTS, 'duplicate-agent-profile': () => Promise.reject(new Error('gone')) });
  const screen = await open('agents.list', {}, link);
  await screen.press('d');
  assert.equal(notice(screen), 'gone');
});

test('/ searches by name, role and CLI', async () => {
  const { screen } = await list();
  await screen.press('/');
  await screen.type('codex');
  const frame = await screen.frame();
  assert.match(frame, /Night triage/);
  assert.ok(!frame.includes('Reviewer'));
});
