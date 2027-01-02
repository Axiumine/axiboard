// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of agents: Catalog, Used and Squads, what each row shows and what each key asks of the computer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cliName, mayStartSessions, plural, runsWith } from '../../../src/views/agents/model';
import type { Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { shifted } from '../support/pick';
import { engine, figures, open, row, store, type Computer } from './fixtures';
import { CATALOG, ran, squads } from './library-fixtures';

const WORKED = '2026-12-01T00:00:00Z';
const used = (over: Parameters<typeof row>[0] = {}) => row({ firstUsedAt: WORKED, ...over });

const AGENTS = [used(), used({ id: 'a2', name: 'Night triage', cli: 'codex', color: 'indigo', scheduled: true }), used({ id: 'a3', name: 'Old one', status: 'archived' })];

const LIBRARY = { 'get-agent-catalog': CATALOG, 'get-agent-squads': squads() };

async function list(computer: Computer = {}, answers: Record<string, unknown> = {}, options = {}) {
  const link = engine({ 'get-agent-profiles': AGENTS, ...computer }, { ...LIBRARY, ...answers }, options);
  const screen = await open('agents.list', {}, link);
  return { link, screen };
}

const dialogChoices = (screen: Rendered): string[] => {
  const [asked] = screen.hosts.dialogs.asked.get();
  return asked?.kind === 'pick' ? asked.choices.map((one) => one.title) : [];
};

test('an agent reads with what it runs on', () => {
  assert.equal(plural(1, 'agent'), '1 agent');
  assert.equal(runsWith({ cli: 'claude', model: 'opus', effort: 'high' }), 'Claude Code · opus · high');
  assert.equal(runsWith({ cli: 'codex', model: '', effort: '' }), 'Codex · default model');
  assert.equal(cliName('a CLI of tomorrow'), 'a CLI of tomorrow');
  assert.ok(mayStartSessions(row()));
  assert.ok(!mayStartSessions(row({ approved: false })));
});

test('the used agents open first, with the counts of the three lists and the archived ones closed', async () => {
  const { screen } = await list();
  const frame = await screen.frame();
  assert.match(frame, /Catalog 2/);
  assert.match(frame, /Used 3/);
  assert.match(frame, /Squads 1/);
  assert.match(frame, /Your agents/);
  assert.match(frame, /On a schedule/);
  assert.match(frame, /▸ Archived \(1\)/);
  assert.match(frame, /Recent first/);
  assert.ok(!frame.includes('Old one'));
});

test('what waits for the user shows on the row, whatever the state of the agent', async () => {
  const busy = used({ approved: false, figures: figures({ proposals: 2, running: 1 }) });
  const { screen } = await list({ 'get-agent-profiles': [busy, used({ id: 'b', name: 'Asking', figures: figures({ attention: 1 }) }), used({ id: 'c', name: 'Busy', figures: figures({ running: 1 }) })] });
  const frame = await screen.frame();
  assert.match(frame, /\? Reviewer/);
  assert.match(frame, /to approve · 2 proposals · 1 running/);
  assert.match(frame, /! Asking/);
  assert.match(frame, /● Busy/);
});

test('an agent whose open session awaits something says so, and one that works as well does not', async () => {
  const sessions = [
    { sessionId: 's1', projectPath: '/w', agentId: 'c' },
    { sessionId: 's2', projectPath: '/w', agentId: 'd' },
    { sessionId: 's3', projectPath: '/w', agentId: 'd' },
    { sessionId: 's4', projectPath: '/w' },
  ];
  const awaiting = { since: 1, until: 2, for: [] };
  const agents = [used({ id: 'c', name: 'Waiting', figures: figures({ running: 1 }) }), used({ id: 'd', name: 'Both', figures: figures({ running: 2 }) })];
  const states = [
    { sessionId: 's1', awaiting },
    { sessionId: 's2', busy: true },
    { sessionId: 's3', awaiting },
  ];
  const { screen } = await list({ 'get-agent-profiles': agents, 'get-projects': [{ folder: 'f', projectPath: '/w', sessions }], 'get-session-states': states });
  const frame = await screen.frame();
  assert.match(frame, /◌ Waiting/);
  assert.match(frame, /1 running · awaiting/);
  assert.match(frame, /● Both/);
});

test('enter opens the page, s starts a session, d copies, a archives and restores', async () => {
  const { screen, link } = await list({ 'duplicate-agent-profile': { id: 'copy' }, 'set-agent-profile-status': {} });
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1' } } });
  await screen.press('s');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'a1' } } });
  await screen.press('d');
  assert.deepEqual(screen.place().target, { focusOn: { id: 'copy', tab: 'settings' } });
  await screen.press('a');
  await screen.press('down', 'down', 'space', 'down', 'a');
  assert.deepEqual(link.callsOf('set-agent-profile-status'), [
    ['a1', 'archived'],
    ['a3', 'active'],
  ]);
  assert.ok(screen.hints().some((hint) => hint.label === 'unarchive'));
  assert.ok(!screen.hints().some((hint) => hint.label === 'new session'));
});

test('space opens the last sessions under a row, each opening where it is, and the way to all of them', async () => {
  const rows = [ran({ running: true }), ran({ sessionId: 's2', title: '', cli: null, projectId: null }), ran({ sessionId: 's3', attention: true, title: 'Asks' })];
  const { screen } = await list({ 'get-agent-sessions': { rows, total: 5 } });
  await screen.press('space');
  const frame = await screen.frame();
  assert.match(frame, /● Look at the diff/);
  assert.match(frame, /· New session/);
  assert.match(frame, /! Asks/);
  assert.match(frame, /All 5 sessions/);
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's2' } });
  await screen.press('down', 'down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1', tab: 'sessions' } } });
});

test('the sessions of an open row are read again when the agents change, and one closed takes no answer', async () => {
  const held: (() => void)[] = [];
  const slow = () => new Promise((done) => held.push(() => done({ rows: [ran()], total: 1 })));
  const { screen, link } = await list({ 'get-agent-sessions': slow });
  await screen.press('space');
  assert.match(await screen.frame(), /Reading…/);
  await screen.press('space');
  await screen.run(() => held.splice(0).forEach((give) => give()));
  assert.ok(!(await screen.frame()).includes('Look at the diff'));
  await screen.press('space');
  await screen.run(() => held.splice(0).forEach((give) => give()));
  await screen.run(() => link.emit('agent-profiles-changed', null));
  await screen.run(() => link.emit('projects-changed', 'project'));
  assert.equal(link.callsOf('get-agent-sessions').length, 3);
});

test('a drawer says why its sessions could not be read', async () => {
  const { screen } = await list({ 'get-agent-sessions': { error: 'No database' } });
  await screen.press('space');
  assert.match(await screen.frame(), /No database/);
});

test('[ and ] change list, which is kept; the catalog has the ready agents by area, closed until opened', async () => {
  const { screen } = await list();
  await screen.press('[');
  let frame = await screen.frame();
  assert.match(frame, /▸ Finance \(1\)/);
  assert.match(frame, /▸ Engineering \(1\)/);
  assert.ok(screen.hints().some((hint) => hint.label === 'open'));
  await screen.press('space');
  frame = await screen.frame();
  assert.match(frame, /▾ Finance/);
  assert.match(frame, /Financial Analyst/);
  assert.ok(screen.hints().some((hint) => hint.label === 'close'));
  await screen.press('down', 'return');
  assert.deepEqual(screen.place(), { viewId: 'agents.catalog', target: { focusOn: { id: 'financial-analyst' } } });
  await screen.press('up', 'return');
  assert.ok(!(await screen.frame()).includes('Financial Analyst'));
  await screen.press(']', ']');
  assert.match(await screen.frame(), /Interface squad/);
});

test('a ready agent of the list is made the user first when a session or a change is asked of it', async () => {
  const { screen, link } = await list({}, { 'adopt-catalog-agent': { id: 'made' } });
  await screen.press('[', 'space', 'down', 's');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { focusOn: { agent: 'made' } } });
  await screen.press('c');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'made', tab: 'instructions' } } });
  assert.deepEqual(link.callsOf('adopt-catalog-agent'), [['financial-analyst'], ['financial-analyst']]);
});

test('/ searches all the lists at once, enter keeps it and escape ends it', async () => {
  const { screen } = await list();
  await screen.press('/');
  await screen.type('triage');
  let frame = await screen.frame();
  assert.match(frame, /Used 1/);
  assert.match(frame, /Catalog 0/);
  assert.ok(!frame.includes('Reviewer'));
  await screen.press('return', '[');
  assert.match(await screen.frame(), /No agent of this list matches your search\./);
  await screen.press('escape');
  assert.match(await screen.frame(), /Catalog 2/);
  await screen.press('/');
  await screen.type('numbers');
  await screen.press('escape');
  frame = await screen.frame();
  assert.ok(!frame.includes('Search '));
});

test('o changes the order, and only in the user order are agents moved', async () => {
  const { screen, link } = await list({ 'move-agent-profile': {}, 'get-agent-profiles': [used({ id: 'z', name: 'Zed' }), used({ name: 'Abe' })] });
  assert.ok(!screen.hints().some((hint) => hint.keys.includes('shift+')));
  await screen.press('o');
  assert.match(await screen.frame(), /By name/);
  await screen.press('o');
  assert.match(await screen.frame(), /Your order/);
  // The first has nowhere to go up to.
  await screen.press('home', 'shift+up', 'shift+down');
  await screen.press('down', 'shift+up');
  assert.deepEqual(link.callsOf('move-agent-profile'), [
    ['z', 1],
    ['a1', 0],
  ]);
  await screen.press('o');
  assert.match(await screen.frame(), /Recent first/);
});

test('deleting asks in the desktop words and says how many tasks were paused', async () => {
  const { screen, link } = await list({ 'delete-agent-profile': { pausedSchedules: 2 } });
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete the agent "Reviewer"?');
  await answer(screen, false);
  assert.equal(link.callsOf('delete-agent-profile').length, 0);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('delete-agent-profile'), [['a1']]);
  assert.equal(notice(screen), '2 scheduled tasks of this agent were paused.');
  link.answer('delete-agent-profile', { pausedSchedules: 0 });
  await screen.run(() => screen.hosts.dialogs.notice.set(() => null));
  await screen.press('delete');
  await answer(screen, true);
  assert.equal(notice(screen), undefined);
});

test('what the computer refuses is said in its words, and the list stays', async () => {
  const { screen } = await list({ 'set-agent-profile-status': { error: 'It is running' } });
  await screen.press('a');
  assert.equal(notice(screen), 'It is running');
  assert.match(await screen.frame(), /Reviewer/);
});

const templates = [{ id: 'tpl', name: 'Test writer', text: 'Writes tests' }];

test('n offers what the desktop offers under New agent', async () => {
  const { screen, link } = await list({ 'get-agent-templates': templates, 'create-agent-profile': { id: 'new' } });
  await screen.press('n');
  assert.deepEqual(dialogChoices(screen), ['Blank agent', 'From the catalog…', 'Describe it, Axiboard writes it…', 'From this project…', 'Import an agent or a subagent…', 'Test writer']);
  await answer(screen, null);
  assert.equal(link.callsOf('create-agent-profile').length, 0);
  // Made as the desktop makes it, with no question, and opened to be named.
  await screen.press('n');
  await answer(screen, 'template:tpl');
  assert.deepEqual(link.callsOf('create-agent-profile'), [[{ templateId: 'tpl' }]]);
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'new', tab: 'settings' } } });
  await screen.press('n');
  await answer(screen, 'blank');
  assert.deepEqual(link.callsOf('create-agent-profile').at(-1), [{}]);
});

test('New agent leads to the catalog, to Learn and to the import', async () => {
  const { screen } = await list({ 'get-agent-templates': { error: 'Not now' } });
  await screen.press('n');
  await answer(screen, 'describe');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'describe' } } });
  await screen.press('n');
  await answer(screen, 'project');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'project' } } });
  await screen.press('n');
  await answer(screen, 'import');
  assert.equal(screen.place().viewId, 'agents.import');
  await screen.press('n');
  await answer(screen, 'catalog');
  assert.match(await screen.frame(), /Finance/);
  await screen.press('m');
  assert.equal(screen.place().viewId, 'agents.settings');
});

test('an engine that cannot ask a model or import offers neither', async () => {
  const { screen } = await list({}, {}, { missing: ['prepare-agent-learn', 'read-agent-import', 'get-agent-catalog'] });
  await screen.press('n');
  assert.deepEqual(dialogChoices(screen), ['Blank agent', 'From the catalog…']);
  assert.match(await screen.frame(), /Catalog 0/);
});

test('with no agent and nothing in the catalog the list says what an agent is', async () => {
  const { screen } = await list({ 'get-agent-profiles': [] }, { 'get-agent-catalog': { error: 'gone' } });
  assert.match(await screen.frame(), /No agent yet\. An agent is a role you give/);
  assert.deepEqual(
    screen.hints().filter((hint) => ['duplicate', 'delete'].includes(hint.label)),
    [],
  );
  await shifted(screen, 'n');
});

test('on an engine without agents the list is empty and nothing is asked of it', async () => {
  const link = engine({}, LIBRARY, { missing: ['get-agents'] });
  const screen = await open('agents.list', {}, link);
  assert.match(await screen.frame(), /Used 0/);
  assert.equal(link.callsOf('get-agent-profiles').length, 0);
});

test('a list that cannot be read says why', async () => {
  const link = engine({ 'get-agent-profiles': { error: 'The database is busy' } }, LIBRARY);
  const screen = await open('agents.list', {}, link);
  assert.match(await screen.frame(), /The database is busy/);
});

test('a click on a tab shows its list, and one on a row moves the cursor there', async () => {
  const { screen } = await list({}, { 'get-agent-defaults': {} }, {});
  await screen.click('Squads 1');
  assert.match(await screen.frame(), /Builds screens/);
  await screen.click('Used 3');
  await screen.click('Night triage');
  await screen.press('return');
  assert.deepEqual(screen.place().target, { focusOn: { id: 'a2' } });
});

const tracked = {
  id: 'p1',
  name: 'Fernwood Shop',
  root: '/work/fernwood',
  status: 'active' as const,
  snoozedUntil: null,
  defaultCwd: null,
  folders: [],
  schedules: [],
  sessions: [],
  tracks: [
    { id: 't1', name: 'API', status: 'active' as const, cwd: null, cli: null, sessions: [] },
    { id: 't2', name: 'Gone', status: 'done' as const, cwd: null, cli: null, sessions: [] },
  ],
};

test('p sets the default of a project or of a track that is open, and takes it off when picked again', async () => {
  const defaults = { project: 'a1', tracks: {} };
  const { screen, link } = await list({ 'get-agent-defaults': defaults, 'set-agent-default': {} }, store([tracked, { ...tracked, id: 'p9', name: 'Done', status: 'done' as const }]));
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
