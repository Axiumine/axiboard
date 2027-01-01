// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codePage, symbolPage } from '@axiboard/shared/knowledge-ask';
import { architectureModel, compareModel, impactModel, queryTable, schemaModel, snippetModel, testImpactModel, traceSides } from '@axiboard/shared/knowledge-model';
import type { Comparison, Impact, Snippet } from '@axiboard/shared/knowledge-model';
import { counted, moreRow, symbolRow, textRows } from '../../../src/views/knowledge/rows';
import * as Code from '../../../src/views/knowledge/sections-code';
import { itemsOf, longDetail, wrap } from '../../../src/views/knowledge/section-list';
import * as Graph from '../../../src/views/knowledge/sections-graph';
import { askDepth, askDirection, askMode, expanded, howTraced } from '../../../src/views/knowledge/trace-options';
import { fakeShell } from '../../support/shell-fake';

const symbol = { qn: 'a.load', name: 'load', label: 'Function', file: 'src/a.ts', start: 3, end: 9 };
const titles = (sections: readonly { title: string }[]): string[] => sections.map((section) => section.title);

test('a symbol row says where it is, its hop and its risk in words', () => {
  assert.deepEqual(symbolRow({ ...symbol, hop: 2, risk: 'HIGH' }, 'x', 'via run'), { id: 'x', title: 'load [Function]', detail: 'src/a.ts:3 · via run · hop 2 · risk high', qn: 'a.load' });
  assert.deepEqual(symbolRow({ qn: 'q', name: '', label: null, file: null, start: null, end: null }, 'y'), { id: 'y', title: 'q', qn: 'q' });
  assert.equal(symbolRow({ ...symbol, qn: '', start: null }, 'z').detail, 'src/a.ts');
  assert.deepEqual(textRows(['one'], 't'), [{ id: 't:0', title: 'one' }]);
  assert.deepEqual(moreRow('t'), { id: 't:more', title: 'More…', act: 'more' });
  assert.equal(counted(1, 'file'), '1 file');
  assert.equal(counted(1200, 'file'), '1,200 files');
});

test('symbols found by name, with a next page, and those close in meaning', () => {
  const found = symbolPage(null, { cols: ['qn'], rows: [['a.load']], total: 1 });
  assert.deepEqual(titles(Code.searchSections(found)), ['1 found']);
  const more = Code.searchSections({ ...found, hasMore: true, mode: 'text', semantic: [symbol] });
  assert.deepEqual(titles(more), ['1 found · text', 'Close in meaning']);
  assert.equal(more[0]?.rows.at(-1)?.act, 'more');
  assert.equal(more[0].empty, undefined);
  assert.equal(Code.searchSections({ ...found, items: [] })[0]?.empty, 'Nothing found.');
});

test('text found in the code: the symbols that hold it, then the lines outside any, and More at the end', () => {
  const raw = {
    cols: ['file', 'line', 'content'],
    rows: [
      ['b.txt', 4, '  TODO  '],
      [null, null, 'loose'],
    ],
  };
  const page = codePage(null, { total_results: 1, total_grep_matches: 2, raw_matches: raw });
  const withItems = { ...page, items: [{ ...symbol, matches: [1] }, { ...symbol, matches: [1, 2] }, symbol], hasMore: true };
  const sections = Code.searchSections(withItems);
  assert.deepEqual(titles(sections), ['1 symbol hold 2 matches', 'Outside any symbol']);
  const [head, lines] = sections;
  assert.ok(head && lines);
  assert.deepEqual(
    head.rows.map((row) => row.detail),
    ['src/a.ts:3 · 1 match', 'src/a.ts:3 · 2 matches', 'src/a.ts:3'],
  );
  assert.deepEqual(lines.rows[0], { id: 'raw:0', title: 'TODO', detail: 'b.txt:4', file: 'b.txt', line: 4 });
  assert.equal(lines.rows[1]?.file, '');
  assert.equal(lines.rows.at(-1)?.act, 'more');
  const symbols = Code.searchSections({ ...withItems, raw: [], total: 2, matches: 1 });
  assert.deepEqual(titles(symbols), ['2 symbols hold 1 match']);
  assert.equal(symbols[0]?.rows.at(-1)?.act, 'more');
  assert.equal(Code.searchSections({ ...page, raw: [] }).at(-1)?.rows[0]?.act, 'ignored');
  assert.equal(Code.searchSections({ ...page, hasMore: false }).at(-1)?.rows.length, 2);
});

test('a trace as lists and as a tree, each side the direction asks for', () => {
  const sides = traceSides({});
  assert.deepEqual(titles(Code.traceSections(sides, 'both')), ['Called by', 'Calls']);
  assert.deepEqual(titles(Code.traceSections(sides, 'inbound')), ['Called by']);
  assert.deepEqual(titles(Code.traceSections(sides, 'outbound')), ['Calls']);
  const tree = { qn: 'a.load', name: 'load', callers: [{ qn: 'a.run', risk: 'HIGH', children: [{ qn: 'a.top' }] }], callees: [] };
  const drawn = Code.treeSections(tree, 'both');
  assert.deepEqual(titles(drawn), ['Called by', 'Function', 'Calls']);
  assert.deepEqual(
    drawn[0]?.rows.map((row) => [row.title, row.detail]),
    [
      ['  run', 'risk high'],
      ['  + top', undefined],
    ],
  );
  assert.deepEqual(titles(Code.treeSections(tree, 'inbound')), ['Called by', 'Function']);
  assert.deepEqual(titles(Code.treeSections(tree, 'outbound')), ['Function', 'Calls']);
  assert.equal(Code.rawSections('{\n}')[0]?.rows.length, 2);
});

test('the choices and a symbol’s neighbours and the outline of its file', () => {
  assert.equal(Code.choiceSections([symbol])[0]?.note, undefined);
  assert.equal(Code.choiceSections([symbol], 'Two')[0]?.note, 'Two');
  const snippet: Snippet = { ...snippetModel({}), callers: 1, callees: 0, callerNames: ['a.run'], calleeNames: [] };
  const [callers, callees] = Code.neighbourSections(snippet);
  assert.deepEqual([callers?.title, callers?.rows[0]?.qn, callees?.rows.length], ['Called by 1', 'a.run', 0]);
  assert.deepEqual(Code.outlineSections(null, 'a.load'), []);
  const outline = { file: 'src/a.ts', items: [symbol, { ...symbol, qn: 'a.other', label: null, start: null }], total: 2, hasMore: false, nextOffset: null, docs: [] };
  assert.deepEqual(Code.outlineSections({ ...outline, items: [] }, 'a.load'), []);
  assert.deepEqual(
    Code.outlineSections(outline, 'a.load')[0]?.rows.map((row) => [row.title, row.detail]),
    [
      ['Function load', 'line 3 · this one'],
      ['load', ''],
    ],
  );
});

test('a symbol’s place and its code, numbered and without control characters', () => {
  const snippet: Snippet = { ...snippetModel({}), ...symbol, source: 'a\nb\u0007\n', sourceMode: 'full' };
  assert.equal(Code.snippetPlace(snippet), 'src/a.ts:3-9');
  assert.equal(Code.snippetPlace({ ...snippet, end: 3 }), 'src/a.ts:3');
  assert.equal(Code.snippetPlace({ ...snippet, file: null, start: null }), '');
  assert.deepEqual(Code.snippetLines(snippet), ['   3 a', '   4 b']);
  assert.deepEqual(Code.snippetLines({ ...snippet, start: null }), ['   1 a', '   2 b']);
  assert.deepEqual(Code.snippetLines({ ...snippet, sourceMode: 'outline' }), ['a', 'b']);
});

test('the most called functions and a query’s table', () => {
  const hubs = Code.hubSections([{ qn: 'a.f', name: 'f', file: 'a.ts', calls: 3 }]);
  assert.equal(hubs[0]?.rows[0]?.detail, 'a.ts · 3 callers');
  const view = Code.tableView(queryTable({ columns: ['a', 'b'], rows: [['x', 2]], total: 5 }));
  assert.deepEqual([view.title, view.rows[0]], ['1 of 5 rows', ['x', '2']]);
  assert.equal(Code.tableView(queryTable({ columns: ['a'], rows: [['x']], total: 1, truncated: true })).title, '1 of 1 row · cut short');
});

test('impact: the files changed, what depends on them and by which link, and More', () => {
  const none = impactModel({});
  assert.equal(Graph.impactSections(none)[1]?.note, undefined);
  const reached = { ...symbol, via: null, viaName: null, viaEdge: null };
  const impact: Impact = {
    ...none,
    base: 'main',
    changedTotal: 1,
    changedFiles: ['a.ts'],
    modules: [{ module: 'src', count: 2 }],
    impactedCursor: 'c1',
    impacted: [{ ...reached, viaName: 'run', viaEdge: 'IMPORTS' }, { ...reached, viaName: 'run', viaEdge: 'CALLS' }, { ...reached, viaName: 'run' }, reached],
  };
  const [files, depend] = Graph.impactSections(impact);
  assert.match(files?.note ?? '', /^1 file changed against main/);
  assert.equal(files?.rows[0]?.file, 'a.ts');
  assert.equal(depend?.note, 'src 2');
  assert.deepEqual(
    depend.rows.map((row) => row.detail?.split(' · ')[1]),
    ['via run (IMPORTS)', 'via run', 'via run', undefined, undefined],
  );
  assert.equal(depend.rows.at(-1)?.act, 'more');
});

test('the tests to run, with why all of them and the warnings', () => {
  const tests = testImpactModel({});
  assert.match(Graph.testSections(tests)[0]?.note ?? '', /^No decision/);
  const [run, about] = Graph.testSections({ ...tests, decision: 'subset', runAllReasons: ['a lock file', 'a config'], warnings: ['word '.repeat(30)] });
  assert.ok(run);
  assert.match(run.note ?? '', /^Decision: subset/);
  assert.equal(run.rows[0]?.title, 'Run everything because: a lock file; a config');
  assert.ok(run.rows.length > 2);
  assert.match(about?.note ?? '', /C and C\+\+/);
});

test('a comparison opens its symbols in their graph and its calls in their file; a partial one says so', () => {
  const edge = { type: 'CALLS', from: 'a', to: 'b', fromFile: 'x.ts' };
  const found: Comparison = { ...compareModel({}), addedNodes: [symbol], removedNodes: [symbol], addedEdges: [edge], removedEdges: [{ ...edge, type: null, fromFile: null }], partial: false };
  const main = { path: '/work/main', label: 'main', name: 'main-graph' };
  const feat = { path: '/work/feat', label: 'feat', name: null };
  const sections = Graph.compareSections(found, main, feat);
  assert.deepEqual(titles(sections), ['Only in feat', 'Only in main', 'Calls added', 'Calls removed']);
  assert.deepEqual([sections[0]?.rows[0]?.qn, sections[0]?.rows[0]?.folder], ['a.load', '/work/feat']);
  assert.equal(sections[1]?.rows[0]?.qn, 'main-graph.a.load');
  assert.deepEqual(sections[2]?.rows[0], { id: 'calls-added:0', title: 'a → b', detail: 'CALLS', folder: '/work/feat', file: 'x.ts' });
  assert.deepEqual(sections[3]?.rows[0], { id: 'calls-removed:0', title: 'a → b', detail: '', folder: '/work/main' });
  assert.equal(sections[0]?.note, 'main: 0 nodes · feat: 0 nodes');
  assert.match(Graph.compareSections({ ...found, partial: true }, main, feat)[0]?.note ?? '', /partial/);
});

test('the architecture, every part it has, as rows', () => {
  assert.deepEqual(Graph.architectureSections(architectureModel({})), []);
  const part = (id: string, rows: Record<string, unknown>[], columns: string[] = []) => ({ id, title: id, columns, rows });
  const model = {
    ...architectureModel({}),
    sections: [
      part(
        'languages',
        Array.from({ length: 14 }, (_, i) => ({ language: `L${i}`, files: i })),
      ),
      part('hotspots', [{ qn: 'a.load', fan_in: 7 }, { qn: 5 }]),
      part('entry_points', [{ qn: 'a.main', file: 'm.ts' }, { file: 'n.ts' }]),
      part('packages', [{ name: 'src', fan_in: 2, node_count: 3 }], ['name', 'fan_in', 'node_count']),
      part('clusters', [{ label: 'core', members: 3, top_nodes: ['a', 'b'] }]),
      part('routes', []),
      part('other', [{}]),
      part('node_labels', [{}]),
    ],
  };
  const sections = Graph.architectureSections(model);
  assert.deepEqual(titles(sections), ['languages', 'hotspots', 'entry_points', 'packages', 'clusters', 'routes', 'other']);
  const [languages, hotspots, entries, packages, clusters, routes, other] = sections;
  assert.equal(languages?.rows.length, 13);
  assert.equal(languages.rows.at(-1)?.title, '2 more');
  assert.deepEqual([hotspots?.rows[0]?.detail, hotspots?.rows[0]?.qn, hotspots?.rows[1]?.qn], ['called by 7', 'a.load', '']);
  assert.deepEqual([entries?.rows[0]?.qn, entries?.rows[1]?.file, entries?.rows[1]?.title], ['a.main', 'n.ts', 'n.ts']);
  assert.equal(packages?.rows[0]?.detail, 'called by 2 · node count 3');
  assert.equal(clusters?.rows[0]?.detail, 'members 3 · main symbols a, b');
  assert.deepEqual([routes?.empty, routes?.rows.length, routes?.meta], ['None', 0, 'HTTP routes and their handlers']);
  assert.equal(other?.meta, undefined);
});

test('what the graph holds, and its call cycles', () => {
  const schema = Graph.schemaSection(schemaModel({ node_labels: [{ label: 'Function', count: 1200 }], edge_types: [{ type: 'CALLS', count: 3 }] }));
  assert.deepEqual(
    schema.rows.map((row) => [row.title, row.detail]),
    [
      ['Function', '1,200 nodes'],
      ['CALLS', '3 links'],
    ],
  );
  const found = Graph.cycleSection(architectureModel({ cycles: [{ members: ['x.a', 'x.b'] }], cycles_total: 1 }));
  assert.deepEqual([found.meta, found.rows[0]?.title, found.rows[0]?.members], ['1 found', 'a → b ↺', ['x.a', 'x.b']]);
  assert.equal(Graph.cycleSection(architectureModel({})).meta, '');
});

test('sections as one list: titles, sentences, rows, and what an empty one says', () => {
  const long = { id: 'b', title: 'Long', detail: 'x'.repeat(80) };
  const items = itemsOf([
    { id: 's', title: 'Some', meta: '2', note: 'A sentence.', rows: [{ id: 'a', title: 'Sh\u001b[31mort', detail: 'one' }, long], empty: 'none' },
    { id: 'e', title: 'Empty', rows: [], empty: 'Nothing' },
    { id: 'n', title: 'Bare', rows: [] },
  ]);
  assert.deepEqual(
    items.map((item) => item.title),
    ['Some (2)', 'A sentence.', 'Short', 'Long', 'Empty', 'Nothing', 'Bare'],
  );
  assert.deepEqual([items[2]?.detail, items[3]?.detail], ['one', undefined]);
  assert.equal(longDetail(long), 'x'.repeat(80));
  assert.equal(longDetail({ id: 'c', title: 'No detail' }), '');
  assert.deepEqual(wrap('aa bb cc', 5), ['aa bb', 'cc']);
  assert.deepEqual(wrap('a-very-long-word', 5), ['a-very-long-word']);
});

test('what to follow, which way and how far are asked; nothing changes when left', async () => {
  const asked = { name: 'load', label: '', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph' as const };
  const left = fakeShell().dialogs;
  assert.deepEqual([await askMode(left, asked), await askDirection(left, asked), await askDepth(left, asked)], [{}, {}, {}]);
  const picked = fakeShell({}, ['data_flow', 'inbound', '40', 'no number']).dialogs;
  assert.deepEqual(await askMode(picked, asked), { mode: 'data_flow' });
  assert.deepEqual(await askDirection(picked, asked), { direction: 'inbound' });
  assert.deepEqual([await askDepth(picked, asked), await askDepth(picked, asked)], [{ depth: 10 }, { depth: 3 }]);
  assert.equal(howTraced(asked), 'Follows: Calls · Both ways · graph');
  assert.equal(howTraced({ ...asked, show: 'list', tests: true }), 'Follows: Calls · Both ways · lists, 3 steps · with the tests');
});

test('a node of the graph is opened while there is a graph and one symbol', () => {
  const tree = { qn: 'a.load', callers: [{ qn: 'a.run' }], callees: [] };
  const found = { kind: 'found' as const, sides: traceSides({}), tree, raw: null };
  const next = [{ ...symbol, qn: 'a.top' }];
  const grown = expanded(found, found, 'c/a.run', next);
  assert.ok(grown.kind === 'found');
  assert.equal(grown.tree?.callers?.[0]?.children?.length, 1);
  assert.equal(expanded(found, found, 'c/a.run', null), found);
  const listed = { ...found, tree: null };
  assert.equal(expanded(listed, found, 'c/a.run', next), listed);
  const choices = { kind: 'choices' as const, message: '', choices: [] };
  assert.equal(expanded(choices, found, 'c/a.run', next), choices);
  assert.equal(expanded(found, choices, 'c/a.run', next), found);
  // A step asked of another trace is not grafted onto this one, though its node has the same place.
  assert.equal(expanded(found, { ...found, sides: traceSides({}) }, 'c/a.run', next), found);
});
