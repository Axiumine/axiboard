// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search, Trace and Impact, and what other views ask them to show.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { VIEWS } from '../../../src/views/knowledge/index';
import { select, show, showTab, status, tools, viewOf } from './screen';

const FOUND = { cols: ['qn', 'label', 'file', 'lines'], rows: [['a.load', 'Function', 'src/a.ts', '3-9']], total: 1 };
const LINES = { raw_matches: { cols: ['file', 'line', 'content'], rows: [['b.txt', 4, 'TODO here']] }, total_results: 1 };
const SIDES = { function: 'a.load', callers: { cols: ['qn', 'hop'], rows: [['a.run', 1]] }, callees: { cols: ['qn'], rows: [['a.read']] }, callers_total: 1, callees_total: 1 };

const argsOf = (link: FakeLink): unknown[] => link.callsOf('knowledge-query').map((params) => params[3]);
const lastArgs = (link: FakeLink): string => JSON.stringify(argsOf(link).at(-1));
const written = async (screen: Awaited<ReturnType<typeof showTab>>, key: string, text: string): Promise<void> => {
  await screen.press(key);
  await screen.type(text);
  await screen.press('return');
};

test('search by name and meaning, filtered by kind, name and file, then the same in the code', async () => {
  const screen = await showTab('search', { 'knowledge-query': tools({ search_graph: FOUND, search_code: LINES }) });
  assert.match(await screen.frame(), /Search the graph by name or words/);
  await screen.press('/', 'return');
  await written(screen, '/', 'load');
  assert.match(await screen.frame(), /1 found/);
  await screen.press('m', 'y', 'escape', 'y');
  await screen.type('Function');
  await screen.press('return', 'r');
  assert.match(await screen.frame(), /kind: Function · by meaning: on/);
  await written(screen, 'n', 'lo');
  await written(screen, 'e', 'src/**');
  assert.deepEqual(argsOf(screen.link).at(-1), { limit: 30, offset: 0, query: 'load', label: 'Function', name_pattern: 'lo', file_pattern: 'src/**', semantic_query: ['load'] });
  await select(screen, 'load');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'knowledge.symbol', target: { projectId: 'p1', folder: '/work/demo', focusOn: { name: 'a.load' } } });
  await screen.press('c', 'y', 'm', 'x', 'r');
  assert.match(await screen.frame(), /Text in the source · regular expression: on/);
  assert.deepEqual(argsOf(screen.link).at(-1), { pattern: 'load', limit: 20, result_offset: 0, context: 0, regex: true, file_pattern: 'src/**' });
  await select(screen, 'TODO here');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/demo', focusOn: { path: 'b.txt', line: '4' } } });
  await screen.press('/', 'escape');
  await screen.destroy();
});

test('a search leaves the cursor on the first result, not on the count over it', async () => {
  const screen = await showTab('search', { 'knowledge-query': tools({ search_graph: FOUND }) });
  await written(screen, '/', 'load');
  assert.match(await screen.frame(), /1 found[\s\S]*› +load/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'knowledge.symbol');
  await screen.destroy();
});

test('More asks for the next page, and what was found is there when the view is drawn again', async () => {
  const pages = (args: { offset?: number }) => (args.offset ? { ...FOUND, rows: [['a.save', 'Function', 'src/a.ts', 12]] } : { ...FOUND, has_more: true, next_offset: 30 });
  const screen = await showTab('search', { 'knowledge-query': tools({ search_graph: pages }) });
  await written(screen, '/', 'a');
  await select(screen, 'More');
  await screen.press('return');
  assert.match(lastArgs(screen.link), /"offset":30/);
  await select(screen, 'save');
  await screen.destroy();
  // Drawn again, as after a page opened from it: what was found is there, until the search is of the code.
  const again = await renderView(viewOf(VIEWS, 'knowledge.graph'), { projectId: 'p1', focusOn: { tab: 'search' } }, screen.link, { width: 120, height: 45 });
  assert.match(await again.frame(), /save/);
  await again.press('c');
  assert.doesNotMatch(await again.frame(), /save/);
  await again.destroy();
});

test('nothing found in the code offers the ignored files in Files, with the same search', async () => {
  const screen = await showTab('search', { 'knowledge-query': tools({ search_code: {} }) });
  await screen.press('c');
  await written(screen, 'e', 'config/*');
  await written(screen, '/', 'SECRET');
  await select(screen, 'Search the ignored files');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'search.text', target: { projectId: 'p1', folder: '/work/demo', focusOn: { ignored: '1', query: 'SECRET', include: 'config/*', regex: '' } } });
  await screen.destroy();
});

test('a search that fails says why', async () => {
  const screen = await showTab('search', { 'knowledge-query': { error: 'bad query' } });
  await written(screen, '/', 'x');
  assert.match(await screen.frame(), /bad query/);
  await screen.destroy();
});

test('the symbols of a file, asked from Files, are searched at once', async () => {
  const screen = await show('knowledge.graph', { projectId: 'p1', focusOn: { tab: 'search', files: 'src/a.ts' } }, { 'get-knowledge-status': status(), 'knowledge-query': tools({ search_graph: FOUND }) });
  assert.match(await screen.frame(), /1 found/);
  assert.deepEqual(argsOf(screen.link), [{ limit: 30, offset: 0, file_pattern: 'src/a.ts' }]);
  await screen.destroy();
  const bare = await show('knowledge.graph', { projectId: 'p1', focusOn: { tab: 'search' } }, { 'get-knowledge-status': status() });
  assert.match(await bare.frame(), /Search the graph by name or words/);
  assert.equal(argsOf(bare.link).length, 0);
  await bare.destroy();
});

const deeper = (args: { function_name?: string }) => (args.function_name === 'a.run' ? { function: 'a.run', callers: { cols: ['qn', 'hop'], rows: [['a.top', 1]] } } : SIDES);

test('a trace draws a graph whose nodes open one step at a time', async () => {
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: deeper }) });
  assert.match(await screen.frame(), /Trace a function/);
  await screen.press('t', 'o', 'n', '/', 'return');
  await written(screen, '/', 'load');
  assert.match(await screen.frame(), /Follows: Calls · Both ways · graph/);
  assert.match(lastArgs(screen.link), /"depth":1/);
  await select(screen, '+ run');
  await screen.press('return');
  assert.match(await screen.frame(), /\+ top/);
  assert.match(lastArgs(screen.link), /"direction":"inbound"/);
  await select(screen, 'run');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.run');
  await select(screen, '+ read');
  await screen.press('o');
  assert.equal(screen.place().target.focusOn?.name, 'a.read');
  await screen.press('t');
  assert.match(lastArgs(screen.link), /"function_name":"a\.read"/);
  await screen.destroy();
});

test('the lists of a trace: how far, which way, what to follow and the tests', async () => {
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: SIDES }) });
  await screen.press('s');
  assert.equal(argsOf(screen.link).length, 0);
  await written(screen, '/', 'load');
  assert.match(await screen.frame(), /Called by \(1\)/);
  await screen.press('n');
  await screen.type('5');
  await screen.press('return', 'd', 'down', 'return', 'm', 'down', 'return', 'x', 'r');
  assert.match(lastArgs(screen.link), /"direction":"inbound","depth":10,.*"mode":"data_flow","include_tests":true/);
  assert.doesNotMatch(await screen.frame(), /Calls \(1\)/);
  await select(screen, 'run');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.run');
  await screen.press('s');
  assert.match(await screen.frame(), /· graph · with the tests/);
  await screen.destroy();
});

test('a name of more than one symbol asks which, and a mode with no calls shows what came', async () => {
  const trace = (args: { function_name?: string }) => (args.function_name === 'load' ? { status: 'ambiguous', message: 'Two of them', suggestions: [{ qn: 'x.load' }, { name: 'nameless' }] } : { note: 'no calls' });
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: trace }) });
  await written(screen, '/', 'load');
  assert.match(await screen.frame(), /Two of them/);
  await select(screen, 'nameless');
  await screen.press('return');
  assert.equal(argsOf(screen.link).length, 1);
  await screen.press('up', 'return');
  assert.match(lastArgs(screen.link), /"function_name":"x\.load"/);
  assert.match(await screen.frame(), /No calls in this mode/);
  await screen.destroy();
});

test('a trace asked from a symbol runs at once, and one that fails says why', async () => {
  const screen = await show('knowledge.graph', { projectId: 'p1', focusOn: { tab: 'trace', name: 'a.load', label: 'load' } }, { 'get-knowledge-status': status(), 'knowledge-query': { error: 'no such function' } });
  assert.match(await screen.frame(), /no such function/);
  await screen.destroy();
  const bare = await show('knowledge.graph', { projectId: 'p1', focusOn: { tab: 'trace' } }, { 'get-knowledge-status': status() });
  assert.match(await bare.frame(), /Trace a function/);
  await bare.destroy();
});

const traces = (answer: unknown) => {
  const link = createFakeLink({ 'get-knowledge-status': status(), 'list-folders': { path: '/home/u', folders: [] } }, { computer: { 'list-project-directory': { ok: true, entries: [] }, 'knowledge-import-traces-file': answer } });
  return renderView(viewOf(VIEWS, 'knowledge.graph'), { projectId: 'p1', focusOn: { tab: 'trace' } }, link, { width: 120, height: 45 }).then((screen) => ({ ...screen, link }));
};

test('runtime traces are imported from a file picked, and what was recorded is said', async () => {
  const screen = await traces({ ok: true, label: 'run', sent: 1, skipped: 2 });
  await screen.press('i', 'escape', 'i');
  await screen.type('/work/traces.json');
  await screen.press('return');
  assert.match(await screen.frame(), /Recorded 1 call path as "run" \(2 left out/);
  assert.deepEqual(screen.link.callsOf('knowledge-import-traces-file'), [['/work/traces.json', 'p1', '/work/demo', null]]);
  await screen.destroy();
  const refused = await traces({ error: 'The traces file is not JSON' });
  await refused.press('i');
  await refused.type('/work/traces.txt');
  await refused.press('return');
  assert.match(await refused.frame(), /not JSON/);
  await refused.destroy();
});

const changes = (args: { scope?: string; impact_cursor?: string }) => {
  if (args.scope === 'tests') return { test_impact: { decision: 'subset', totals: { tests: 2, suites: 1 } } };
  if (args.impact_cursor) return { impacted: [{ qn: 'a.stop', hop: 2 }], impacted_total: 2 };
  return { changed_files: ['a.ts'], changed_total: 1, impacted: [{ qn: 'a.run', hop: 1, via_qn: 'a.load' }], impacted_total: 2, impacted_has_more: true, impacted_next_cursor: 'c1' };
};

const impactAnswers = {
  'knowledge-query': tools({ detect_changes: changes }),
  'get-harnesses': [{ id: 'claude', label: 'Claude Code', enabled: true }],
  'get-project-tree': { projects: [{ id: 'p1', root: '/work/demo', defaultCwd: null, sessions: [] }] },
  'knowledge-prompt': { text: 'Review' },
  'launch-session': { sessionId: 's1' },
};

test('what a change reaches, its next page, and the tests to run', async () => {
  const screen = await showTab('impact', impactAnswers);
  assert.match(await screen.frame(), /See what a change touches/);
  await screen.press('/', 'r');
  await select(screen, 'a.ts');
  await screen.press('return');
  assert.deepEqual(screen.place().target.focusOn, { path: 'a.ts' });
  await select(screen, 'More');
  await screen.press('return');
  await select(screen, 'stop');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.stop');
  await screen.press('e', 'n', 'escape', 'n');
  await screen.type('5');
  await screen.press('return', 'r');
  assert.match(lastArgs(screen.link), /"depth":8,.*"fixpoint":true/);
  assert.match(await screen.frame(), /8 steps · to the end/);
  await screen.press('n');
  await screen.type('x');
  await screen.press('return');
  assert.match(await screen.frame(), /· 2 steps/);
  await screen.press('s', 'escape', 's', 'down', 'down', 'return');
  assert.match(await screen.frame(), /Decision: subset/);
  await screen.destroy();
});

test('against a base branch, and a review by an agent', async () => {
  const screen = await showTab('impact', impactAnswers);
  await screen.press('b', 'escape', 'b', 'down', 'return');
  await written(screen, '/', 'main');
  assert.match(lastArgs(screen.link), /"base_branch":"main"/);
  await screen.press('a', 'return', 'return', 'return');
  await screen.press('a', 'escape', 'a', 'return', 'escape');
  assert.deepEqual(screen.link.callsOf('knowledge-prompt'), [['p1', '/work/demo', 'review_change_impact', { change: 'main', base_branch: 'main' }]]);
  await screen.destroy();
});

test('a review says what changed: the uncommitted work, or this branch', async () => {
  const screen = await showTab('impact', impactAnswers);
  await screen.press('a', 'return', 'return', 'return');
  await screen.press('b', 'down', 'down', 'return', 'a', 'return', 'return', 'return');
  assert.deepEqual(
    screen.link.callsOf('knowledge-prompt').map((params) => params[3]),
    [
      { change: 'the uncommitted changes', base_branch: '' },
      { change: 'this branch', base_branch: '' },
    ],
  );
  await screen.destroy();
});

test('an impact asked from Git or a worktree is analysed at once, and once', async () => {
  const link = createFakeLink({ 'get-knowledge-status': status(), ...impactAnswers });
  const view = viewOf(VIEWS, 'knowledge.graph');
  const target = { projectId: 'p1', folder: '/work/demo', focusOn: { tab: 'impact', against: 'since', ref: 'abc123' } };
  const screen = await renderView(view, target, link, { width: 120, height: 45 });
  assert.match(await screen.frame(), /Compare with: Since a commit or tag/);
  await screen.destroy();
  const again = await renderView(view, target, link, { width: 120, height: 45 });
  assert.match(await again.frame(), /a\.ts/);
  await again.destroy();
  const plain = await renderView(view, { projectId: 'p1', focusOn: { tab: 'impact' } }, link, { width: 120, height: 45 });
  await plain.frame();
  await plain.destroy();
  // Drawn again, and opened with no change named: nothing is asked again.
  assert.deepEqual(
    argsOf(link).map((args) => JSON.stringify(args).includes('"since":"abc123"')),
    [true],
  );
});

test('an analysis that fails says why', async () => {
  const screen = await showTab('impact', { 'knowledge-query': { error: 'not a git folder' } });
  await screen.press('r');
  assert.match(await screen.frame(), /not a git folder/);
  await screen.destroy();
});

test('More and the ignored files are asked as the page was, not as the form was changed since', async () => {
  const pages = (args: { offset?: number }) => (args.offset ? { ...FOUND, rows: [['a.save', 'Function', 'src/a.ts', 12]] } : { ...FOUND, has_more: true, next_offset: 30 });
  const screen = await showTab('search', { 'knowledge-query': tools({ search_graph: pages, search_code: {} }) });
  await written(screen, '/', 'load');
  await screen.press('y');
  await screen.type('Function');
  await screen.press('return', 'm');
  await select(screen, 'More');
  await screen.press('return');
  assert.deepEqual(argsOf(screen.link).at(-1), { limit: 30, offset: 30, query: 'load' });
  await screen.press('c', 'x');
  await select(screen, 'Search the ignored files');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.['regex'], '');
  await screen.destroy();
});

test('the next page of an impact is asked with the form of the first', async () => {
  const screen = await showTab('impact', impactAnswers);
  await screen.press('r', 'e', 'n');
  await screen.type('7');
  await screen.press('return');
  await select(screen, 'More');
  await screen.press('return');
  assert.match(lastArgs(screen.link), /"depth":2,.*"impact_cursor":"c1"/);
  assert.doesNotMatch(lastArgs(screen.link), /fixpoint/);
  await screen.destroy();
});

test('a folder the project does not have is asked nothing, and no other one in its place', async () => {
  const link = createFakeLink({ 'get-knowledge-status': status(), ...impactAnswers });
  const target = { projectId: 'p1', folder: '/work/elsewhere', focusOn: { tab: 'impact', against: 'uncommitted' } };
  const screen = await renderView(viewOf(VIEWS, 'knowledge.graph'), target, link, { width: 120, height: 45 });
  assert.match(await screen.frame(), /elsewhere is not a folder of this project: nothing was asked of its graph/);
  assert.equal(argsOf(link).length, 0);
  await screen.destroy();
});

test('what was opened from another view is still the tab when the view is reached by the side bar', async () => {
  const link = createFakeLink({ 'get-knowledge-status': status(), ...impactAnswers });
  const view = viewOf(VIEWS, 'knowledge.graph');
  const opened = await renderView(view, { projectId: 'p1', folder: '/work/demo', focusOn: { tab: 'impact', against: 'uncommitted' } }, link, { width: 120, height: 45 });
  assert.match(await opened.frame(), /a\.ts/);
  await opened.destroy();
  const back = await renderView(view, { projectId: 'p1' }, link, { width: 120, height: 45 });
  assert.match(await back.frame(), /Compare with: Uncommitted changes/);
  assert.equal(argsOf(link).length, 1);
  await back.destroy();
});
