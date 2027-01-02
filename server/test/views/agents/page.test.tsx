// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's page: who it is, what may be done with it, its sections, its overview and its sessions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, notice, titleOfDialog } from '../screen';
import { action, agent, engine, figures, open, project, row, store, type Computer } from './fixtures';

// Of today: the year of an older one is written too, and the line is then cut.
const session = (over: object = {}) => ({ sessionId: 's1', title: 'Look at the diff', cli: 'claude', model: '', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', startedAt: new Date().toISOString(), running: false, attention: false, ...over });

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

test('an agent not approved says so, offers no session, and is approved only after a yes', async () => {
  const unapproved = { 'get-agent-profile': agent({ approved: false }), 'approve-agent-profile': {} };
  const { screen, link } = await page(unapproved);
  assert.match(await screen.frame(), /Not approved yet: it does not start/);
  await screen.press('s', 'return');
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('y');
  assert.equal(titleOfDialog(screen), 'Approve Reviewer?');
  await answer(screen, false);
  assert.equal(link.callsOf('approve-agent-profile').length, 0);
  await screen.press('y');
  await answer(screen, true);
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

test('the header says an archived agent is archived, and a running one works only while a session of it is busy', async () => {
  const archived = await page({ 'get-agent-profile': agent({ status: 'archived' }) });
  assert.match(await archived.screen.frame(), /Reviewer · Archived/);
  const running = { 'get-agent-profiles': [row({ figures: figures({ running: 1 }) })] };
  const folders = {
    'get-projects': [
      {
        folder: 'f',
        projectPath: '/w',
        sessions: [
          { sessionId: 's1', projectPath: '/w', agentId: 'a1' },
          { sessionId: 's2', projectPath: '/w', agentId: 'a1' },
        ],
      },
    ],
  };
  const idle = await page(running, folders);
  assert.match(await idle.screen.frame(), /Reviewer · Idle/);
  const working = await page(running, { ...folders, 'get-session-states': [{ sessionId: 's1', busy: true }] });
  assert.match(await working.screen.frame(), /Reviewer · Working/);
  const awaiting = { since: 1, until: 2, for: [] };
  const waiting = await page(running, { ...folders, 'get-session-states': [{ sessionId: 's1', awaiting }] });
  assert.match(await waiting.screen.frame(), /Reviewer · Awaiting/);
});

test('the sections say how many each has, and the header of another CLI says whose login it is', async () => {
  const counted = figures({ memory: 2, skills: 1, actions: 3, sessions: 4 });
  const { screen } = await page({ 'get-agent-profile': agent({ cli: 'codex' }), 'get-agent-profiles': [row({ figures: counted })] });
  const frame = await screen.frame();
  assert.match(frame, /Memory 2 .*Skills 1 .*Actions 3 .*Trials .*Sessions 4/);
  assert.match(frame, /Reviewer · Ready · Codex · default model · Codex login/);
});

test('schedule asks in which project, opens the editor with the agent, and says why it cannot', async () => {
  const two = store([project({ name: 'Zeta', id: 'p2' }), project(), project({ id: 'p9', name: 'Over', status: 'done' })]);
  const { screen } = await page({}, two);
  await screen.press('shift+s');
  assert.equal(titleOfDialog(screen), 'Schedule in');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.title), ['Fernwood Shop', 'Zeta']);
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'agents.page');
  await screen.press('o');
  await answer(screen, 'schedule');
  await answer(screen, 'p2');
  assert.deepEqual(screen.place(), { viewId: 'schedules.edit-project', target: { projectId: 'p2', focusOn: { agent: 'a1', name: 'Reviewer' } } });
  const one = await page();
  await one.screen.press('shift+s');
  assert.equal(one.screen.place().target.projectId, 'p1');
  const none = await page({}, store([]));
  await none.screen.press('shift+s');
  assert.equal(notice(none.screen), 'Add a project first: a task runs in a project.');
  const waiting = await page({ 'get-agent-profile': agent({ approved: false }) });
  await waiting.screen.press('o');
  await answer(waiting.screen, 'schedule');
  assert.equal(notice(waiting.screen), 'Approve this agent before its first session.');
});

test('the menu hands work over to it for tonight, and says why it cannot', async () => {
  const { screen } = await page();
  await screen.press('o');
  await answer(screen, 'hand-over');
  assert.deepEqual(screen.place(), { viewId: 'away.hand-over', target: { focusOn: { agent: 'a1' } } });
  const waiting = await page({ 'get-agent-profile': agent({ approved: false }) });
  await waiting.screen.press('o');
  await answer(waiting.screen, 'hand-over');
  assert.equal(notice(waiting.screen), 'Approve this agent before its first session.');
});

test('the menu shares it in a repository', async () => {
  const { screen } = await page();
  await screen.press('o');
  await answer(screen, 'share');
  assert.deepEqual(screen.place(), { viewId: 'agents.share', target: { focusOn: { what: 'agent', id: 'a1', name: 'Reviewer' } } });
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
  assert.deepEqual(restored.screen.place().target, { focusOn: { id: 'copy', tab: 'settings' } });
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
  assert.match(await screen.frame(), /Nothing to remember here yet/);
});

test('[ and ] and the digits change section, around both ends', async () => {
  const { screen } = await page({ 'get-agent-revisions': [], 'get-agent-memory': { entries: [], used: 0, budget: 6000 }, 'get-agent-skills': [], 'get-agent-tool-sets': [] });
  await screen.press('2');
  assert.match(await screen.frame(), /Revision 3/);
  await screen.press('[', '[');
  assert.match(await screen.frame(), /Claude account|CLI/);
  await screen.press(']');
  assert.match(await screen.frame(), /What it is for/);
  await screen.press('1', ']', ']');
  assert.match(await screen.frame(), /Nothing to remember here yet/);
});

test('sessions read by pages, say how each began, and open where they are', async () => {
  const rows = [session({ sessionId: 's1', title: 'Running one', running: true, how: 'asked' }), session({ sessionId: 's2', title: '', attention: true, how: 'called', cli: null, projectId: null }), session({ sessionId: 's3', title: 'By the clock', how: 'scheduled' })];
  const { screen, link } = await page({ 'get-agent-sessions': (_id: unknown, offset: unknown) => ({ rows: rows.slice(Number(offset), Number(offset) + 2), total: 3 }) });
  await screen.press('7');
  let frame = await screen.frame();
  assert.match(frame, /2 of 3 sessions/);
  assert.match(frame, /asked by you/);
  assert.match(frame, /! New session/);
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
  await screen.press('7', 'm');
  assert.match(await screen.frame(), /1 of 5 sessions/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

test('an agent with no session says so', async () => {
  const { screen } = await page({ 'get-agent-sessions': { rows: [], total: 0 } });
  await screen.press('7');
  assert.match(await screen.frame(), /No sessions yet\./);
});

const version = (revision: number, over: object = {}) => ({ revision, sessions: 2, files: 3, merged: 1, closed: 0, cost: 1.5, unpriced: false, ...over });

test('the results of each version are over the sessions, the latest ones first and the older ones on r', async () => {
  const six = [version(6), version(5, { cost: null }), version(4, { unpriced: true }), version(3), version(2), version(1)];
  const { screen } = await page({ 'get-agent-results': six });
  await screen.press('7');
  const few = await screen.frame();
  assert.match(few, /Version\s+Sessions\s+Files written\s+PRs merged\s+PRs closed\s+Cost/);
  assert.match(few, /not known/);
  assert.match(few, /at least \$1\.50/);
  assert.match(few, /2 older: r shows them/);
  await screen.press('r');
  const every = await screen.frame();
  assert.ok(!every.includes('older: r shows them'));
  // Every version takes the whole room, and scrolls.
  assert.ok(!every.includes('of 1 sessions'));
  assert.ok(screen.hints().some((hint) => hint.label === 'fewer versions'));
  await screen.press('r');
  assert.match(await screen.frame(), /of 1 sessions/);
  const one = await page({ 'get-agent-results': [version(1)] });
  await one.screen.press('7');
  assert.match(await one.screen.frame(), /Results by version of the instructions/);
  assert.ok(!one.screen.hints().some((hint) => hint.keys === 'r'));
});

test('q asks the agent, where it can start a session', async () => {
  const { screen } = await page();
  await screen.press('q');
  assert.deepEqual(screen.place(), { viewId: 'agents.ask', target: { focusOn: { agent: 'a1' } } });
  const unapproved = await page({ 'get-agent-profile': agent({ approved: false }) });
  assert.ok(!unapproved.screen.hints().some((hint) => hint.label === 'ask'));
});
