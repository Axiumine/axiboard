// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search, Trace and Impact.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeLink } from '../../support/fake-link';
import { select, showTab, tools } from './screen';

const FOUND = { cols: ['qn', 'label', 'file', 'lines'], rows: [['a.load', 'Function', 'src/a.ts', '3-9']], total: 1 };
const LINES = { raw_matches: { cols: ['file', 'line', 'content'], rows: [['b.txt', 4, 'TODO here']] }, total_results: 1 };
const SIDES = { function: 'a.load', callers: { cols: ['qn', 'hop'], rows: [['a.run', 1]] }, callees: { cols: ['qn'], rows: [['a.read']] }, callers_total: 1, callees_total: 1 };

const argsOf = (link: FakeLink): unknown[] => link.callsOf('knowledge-query').map((params) => params[3]);
const lastArgs = (link: FakeLink): string => JSON.stringify(argsOf(link).at(-1));

test('search by name, by meaning and in the code', async () => {
  const screen = await showTab('search', { 'knowledge-query': tools({ search_graph: FOUND, search_code: LINES }) });
  await screen.press('/', 'return', '/');
  await screen.type('load');
  await screen.press('return');
  assert.match(await screen.frame(), /1 found/);
  await screen.press('return');
  await select(screen, 'load');
  await screen.press('return');
  assert.equal(screen.place().viewId, 'knowledge.symbol');
  await screen.press('m', '/', 'return');
  assert.match(await screen.frame(), /by meaning: on/);
  await screen.press('c');
  assert.match(await screen.frame(), /Text in the source/);
  await screen.press('/', 'return');
  await select(screen, 'TODO here');
  await screen.press('return', 'c', '/', 'escape');
  assert.deepEqual(argsOf(screen.link), [
    { query: 'load', limit: 40 },
    { query: 'load', limit: 40, semantic_query: ['load'] },
    { pattern: 'load', limit: 30 },
  ]);
  await screen.destroy();
});

test('a search that fails says why', async () => {
  const screen = await showTab('search', { 'knowledge-query': { error: 'bad query' } });
  await screen.press('/');
  await screen.type('x');
  await screen.press('return');
  assert.match(await screen.frame(), /bad query/);
  await screen.destroy();
});

test('trace a function, open a caller, go on from a callee', async () => {
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: SIDES }) });
  await screen.press('t', '/', 'return', '/');
  await screen.type('load');
  await screen.press('return');
  assert.match(await screen.frame(), /Called by \(1\)/);
  await screen.press('return');
  await select(screen, 'run');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.run');
  await select(screen, 'read');
  await screen.press('t');
  assert.match(lastArgs(screen.link), /"function_name":"a\.read"/);
  await screen.destroy();
});

test('a name of more than one symbol asks which, and what to follow is picked', async () => {
  const trace = (args: { function_name?: string }) => (args.function_name === 'load' ? { status: 'ambiguous', suggestions: [{ qn: 'x.load' }] } : SIDES);
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: trace }) });
  await screen.press('m', 'escape', 'm', 'down', 'return');
  assert.match(await screen.frame(), /Follows: Data flow/);
  await screen.press('/');
  await screen.type('load');
  await screen.press('return');
  assert.match(await screen.frame(), /Which one\?/);
  await select(screen, 'load');
  await screen.press('return');
  assert.match(lastArgs(screen.link), /"function_name":"x\.load"/);
  await screen.destroy();
});

test('a trace that fails says why', async () => {
  const screen = await showTab('trace', { 'knowledge-query': { error: 'no such function' } });
  await screen.press('/');
  await screen.type('x');
  await screen.press('return');
  assert.match(await screen.frame(), /no such function/);
  await screen.destroy();
});

const changes = (args: { scope?: string }) => (args.scope === 'tests' ? { test_impact: { decision: 'subset', totals: { tests: 2, suites: 1 } } } : { changed_files: ['a.ts'], changed_total: 1, impacted: [{ qn: 'a.run', hop: 1, via_qn: 'a.load' }], impacted_total: 1 });

const impactAnswers = {
  'knowledge-query': tools({ detect_changes: changes }),
  'get-harnesses': [{ id: 'claude', label: 'Claude Code', enabled: true }],
  'get-project-tree': { projects: [{ id: 'p1', root: '/work/demo', defaultCwd: null, sessions: [] }] },
  'knowledge-prompt': { text: 'Review' },
  'launch-session': { sessionId: 's1' },
};

test('what a change reaches, and the tests to run', async () => {
  const screen = await showTab('impact', impactAnswers);
  await screen.press('r');
  await select(screen, 'a.ts');
  await screen.press('return');
  await select(screen, 'run');
  await screen.press('return');
  assert.equal(screen.place().target.focusOn?.name, 'a.run');
  await screen.press('t', 'r');
  assert.match(await screen.frame(), /Decision: subset/);
  await screen.destroy();
});

test('against a base branch, and a review by an agent', async () => {
  const screen = await showTab('impact', impactAnswers);
  await screen.press('b', 'escape', 'b', 'down', 'return', '/');
  await screen.type('main');
  await screen.press('return', 'r');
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

test('an analysis that fails says why', async () => {
  const screen = await showTab('impact', { 'knowledge-query': { error: 'not a git folder' } });
  await screen.press('r');
  assert.match(await screen.frame(), /not a git folder/);
  await screen.destroy();
});

test('a traced row with no name to go by opens nothing', async () => {
  const sides = { ...SIDES, callers: { cols: ['name', 'hop'], rows: [['nameless', 1]] } };
  const screen = await showTab('trace', { 'knowledge-query': tools({ trace_path: sides }) });
  await screen.press('/');
  await screen.type('load');
  await screen.press('return');
  await select(screen, 'nameless');
  const before = screen.place().viewId;
  await screen.press('return');
  assert.equal(screen.place().viewId, before);
  assert.equal(argsOf(screen.link).length, 1);
  await screen.destroy();
});
