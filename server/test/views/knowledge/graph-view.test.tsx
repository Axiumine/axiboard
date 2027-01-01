// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph view: what it needs before it shows, its folders and its overview.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderView } from '../../support/render-view';
import { VIEWS } from '../../../src/views/knowledge/index';
import { binary, folder, select, show, showTab, status, tools, viewOf } from './screen';

const ARCHITECTURE = {
  languages: { cols: ['language', 'files'], rows: [['TypeScript', 4]] },
  hotspots: { cols: ['qn', 'fan_in'], rows: [['a.load', 7]] },
};
const TWO = status({ folders: [folder(), folder({ path: '/work/web', indexed: false })] });
const answers = { 'knowledge-query': tools({ get_architecture: ARCHITECTURE }), 'knowledge-index': {} };

test('the overview lists the folders and the architecture of the one shown', async () => {
  const screen = await showTab('overview', answers, TWO);
  const frame = await screen.frame();
  for (const text of ['Folder: demo', 'Folders', 'TypeScript', 'load', 'Not indexed']) assert.ok(frame.includes(text), text);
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
  assert.match(await screen.frame(), /› +demo/);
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
  const halted = status({ client: { running: false, error: 'bo\u001b[31mom', halted: true } });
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
  const searching = await showTab('search', {}, status({ folders: [] }));
  assert.match(await searching.frame(), /no folder to index yet/);
  await searching.destroy();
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

const FULL = {
  ...ARCHITECTURE,
  entry_points: { cols: ['qn', 'file'], rows: [[null, 'src/main.ts']] },
};
const CYCLES = { cycles: [{ members: ['a.load', 'a.run'] }], cycles_total: 1 };
const architecture = (args: { aspects?: string[] }) => (args.aspects?.includes('cycles') ? CYCLES : FULL);

test('call cycles are looked for, and one of their symbols opens', async () => {
  const schema = { node_labels: [{ label: 'Function', count: 3 }] };
  const screen = await showTab('overview', { 'knowledge-query': tools({ get_architecture: architecture, get_graph_schema: schema }) });
  assert.match(await screen.frame(), /What the graph holds/);
  await screen.press('c');
  assert.match(await screen.frame(), /Call cycles \(1 found\)/);
  await select(screen, 'load → run');
  await screen.press('return', 'escape', 'return', 'down', 'return');
  assert.equal(screen.place().target.focusOn?.name, 'a.run');
  await screen.destroy();
});

test('an entry point with no symbol opens its file, and cycles that cannot be read say why', async () => {
  const failing = (args: { aspects?: string[] }) => {
    if (args.aspects?.includes('cycles')) throw new Error('no cycles here');
    return FULL;
  };
  const screen = await showTab('overview', { 'knowledge-query': tools({ get_architecture: failing }) });
  await select(screen, 'src/main.ts');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/demo', focusOn: { path: 'src/main.ts' } } });
  await screen.press('c');
  assert.match(await screen.frame(), /no cycles here/);
  await screen.destroy();
});

test('a folder that is being read offers no index, and one not read yet is indexed', async () => {
  const busy = status({ folders: [folder({ job: { state: 'running', kind: 'refresh' } }), folder({ path: '/work/web', name: 'web', indexed: false })] });
  const screen = await showTab('overview', answers, busy);
  assert.match(await screen.frame(), /Refreshing…/);
  await screen.press('r');
  assert.equal(screen.link.callsOf('knowledge-index').length, 0);
  await select(screen, 'web');
  assert.ok(screen.hints().some((hint) => hint.label === 'index'));
  await screen.destroy();
});

const PROJECT = status({ folders: [folder({ path: '/work/proj', mode: 'project', name: 'proj' }), folder(), folder({ path: '/work/web', name: 'web' })] });

test('the tab opens on the code, not on the project folder the shell names; a folder asked for counts', async () => {
  const link = await show('knowledge.graph', { projectId: 'p1', folder: '/work/proj' }, { 'get-knowledge-status': PROJECT, ...answers });
  assert.match(await link.frame(), /Folder: demo/);
  await link.destroy();
  const asked = await show('knowledge.graph', { projectId: 'p1', folder: '/work/web' }, { 'get-knowledge-status': PROJECT, ...answers });
  assert.match(await asked.frame(), /Folder: web/);
  await asked.destroy();
  const own = await show('knowledge.graph', { projectId: 'p1', folder: '/work/proj', focusOn: { tab: 'overview' } }, { 'get-knowledge-status': PROJECT, ...answers });
  assert.match(await own.frame(), /Folder: Project folder/);
  await own.destroy();
});

test('the tab and the folder stay as they were left, and the chosen row too', async () => {
  const first = await show('knowledge.graph', { projectId: 'p1' }, { 'get-knowledge-status': TWO, ...answers });
  await select(first, 'load');
  await first.destroy();
  const again = await renderView(viewOf(VIEWS, 'knowledge.graph'), { projectId: 'p1' }, first.link, { width: 120, height: 45 });
  await again.press('return');
  assert.equal(again.place().target.focusOn?.name, 'a.load');
  await again.press('right', 'f', 'down', 'return');
  await again.destroy();
  const third = await renderView(viewOf(VIEWS, 'knowledge.graph'), { projectId: 'p1' }, first.link, { width: 120, height: 45 });
  assert.match(await third.frame(), /web has no code graph yet/);
  await third.press('f', 'return');
  assert.match(await third.frame(), /Search:/);
  await third.destroy();
});

test('each view says the graph of the folder and reads it again; the overview has its own key', async () => {
  const sized = status({ folders: [folder({ index: { nodes: 12, edges: 3 } })] });
  const screen = await showTab('coverage', { 'knowledge-index': {} }, sized);
  assert.match(await screen.frame(), /12 nodes · 3 links/);
  await screen.press('shift+r');
  assert.deepEqual(screen.link.callsOf('knowledge-index'), [['p1', '/work/demo', {}]]);
  await screen.destroy();
  const busy = await showTab('search', {}, status({ folders: [folder({ job: { state: 'running', kind: 'refresh' } })] }));
  assert.match(await busy.frame(), /Refreshing…/);
  assert.equal(
    busy.hints().some((hint) => hint.label === 'refresh'),
    false,
  );
  await busy.destroy();
  const cards = await showTab('overview', answers, sized);
  assert.equal(
    cards.hints().some((hint) => hint.keys === 'shift+r'),
    false,
  );
  await cards.destroy();
});
