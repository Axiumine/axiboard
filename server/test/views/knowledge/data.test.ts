// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { impactArgs } from '@axiboard/shared/knowledge-view';
import * as Data from '../../../src/views/knowledge/data';
import { createFakeLink } from '../../support/fake-link';
import type { Answers, FakeLink } from '../../support/fake-link';

const at = { projectId: 'p1', folder: '/work/demo' };
const asked = (link: FakeLink): unknown[] => link.callsOf('knowledge-query').map((params) => [params[2], params[3]]);
/** An engine that answers the graph's methods with nothing, but for what the test says. */
const engine = (answers: Answers = {}): FakeLink => createFakeLink({ 'knowledge-query': {}, 'knowledge-modules': {}, 'knowledge-compare': {}, 'knowledge-adr': {}, ...answers });

test('the status is read as it comes, and a query goes to the folder', async () => {
  const link = engine({ 'get-knowledge-status': { ok: false, error: 'x' } });
  assert.deepEqual(await Data.readStatus(link, 'p1'), { ok: false, error: 'x' });
  await Data.query(link, at, 'get_graph_schema');
  assert.deepEqual(link.callsOf('knowledge-query'), [['p1', '/work/demo', 'get_graph_schema', {}]]);
});

test('search by name, by meaning and in the code', async () => {
  const link = engine();
  await Data.searchSymbols(link, at, { text: 'parse', meaning: false });
  await Data.searchSymbols(link, at, { text: 'parse', meaning: true });
  await Data.searchCode(link, at, 'TODO');
  assert.deepEqual(asked(link), [
    ['search_graph', { query: 'parse', limit: 40 }],
    ['search_graph', { query: 'parse', limit: 40, semantic_query: ['parse'] }],
    ['search_code', { pattern: 'TODO', limit: 30 }],
  ]);
});

test('a trace gives its two sides, or the choices when the name is not one symbol’s', async () => {
  const sides = engine();
  const traced = await Data.traceSymbol(sides, at, { name: 'load', mode: 'calls' });
  assert.ok(traced.kind === 'sides');
  assert.equal(traced.root, 'load');
  await Data.traceSymbol(sides, at, { name: 'load', mode: 'data_flow' });
  assert.match(JSON.stringify(asked(sides)[1]), /"mode":"data_flow"/);
  const many = engine({ 'knowledge-query': { status: 'ambiguous', suggestions: [{ qn: 'a.load' }] } });
  const unclear = await Data.traceSymbol(many, at, { name: 'load', mode: 'calls' });
  assert.ok(unclear.kind === 'choices');
  assert.equal(unclear.choices[0]?.name, 'load');
});

test('a symbol is its code, or the choices', async () => {
  assert.equal((await Data.readSymbol(engine(), at, 'a.load')).kind, 'snippet');
  const unclear = await Data.readSymbol(engine({ 'knowledge-query': { status: 'ambiguous', message: 'Two' } }), at, 'load');
  assert.ok(unclear.kind === 'choices');
  assert.equal(unclear.message, 'Two');
});

test('impact and the tests to run', async () => {
  const link = engine();
  assert.equal((await Data.analyse(link, at, { against: 'uncommitted', tests: false })).kind, 'impact');
  assert.equal((await Data.analyse(link, at, { against: 'since', ref: 'v1', tests: true })).kind, 'tests');
  assert.deepEqual(asked(link), [
    ['detect_changes', impactArgs({ against: 'uncommitted', ref: '', scope: 'impact' })],
    ['detect_changes', impactArgs({ against: 'since', ref: 'v1', scope: 'tests' })],
  ]);
});

test('a Cypher query, the most called functions, the architecture and the gaps', async () => {
  const table = { columns: ['qn', 'name', 'file', 'calls'], rows: [['a.f', 'f', 'src/a.ts', 3]] };
  const link = engine({ 'knowledge-query': table });
  await Data.runCypher(link, at, { query: ' MATCH (n) ', graph: 'missed' });
  assert.deepEqual(asked(link)[0], ['query_graph', { query: 'MATCH (n)', graph: 'missed', max_rows: 200 }]);
  assert.deepEqual(await Data.readHubs(link, at), [{ qn: 'a.f', name: 'f', file: 'src/a.ts', calls: 3 }]);
  await Data.readArchitecture(link, at);
  await Data.readGaps(link, at);
  assert.deepEqual(asked(link).slice(2), [
    ['get_architecture', { aspects: ['overview'] }],
    ['index_status', { verbose: true, diagnostics: 'full' }],
  ]);
});

test('the repositories inside, a comparison and the decision record', async () => {
  assert.equal(await Data.readModules(createFakeLink({}, { missing: ['knowledge-modules'] }), at), null);
  const link = engine({ 'knowledge-adr': { content: '# Decisions' } });
  assert.deepEqual((await Data.readModules(link, at))?.modules, []);
  await Data.compareFolders(link, 'p1', { base: '/a', target: '/b' });
  assert.deepEqual(link.callsOf('knowledge-compare'), [['p1', '/a', '/b', { limit: 1000 }]]);
  assert.equal(await Data.readAdr(link, at), '# Decisions');
  assert.equal(await Data.readAdr(engine(), at), '');
});
