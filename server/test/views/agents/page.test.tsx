// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's page: who it is, what may be done with it, its sections, its overview and its sessions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, notice, titleOfDialog } from '../screen';
import { action, agent, engine, figures, open, project, row, store, type Computer } from './fixtures';

// Three days ago, whatever today is: a date of another year is longer, and a row cuts what does not fit.
const STARTED_AT = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
const session = (over: object = {}) => ({ sessionId: 's1', title: 'Look at the diff', cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', startedAt: STARTED_AT, running: false, attention: false, ...over });

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profile': agent(),
  'get-agent-profiles': [row({ figures: figures({ memory: 1, running: 0 }) })],
  'get-agent-actions': [action()],
  'get-agent-sessions': { rows: [session()], total: 1 },
  ...over,
});

async function page(over: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine(computer(over), answers);
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  return { link, screen };
}

test('an agent not approved says so, offers no session, and y approves it', async () => {
  const unapproved = { 'get-agent-profile': agent({ approved: false }), 'approve-agent-profile': {} };
  const { screen, link } = await page(unapproved);
  assert.match(await screen.frame(), /Not approved yet: it does not start/);
  await screen.press('s', 'return');
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('y');
  assert.match(await screen.frame(), /Approve this agent\? Enter allows it, any other key goes back/);
  assert.deepEqual(link.callsOf('approve-agent-profile'), []);
  await screen.press('return');
  assert.deepEqual(link.callsOf('approve-agent-profile'), [['a1']]);
});

test('an approved active agent starts a session with s, and enter on its overview does too', async () => {
  const { screen } = await page();
  assert.match(await screen.frame(), /Reviewer · Ready · Claude Code/);
  await screen.press('s');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'a1' } } });
  const other = await page();
  await other.screen.press('return');
  assert.equal(other.screen.place().viewId, 'sessions.new');
});

test('the header says an archived agent is archived and a running one is working', async () => {
  const archived = await page({ 'get-agent-profile': agent({ status: 'archived' }) });
  assert.match(await archived.screen.frame(), /Reviewer · Archived/);
  const working = await page({ 'get-agent-profiles': [row({ figures: figures({ running: 1 }) })] });
  assert.match(await working.screen.frame(), /Reviewer · Working/);
});

test('the menu duplicates, archives, restores, and deletes back to the list', async () => {
  const { screen, link } = await page({ 'duplicate-agent-profile': { id: 'copy' }, 'set-agent-profile-status': {}, 'delete-agent-profile': { pausedSchedules: 0 } });
  await screen.press('o');
  await answer(screen, null);
  await screen.press('o');
  await answer(screen, 'archive');
  await screen.press('o');
  await answer(screen, 'delete');
  await answer(screen, false);
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('o');
  await answer(screen, 'delete');
  await answer(screen, true);
  assert.equal(screen.place().viewId, 'agents.list');
  assert.deepEqual(link.callsOf('set-agent-profile-status'), [['a1', 'archived']]);
  const restored = await page({ 'get-agent-profile': agent({ status: 'archived' }), 'set-agent-profile-status': {}, 'duplicate-agent-profile': { id: 'copy' } });
  await restored.screen.press('o');
  await answer(restored.screen, 'archive');
  assert.deepEqual(restored.link.callsOf('set-agent-profile-status'), [['a1', 'active']]);
  await restored.screen.press('o');
  await answer(restored.screen, 'duplicate');
  assert.deepEqual(restored.screen.place().target, { focusOn: { id: 'copy' } });
});

test('a reset asks twice, and only a yes to both is sent', async () => {
  const { screen, link } = await page({ 'reset-agent-profile': {} });
  for (const answers of [[false], [true, false], [true, true]]) {
    await screen.press('o');
    await answer(screen, 'reset');
    for (const said of answers) await answer(screen, said);
    assert.equal(link.callsOf('reset-agent-profile').length, Number(answers.every(Boolean) && answers.length === 2));
  }
  assert.deepEqual(link.callsOf('reset-agent-profile'), [['a1']]);
});

test('an agent that is gone says so; one that cannot be read says why', async () => {
  const gone = await page({ 'get-agent-profile': null });
  assert.match(await gone.screen.frame(), /That agent is no longer there/);
  const failed = await page({ 'get-agent-profile': { error: 'No database' } });
  assert.match(await failed.screen.frame(), /No database/);
  const nowhere = await open('agents.page', {}, engine(computer({ 'get-agent-profile': null })));
  assert.match(await nowhere.frame(), /no longer there/);
});

test('it opens on the section a notification asks for', async () => {
  const link = engine(computer({ 'get-agent-memory': { entries: [], used: 0, budget: 6000 } }));
  const screen = await open('agents.page', { focusOn: { id: 'a1', tab: 'memory' } }, link);
  assert.match(await screen.frame(), /No memories/);
});

test('[ and ] and the digits change section, around both ends', async () => {
  const { screen } = await page({ 'get-agent-revisions': [], 'get-agent-memory': { entries: [], used: 0, budget: 6000 }, 'get-agent-skills': [], 'get-agent-tool-sets': [] });
  await screen.press('2');
  assert.match(await screen.frame(), /Revision 3/);
  await screen.press('[', '[');
  assert.match(await screen.frame(), /Claude account|CLI/);
  await screen.press(']');
  assert.match(await screen.frame(), /Recent sessions/);
  await screen.press('1', ']', ']');
  assert.match(await screen.frame(), /No memories/);
});

test('the overview says what the agent has, with the name of its account and its last sessions', async () => {
  const many = Array.from({ length: 7 }, (_, at) => session({ sessionId: `s${at}`, title: at ? `Run ${at}` : '', running: at === 1, cli: at === 2 ? null : 'codex' }));
  const { screen } = await page({ 'get-agent-profile': agent({ claudeConfigDir: 'acc', role: '' }), 'get-agent-sessions': { rows: many, total: 7 } }, { 'get-claude-accounts': { accounts: [{ id: 'acc', dir: '/x', label: 'Work account', signedIn: true }] } });
  const frame = await screen.frame();
  assert.match(frame, /No role written\./);
  assert.match(frame, /Claude Code · default model · Work account/);
  assert.match(frame, /1 memory entry · 0 proposals/);
  assert.match(frame, /Actions: Check it/);
  assert.match(frame, /· Untitled · Codex/);
  assert.match(frame, /● Run 1/);
  assert.ok(!frame.includes('Run 5'));
});

test('the overview of an agent with nothing yet says none, and an account not named is the automatic one', async () => {
  const bare = await page({ 'get-agent-actions': [], 'get-agent-sessions': { rows: [], total: 0 }, 'get-agent-profiles': [] }, { 'get-claude-accounts': { accounts: [] } });
  const frame = await bare.screen.frame();
  assert.match(frame, /Actions: none/);
  assert.match(frame, /None yet/);
  assert.match(frame, /Automatic account/);
  const codex = await page({ 'get-agent-profile': agent({ cli: 'codex' }) });
  assert.ok(!(await codex.screen.frame()).includes('account'));
  const old = engine(computer(), {}, { missing: ['get-claude-accounts'] });
  const without = await open('agents.page', { focusOn: { id: 'a1' } }, old);
  assert.ok(!(await without.frame()).includes('Automatic account'));
});

test('x shows the exact text a session would receive in the place picked, escape returns', async () => {
  const context = { text: 'You are the Reviewer.', memoryUsed: 10, memoryBudget: 6000 };
  const { screen, link } = await page({ 'get-agent-context': context }, store([project(), project({ id: 'p9', status: 'done', name: 'Old' })]));
  await screen.press('x');
  assert.equal(titleOfDialog(screen), 'In which project?');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.title), ['No project', 'Fernwood Shop']);
  await answer(screen, null);
  assert.equal(link.callsOf('get-agent-context').length, 0);
  await screen.press('x');
  await answer(screen, '');
  assert.match(await screen.frame(), /What it receives · 21 characters · memory 10 of 6000/);
  assert.match(await screen.frame(), /You are the Reviewer\./);
  await screen.press('escape');
  await screen.press('x');
  await answer(screen, 'p1');
  assert.deepEqual(link.callsOf('get-agent-context'), [
    ['a1', null],
    ['a1', 'p1'],
  ]);
});

test('a refused context is said', async () => {
  const { screen } = await page({ 'get-agent-context': { error: 'Not approved' } });
  await screen.press('x');
  await answer(screen, '');
  assert.equal(notice(screen), 'Not approved');
});

test('sessions read by pages, say how each began, and open where they are', async () => {
  const rows = [session({ sessionId: 's1', title: 'Running one', running: true, how: 'asked' }), session({ sessionId: 's2', title: '', attention: true, how: 'called', cli: null, projectId: null }), session({ sessionId: 's3', title: 'By the clock', how: 'scheduled' })];
  const { screen, link } = await page({ 'get-agent-sessions': (_id: unknown, offset: unknown) => ({ rows: rows.slice(Number(offset), Number(offset) + 2), total: 3 }) });
  await screen.press('6');
  let frame = await screen.frame();
  assert.match(frame, /2 of 3 sessions/);
  assert.match(frame, /asked from a session/);
  assert.match(frame, /! Untitled/);
  await screen.press('m');
  frame = await screen.frame();
  assert.match(frame, /3 of 3 sessions/);
  assert.match(frame, /schedule/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'm'));
  assert.ok(link.callsOf('get-agent-sessions').some(([, offset]) => offset === 2));
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
});

test('a finished session opens its chat, and a page that comes back empty ends the reading', async () => {
  const { screen } = await page({ 'get-agent-sessions': (_id: unknown, offset: unknown) => (offset ? { rows: [], total: 5 } : { rows: [session()], total: 5 }) });
  await screen.press('6', 'm');
  assert.match(await screen.frame(), /1 of 5 sessions/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

test('an agent with no session says so', async () => {
  const { screen } = await page({ 'get-agent-sessions': { rows: [], total: 0 } });
  await screen.press('6');
  assert.match(await screen.frame(), /No sessions yet\./);
});
