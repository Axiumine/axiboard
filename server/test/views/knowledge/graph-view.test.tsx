// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph view: what it needs before it shows, its folders and its overview.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { binary, folder, select, show, showTab, status, tools } from './screen';

const ARCHITECTURE = {
  languages: { cols: ['language', 'files'], rows: [['TypeScript', 4]] },
  hotspots: { cols: ['qn', 'fan_in'], rows: [['a.load', 7]] },
};
const TWO = status({ folders: [folder(), folder({ path: '/work/web', indexed: false })] });
const answers = { 'knowledge-query': tools({ get_architecture: ARCHITECTURE }), 'knowledge-index': {} };

test('the overview lists the folders and the architecture of the one shown', async () => {
  const screen = await showTab('overview', answers, TWO);
  const frame = await screen.frame();
  for (const text of ['Folder: demo', 'Folders', 'TypeScript', 'load', 'not indexed']) assert.ok(frame.includes(text), text);
  await screen.press('r');
  await select(screen, 'web');
  await screen.press('r');
  assert.deepEqual(screen.link.callsOf('knowledge-index'), [
    ['p1', '/work/demo', {}],
    ['p1', '/work/web', {}],
  ]);
  await screen.press('return');
  assert.match(await screen.frame(), /web has no code graph yet/);
  await screen.destroy();
});

test('a symbol of the overview opens its page', async () => {
  const screen = await showTab('overview', answers);
  await screen.press('return');
  await select(screen, 'load');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.symbol', target: { projectId: 'p1', folder: '/work/demo', focusOn: { name: 'a.load' } } });
  await screen.destroy();
});

test('the arrows change tab, and f picks the folder', async () => {
  const screen = await show('knowledge.graph', { projectId: 'p1' }, { 'get-knowledge-status': TWO, ...answers });
  await screen.press('right');
  assert.match(await screen.frame(), /Search:/);
  await screen.press('left', 'f', 'escape');
  assert.match(await screen.frame(), /Folder: demo/);
  await screen.press('f', 'down', 'return');
  assert.match(await screen.frame(), /Folder: web \(not indexed\)/);
  await screen.destroy();
});

test('a tab that is not there is the overview, and the errors of the status and of the graph show', async () => {
  const screen = await showTab('nothing', { 'knowledge-query': { error: 'no graph here' } }, status({ error: 'the disk is full' }));
  const frame = await screen.frame();
  assert.ok(frame.includes('the disk is full'));
  assert.ok(frame.includes('no graph here'));
  await screen.destroy();
});

test('a status that cannot be read says why', async () => {
  const screen = await show('knowledge.graph', { projectId: 'p1' }, {});
  assert.match(await screen.frame(), /No answer for get-knowledge-status/);
  await screen.destroy();
});

test('without the program, the view sends to its page', async () => {
  const screen = await showTab('overview', {}, status({ binary: { ...binary, found: null } }));
  assert.match(await screen.frame(), /needs codebase-memory-mcp/);
  await screen.press('p');
  assert.equal(screen.place().viewId, 'knowledge.program');
  await screen.destroy();
});

test('a program that keeps stopping is started again', async () => {
  const halted = status({ client: { running: false, error: 'boom', halted: true } });
  const screen = await showTab('overview', { 'knowledge-restart': {} }, halted);
  assert.match(await screen.frame(), /keeps stopping\. boom/);
  await screen.press('r');
  assert.equal(screen.link.callsOf('knowledge-restart').length, 1);
  await screen.destroy();
});

test('no folder, or a first index under way, says so', async () => {
  const none = await showTab('overview', {}, status({ folders: [] }));
  assert.match(await none.frame(), /no folder to index yet/);
  await none.destroy();
  const running = await showTab('overview', {}, status({ folders: [folder({ indexed: false, job: { state: 'running' } })] }));
  assert.match(await running.frame(), /Indexing… demo/);
  await running.destroy();
});

test('a folder without a graph is indexed, alone or with all', async () => {
  const failed = status({ folders: [folder({ indexed: false, job: { state: 'failed', error: 'disk' } })] });
  const screen = await showTab('overview', { 'knowledge-index': {}, 'knowledge-index-all': {} }, failed);
  assert.match(await screen.frame(), /Indexing failed: disk/);
  await screen.press('i', 'shift+i');
  assert.deepEqual(screen.link.callsOf('knowledge-index'), [['p1', '/work/demo', { mode: 'full' }]]);
  assert.deepEqual(screen.link.callsOf('knowledge-index-all'), [['p1', { mode: 'full' }]]);
  await screen.destroy();
});

test('asking an agent from the overview starts a session on the CLI picked', async () => {
  const screen = await showTab('overview', {
    ...answers,
    'get-harnesses': [{ id: 'codex', label: 'Codex', enabled: true }],
    'get-project-tree': { projects: [{ id: 'p1', root: '/work/demo', defaultCwd: '/work/demo/app', sessions: [] }] },
    'knowledge-prompt': { text: 'Explore' },
    'launch-session': { sessionId: 's1' },
  });
  await screen.press('a');
  await screen.type('How?');
  await screen.press('ctrl+s', 'return');
  assert.match(await screen.frame(), /Session started/);
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1', projectId: 'p1' } });
  assert.deepEqual(screen.link.callsOf('launch-session'), [[{ mode: 'new', projectPath: '/work/demo/app', projectId: 'p1', trackId: null, runtime: 'codex', initialPrompt: 'Explore' }]]);
  await screen.destroy();
});

test('asking is left at each step, and a project that is gone says so', async () => {
  const screen = await showTab('overview', { ...answers, 'get-harnesses': [], 'get-project-tree': { projects: [] } });
  await screen.press('a', 'escape', 'a', 'ctrl+s', 'escape');
  assert.equal(screen.link.callsOf('get-project-tree').length, 0);
  await screen.press('a', 'ctrl+s');
  assert.match(await screen.frame(), /Claude/);
  await screen.press('return');
  assert.match(await screen.frame(), /not there any more/);
  await screen.destroy();
});
