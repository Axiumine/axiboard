// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Data from '../../../src/views/knowledge/data';
import { createFakeLink } from '../../support/fake-link';
import type { Answers, FakeLink } from '../../support/fake-link';
import { tools } from './screen';

const at = { projectId: 'p1', folder: '/work/demo' };
const asked = (link: FakeLink): unknown[] => link.callsOf('knowledge-query').map((params) => [params[2], params[3]]);
/** An engine that answers the graph's methods with nothing, but for what the test says. */
const engine = (answers: Answers = {}): FakeLink => createFakeLink({ 'knowledge-query': {}, 'knowledge-modules': {}, 'knowledge-compare': {}, 'knowledge-adr': {}, ...answers });
const form: Data.Asked = { kind: 'symbols', query: 'parse', label: '', meaning: false, namePattern: '', filePattern: '', regex: false };
const TRACE: Data.TraceAsked = { name: 'load', label: '', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph' };
const SIDES = { function: 'a.load', callers: { cols: ['qn', 'hop'], rows: [['a.run', 1]] }, callees: { cols: ['qn', 'hop'], rows: [['a.read', 2]] } };

test('the status is read as it comes, and a query goes to the folder', async () => {
  const link = engine({ 'get-knowledge-status': { ok: false, error: 'x' } });
  assert.deepEqual(await Data.readStatus(link, 'p1'), { ok: false, error: 'x' });
  await Data.query(link, at, 'get_graph_schema');
  assert.deepEqual(link.callsOf('knowledge-query'), [['p1', '/work/demo', 'get_graph_schema', {}]]);
});

test('a search asks for the first page, and then for the one after it', async () => {
  const link = engine({ 'knowledge-query': { next_offset: 30, has_more: true } });
  const symbols = await Data.search(link, at, form, null);
  await Data.search(link, at, form, symbols);
  const code = await Data.search(link, at, { ...form, kind: 'code' }, symbols);
  await Data.search(link, at, { ...form, kind: 'code' }, code);
  await Data.search(link, at, form, code);
  assert.deepEqual(
    asked(link).map((call) => /"(?:offset|result_offset)":(\d+)/.exec(JSON.stringify(call))?.[1]),
    ['0', '30', '0', '30', '0'],
  );
});

test('a trace gives its graph or its lists, or the choices when the name is not one symbol’s', async () => {
  const link = engine({ 'knowledge-query': SIDES });
  const graph = await Data.traceSymbol(link, at, TRACE);
  assert.ok(graph.kind === 'found');
  assert.equal(graph.tree?.callers?.length, 1);
  assert.equal(graph.tree.callees?.length, 0);
  assert.equal(graph.raw, null);
  const list = await Data.traceSymbol(link, at, { ...TRACE, show: 'list', depth: 40, mode: 'data_flow' });
  assert.ok(list.kind === 'found' && list.tree === null);
  await Data.traceSymbol(link, at, { ...TRACE, show: 'list', depth: -1 });
  assert.match(JSON.stringify(asked(link)), /"depth":1.*"depth":10.*"mode":"data_flow".*"depth":1/);
  const none = await Data.traceSymbol(engine({ 'knowledge-query': { note: 'nothing' } }), at, TRACE);
  assert.ok(none.kind === 'found');
  assert.match(String(none.raw), /"note": "nothing"/);
  const many = engine({ 'knowledge-query': { status: 'ambiguous', message: 'Two', suggestions: [{ qn: 'a.load' }] } });
  const unclear = await Data.traceSymbol(many, at, TRACE);
  assert.ok(unclear.kind === 'choices');
  assert.equal(unclear.choices[0]?.name, 'load');
  assert.equal(await Data.traceStep(many, at, TRACE, { qn: 'a.run', side: 'callers' }), null);
});

test('the next step of a node is asked on its side', async () => {
  const link = engine({ 'knowledge-query': SIDES });
  const callers = await Data.traceStep(link, at, TRACE, { qn: 'a.run', side: 'callers' });
  assert.deepEqual(
    callers?.map((one) => one.name),
    ['run'],
  );
  assert.deepEqual(await Data.traceStep(link, at, TRACE, { qn: 'a.read', side: 'callees' }), []);
  assert.match(JSON.stringify(asked(link)), /"direction":"inbound".*"direction":"outbound"/);
});

test('a symbol is its code with the outline of its file, or the choices', async () => {
  const snippet = { qualified_name: 'a.load', file_path: 'src/a.ts' };
  const link = engine({ 'knowledge-query': tools({ get_code_snippet: snippet, get_file_outline: { cols: ['qn'], rows: [['a.load']], total: 1 } }) });
  const read = await Data.readSymbol(link, at, 'a.load');
  assert.ok(read.kind === 'snippet');
  assert.equal(read.outline?.total, 1);
  assert.match(JSON.stringify(asked(link)), /"file_path":"src\/a\.ts","limit":200/);
  const outside = await Data.readSymbol(engine(), at, 'a.load');
  assert.ok(outside.kind === 'snippet' && outside.outline === null);
  const failing = engine({
    'knowledge-query': tools({
      get_code_snippet: snippet,
      get_file_outline: () => {
        throw new Error('no outline');
      },
    }),
  });
  const alone = await Data.readSymbol(failing, at, 'a.load');
  assert.ok(alone.kind === 'snippet' && alone.outline === null);
  const unclear = await Data.readSymbol(engine({ 'knowledge-query': { status: 'ambiguous', message: 'Two' } }), at, 'load');
  assert.ok(unclear.kind === 'choices');
  assert.equal(unclear.message, 'Two');
});

test('impact, its next page, and the tests to run', async () => {
  const page = { impacted: { cols: ['qn'], rows: [['a.run']] }, impacted_has_more: true, impacted_next_cursor: 'c1' };
  const link = engine({ 'knowledge-query': page });
  const impact = { against: 'uncommitted', ref: '', scope: 'impact', depth: 2, fixpoint: false };
  const first = await Data.analyse(link, at, impact, null);
  assert.ok(first.kind === 'impact');
  const next = await Data.analyse(link, at, { ...impact, fixpoint: true }, first.impact);
  assert.ok(next.kind === 'impact');
  assert.equal(next.impact.impacted.length, 2);
  assert.equal((await Data.analyse(link, at, { ...impact, scope: 'tests', against: 'since', ref: 'v1' }, null)).kind, 'tests');
  assert.match(JSON.stringify(asked(link)), /"fixpoint":true.*"impact_cursor":"c1".*"since":"v1"/);
});

test('a Cypher query, the most called functions, the overview, the cycles and the gaps', async () => {
  const table = { columns: ['qn', 'name', 'file', 'calls'], rows: [['a.f', 'f', 'src/a.ts', 3]] };
  const link = engine({ 'knowledge-query': table });
  await Data.runCypher(link, at, { query: ' MATCH (n) ', graph: 'missed' });
  await Data.runCypher(link, at, { query: 'MATCH (n)', graph: 'code', offset: 200 });
  assert.deepEqual(asked(link)[0], ['query_graph', { query: 'MATCH (n)', graph: 'missed', max_rows: 200, offset: 0 }]);
  assert.deepEqual(await Data.readHubs(link, at), [{ qn: 'a.f', name: 'f', file: 'src/a.ts', calls: 3 }]);
  await Data.readOverview(link, at);
  await Data.readCycles(link, at);
  await Data.readGaps(link, at);
  assert.deepEqual(asked(link).slice(3), [
    ['get_architecture', { aspects: ['overview'] }],
    ['get_graph_schema', { limit: 100 }],
    ['get_architecture', { aspects: ['cycles'] }],
    ['index_status', { verbose: true, diagnostics: 'full' }],
  ]);
});

test('the paths asked about, when some were written', async () => {
  const link = engine({ 'knowledge-query': { paths: [{ path: 'a.ts' }] } });
  assert.equal(await Data.checkPaths(link, at, ' '), null);
  assert.equal((await Data.checkPaths(link, at, 'a.ts, src/'))?.paths.length, 1);
  assert.deepEqual(asked(link), [['check_index_coverage', { paths: ['a.ts'], scopes: ['src'] }]]);
});

test('the repositories inside, a comparison and the decision record', async () => {
  assert.equal(await Data.readModules(createFakeLink({}, { missing: ['knowledge-modules'] }), at), null);
  const link = engine({ 'knowledge-adr': { content: '# Decisions' } });
  const inside = await Data.readModules(link, at);
  assert.deepEqual(inside && 'modules' in inside ? inside.modules.modules : null, []);
  assert.deepEqual(await Data.readModules(engine({ 'knowledge-modules': { error: 'no folder' } }), at), { error: 'no folder' });
  await Data.compareFolders(link, 'p1', { base: '/a', target: '/b' });
  assert.deepEqual(link.callsOf('knowledge-compare'), [['p1', '/a', '/b', { limit: 1000 }]]);
  assert.equal(await Data.readAdr(link, at), '# Decisions');
  assert.equal(await Data.readAdr(engine(), at), '');
});
