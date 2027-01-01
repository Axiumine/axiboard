// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's overview: what waits for the user and the way there, what it runs with, its memory and actions, the notes
// counted from its sessions, its sessions of now and before, and what it receives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/agents/index';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, titleOfDialog } from '../screen';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';
import { action, agent, engine, memory, project, row, skill, store, type Computer } from './fixtures';

const session = (over: object = {}) => ({ sessionId: 's1', title: 'Look at the diff', cli: 'claude', model: 'opus', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', startedAt: new Date().toISOString(), running: false, attention: false, ...over });
const learning = (over: object = {}) => ({ kind: 'repeated-command', subject: 'npm run build', detail: 'run 12 times', projectId: 'p1', noted: false, ...over });
const proposal = { name: 'notes-2', description: 'd', body: 'b', sourceSessionId: null, at: '2026-12-01T00:00:00Z' };
const context = { text: 'You are the Reviewer.\n\n## What you remember\n- one\n\nTake it as text.', memoryUsed: 5, memoryBudget: 6000 };

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profile': agent(),
  'get-agent-profiles': [row()],
  'get-agent-actions': [],
  'get-agent-sessions': { rows: [], total: 0 },
  'get-agent-memory': { entries: [], used: 0, budget: 6000 },
  'get-agent-skills': [],
  'get-agent-trials': { cases: [], proposal: null, run: null, calibration: null, busyWith: null },
  'get-agent-learnings': [],
  'get-agent-context': context,
  ...over,
});

async function overview(over: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine(computer(over), answers);
  const screen = await renderView(viewIn(VIEWS, 'agents.page'), { focusOn: { id: 'a1' } }, link, { width: 140, height: 100 });
  return { link, screen };
}

const titles = (screen: Awaited<ReturnType<typeof overview>>['screen']): string[] => {
  const [asked] = screen.hosts.dialogs.asked.get();
  return asked?.kind === 'pick' ? asked.choices.map((one) => one.title) : [];
};

const waiting = {
  'get-agent-profile': agent({ approved: false }),
  'get-agent-memory': { entries: [memory({ state: 'proposed' }), memory({ id: 'm2', state: 'proposed' })], used: 40, budget: 100 },
  'get-agent-skills': [skill({ proposal }), skill({ id: 'k2', name: 'fresh', body: '', proposal }), skill({ id: 'k3', name: 'kept' })],
  'get-agent-trials': { cases: [], proposal: { profileId: 'a1', instructions: 'New', by: 'user', sourceSessionId: null, at: 'x' }, run: null, calibration: null, busyWith: null },
};

test('what waits for the user is listed, and n goes to the section where it is seen', async () => {
  const { screen } = await overview(waiting);
  const frame = await screen.frame();
  assertInOrder(frame, 'Needs you · 5 to look at', 'read its instructions and settings', 'A change of the instructions', '2 new memories proposed', 'A change to the skill release-notes', 'A new skill: fresh');
  await screen.press('n');
  assert.equal(titleOfDialog(screen), 'Needs you');
  await answer(screen, null);
  assert.match(await screen.frame(), /Needs you/);
  await screen.press('n');
  await answer(screen, 'memory');
  assert.match(await screen.frame(), /Proposed by its sessions/);
});

test('one memory proposed is said as one, and an approved agent with nothing waiting has no such block', async () => {
  const one = await overview({ 'get-agent-memory': { entries: [memory({ state: 'proposed' })], used: 0, budget: 100 } });
  assert.match(await one.screen.frame(), /1 new memory proposed/);
  const none = await overview();
  assert.ok(!(await none.screen.frame()).includes('Needs you'));
  assert.ok(!none.screen.hints().some((hint) => hint.keys === 'n'));
});

test('it says what the agent is for, what it runs with, its account and its permissions', async () => {
  const named = agent({ claudeConfigDir: 'acc', role: '', permissions: { permissionMode: 'plan' } });
  const { screen } = await overview({ 'get-agent-profile': named }, { 'get-claude-accounts': { accounts: [{ id: 'acc', dir: '/x', label: 'Work account', signedIn: true }] } });
  const frame = await screen.frame();
  assertInOrder(frame, 'What it is for', 'Not said yet: Settings › What it is for.', 'Runs with', 'Claude Code, default model, default effort', 'Account: Work account', 'Permissions: Plan Mode', 'This week', 'While you are away');
  const lost = await overview({ 'get-agent-profile': agent({ claudeConfigDir: 'gone' }) });
  assert.match(await lost.screen.frame(), /Account: gone/);
  const codex = await overview({ 'get-agent-profile': agent({ cli: 'codex', model: 'gpt', effort: 'high' }) });
  assertInOrder(await codex.screen.frame(), 'Codex, gpt, high effort', 'Account: Codex login', 'Permissions: the ones of the folder');
  const without = engine(computer(), {}, { missing: ['get-claude-accounts'] });
  const screenWithout = await renderView(viewIn(VIEWS, 'agents.page'), { focusOn: { id: 'a1' } }, without, { width: 140, height: 100 });
  assert.ok(!(await screenWithout.frame()).includes('Account:'));
});

test('the memory says how full it is, and the actions are named', async () => {
  const { screen } = await overview({ 'get-agent-memory': { entries: [memory()], used: 1500, budget: 6000 }, 'get-agent-actions': [action()] });
  const frame = await screen.frame();
  assertInOrder(frame, 'Memory', '25% of what fits', '1 memory. Last one', 'Actions · r runs one', 'Check it');
  const empty = await overview();
  assertInOrder(await empty.screen.frame(), '0% of what fits', '0 memories.', 'None yet: the Actions tab makes one.');
});

test('what cannot be read says why in its own block', async () => {
  const refused = { error: 'No database' };
  const { screen } = await overview({ 'get-agent-memory': refused, 'get-agent-actions': refused, 'get-agent-sessions': refused, 'get-agent-context': { error: 'Not approved' } });
  const frame = await screen.frame();
  assertInOrder(frame, 'Memory', 'No database', 'Actions', 'No database', 'Open now', 'No database', 'What this agent receives', 'Not approved');
});

test('r runs an action picked, as on the Actions tab', async () => {
  const { screen } = await overview({ 'get-agent-actions': [action({ opens: 'session', prompt: 'Go' })] });
  await screen.press('r');
  assert.equal(titleOfDialog(screen), 'Run an action');
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('r');
  await answer(screen, 'x1');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'a1', prompt: 'Go' } } });
});

test('what was counted in its sessions is listed, and p proposes one as a memory', async () => {
  const learnings = [learning(), learning({ subject: 'grep', kind: 'failing-tool', projectId: 'gone', noted: true })];
  const { screen, link } = await overview({ 'get-agent-learnings': learnings, 'propose-agent-note': { ok: true } });
  assertInOrder(await screen.frame(), 'From its sessions · counted, last 30 days', 'npm run build · run 12 times · Fernwood Shop', 'grep · run 12 times · noted');
  await screen.press('p');
  assert.deepEqual(titles(screen), ['npm run build']);
  await answer(screen, null);
  assert.equal(link.callsOf('propose-agent-note').length, 0);
  await screen.press('p');
  await answer(screen, JSON.stringify(['p1', 'repeated-command', 'npm run build']));
  assert.deepEqual(link.callsOf('propose-agent-note'), [['a1', { projectId: 'p1', kind: 'repeated-command', subject: 'npm run build' }]]);
  assert.match(await screen.frame(), /Nothing to remember here yet/);
});

test('a note that is refused stays on the overview, and the refusal is said', async () => {
  const { screen } = await overview({ 'get-agent-learnings': [learning()], 'propose-agent-note': { error: 'Too many wait' } });
  await screen.press('p');
  await answer(screen, JSON.stringify(['p1', 'repeated-command', 'npm run build']));
  assert.equal(notice(screen), 'Too many wait');
  assert.match(await screen.frame(), /From its sessions/);
});

test('open sessions are apart from the past answers, and v opens one where it is', async () => {
  const rows = [session({ sessionId: 's1', title: 'Running one', running: true }), ...Array.from({ length: 7 }, (_, at) => session({ sessionId: `p${at}`, title: `Done ${at}`, model: '', how: 'asked', fromSessionId: at === 1 ? 'zz' : null }))];
  const { screen } = await overview({ 'get-agent-sessions': { rows, total: 8 } }, { 'get-session-states': [{ sessionId: 's1', busy: false }] });
  const frame = await screen.frame();
  assertInOrder(frame, 'Open now · 1 session · v opens one', '● Running one', 'Fernwood Shop', 'started by you', 'opus', 'Last answers', 'Done 0', 'asked by you', 'Done 1', 'asked from “another session”', 'Done 4');
  assert.ok(!frame.includes('Done 5'));
  await screen.press('v');
  assert.equal(titleOfDialog(screen), 'Open a session');
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('v');
  await answer(screen, 's1');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  const past = await overview({ 'get-agent-sessions': { rows, total: 8 } });
  await past.screen.press('v');
  await answer(past.screen, 'p0');
  assert.deepEqual(past.screen.place(), { viewId: 'sessions.chat', target: { sessionId: 'p0' } });
});

test('what it receives is shown part by part, and x shows the exact text in the project picked', async () => {
  const { screen, link } = await overview({}, store([project(), project({ id: 'p9', status: 'done', name: 'Old' })]));
  const frame = await screen.frame();
  assertInOrder(frame, 'Open now · 0 sessions', 'Nothing yet.', 'characters', 'Added to what Claude Code already reads: CLAUDE.md', 'Who it is and instructions', 'Memory', 'How to take what others wrote', 'No project · x shows the exact text');
  await screen.press('x');
  assert.equal(titleOfDialog(screen), 'In which project?');
  assert.deepEqual(titles(screen), ['No project', 'Fernwood Shop']);
  await answer(screen, null);
  assert.match(await screen.frame(), /What this agent receives/);
  await screen.press('x');
  await answer(screen, '');
  assert.match(await screen.frame(), /What it receives in No project · \d+ characters · memory 5 of 6000/);
  await screen.press('escape');
  await screen.press('x');
  await answer(screen, 'p1');
  assert.match(await screen.frame(), /What it receives in Fernwood Shop/);
  assert.deepEqual(link.callsOf('get-agent-context'), [
    ['a1', null],
    ['a1', 'p1'],
  ]);
});
