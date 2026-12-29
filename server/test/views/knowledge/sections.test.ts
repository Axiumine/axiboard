// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureModel, codeResults, compareModel, impactModel, queryTable, searchResults, snippetModel, testImpactModel, traceSides } from '@axiboard/shared/knowledge-model';
import type { Comparison, Impact, Snippet } from '@axiboard/shared/knowledge-model';
import { counted, symbolRow, textRows } from '../../../src/views/knowledge/rows';
import * as Code from '../../../src/views/knowledge/sections-code';
import { itemsOf, longDetail, wrap } from '../../../src/views/knowledge/section-list';
import * as Graph from '../../../src/views/knowledge/sections-graph';

const symbol = { qn: 'a.load', name: 'load', label: 'Function', file: 'src/a.ts', start: 3, end: 9 };

test('a symbol row says where it is, its hop and its risk in words', () => {
  assert.deepEqual(symbolRow({ ...symbol, hop: 2, risk: 'HIGH' }, 'x', 'via run'), { id: 'x', title: 'load [Function]', detail: 'src/a.ts:3 · via run · hop 2 · risk high', qn: 'a.load' });
  assert.deepEqual(symbolRow({ qn: 'q', name: '', label: null, file: null, start: null, end: null }, 'y'), { id: 'y', title: 'q', qn: 'q' });
  assert.equal(symbolRow({ ...symbol, qn: '', start: null }, 'z').detail, 'src/a.ts');
  assert.deepEqual(textRows(['one'], 't'), [{ id: 't:0', title: 'one' }]);
  assert.equal(counted(1, 'file'), '1 file');
  assert.equal(counted(1200, 'file'), '1,200 files');
});

test('search results in symbols and in code', () => {
  const found = searchResults({ cols: ['qn'], rows: [['a.load']], total: 1 });
  assert.equal(Code.symbolSearchSections(found).length, 1);
  assert.equal(Code.symbolSearchSections({ ...found, semantic: [symbol] })[1]?.title, 'Close in meaning');
  const code = codeResults({});
  const sections = Code.codeSearchSections({ ...code, items: [symbol], raw: [{ file: 'b.txt', line: 4, content: '  TODO  ' }], total: 2 });
  assert.deepEqual(
    sections[0]?.rows.map((r) => r.title),
    ['load [Function]', 'TODO'],
  );
});

test('a trace, the choices and a symbol’s neighbours', () => {
  assert.deepEqual(
    Code.traceSections(traceSides({})).map((s) => s.title),
    ['Called by', 'Calls'],
  );
  assert.equal(Code.choiceSections([symbol])[0]?.note, undefined);
  assert.equal(Code.choiceSections([symbol], 'Two')[0]?.note, 'Two');
  const snippet: Snippet = { ...snippetModel({}), callers: 1, callees: 0, callerNames: ['a.run'], calleeNames: [] };
  const [callers, callees] = Code.neighbourSections(snippet);
  assert.deepEqual([callers?.title, callers?.rows[0]?.qn, callees?.rows.length], ['Called by 1', 'a.run', 0]);
});

test('a symbol’s place and its code, numbered', () => {
  const snippet: Snippet = { ...snippetModel({}), ...symbol, source: 'a\nb\n', sourceMode: 'full' };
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
  assert.equal(view.title, '1 of 5 rows');
  assert.equal(Code.tableLines(view)[0]?.rows[0]?.title, 'x · 2');
});

test('impact and the tests to run', () => {
  const none = impactModel({});
  assert.equal(Graph.impactSections(none)[1]?.note, undefined);
  const impact: Impact = {
    ...none,
    base: 'main',
    changedTotal: 1,
    changedFiles: ['a.ts'],
    modules: [{ module: 'src', count: 2 }],
    impacted: [
      { ...symbol, via: null, viaName: 'run', viaEdge: null },
      { ...symbol, via: null, viaName: null, viaEdge: null },
    ],
  };
  const [files, depend] = Graph.impactSections(impact);
  assert.match(files?.note ?? '', /^1 files changed against main/);
  assert.equal(depend?.note, 'src 2');
  assert.match(depend.rows[0]?.detail ?? '', /via run/);
  const tests = testImpactModel({});
  assert.match(Graph.testSections(tests)[0]?.note ?? '', /^No decision/);
  assert.match(Graph.testSections({ ...tests, decision: 'subset' })[0]?.note ?? '', /^Decision: subset/);
});

test('a comparison, and a partial one says so', () => {
  const found: Comparison = { ...compareModel({}), addedNodes: [symbol], addedEdges: [{ type: 'CALLS', from: 'a', to: 'b', fromFile: null }], partial: false };
  const sections = Graph.compareSections(found, { base: 'main', target: 'feat' });
  assert.deepEqual(
    sections.map((s) => s.title),
    ['Only in feat', 'Only in main', 'Calls added', 'Calls removed'],
  );
  assert.equal(sections[2]?.rows[0]?.title, 'a → b');
  assert.match(Graph.compareSections({ ...found, partial: true }, { base: 'a', target: 'b' })[0]?.note ?? '', /^Partial/);
});

test('the architecture, only the parts it has', () => {
  assert.deepEqual(Graph.architectureSections(architectureModel({})), []);
  const model = {
    ...architectureModel({}),
    sections: [
      { id: 'languages', title: 'Languages', columns: [], rows: [{ language: 'TypeScript', files: 4 }] },
      { id: 'hotspots', title: 'Hotspots', columns: [], rows: [{ qn: 'a.load', fan_in: 7 }] },
      { id: 'entry_points', title: 'Entry points', columns: [], rows: [{ qn: 'a.main', file: 'm.ts' }, { qn: 'a.other' }] },
      { id: 'packages', title: 'Packages', columns: [], rows: [{ name: 'src' }] },
    ],
  };
  const sections = Graph.architectureSections(model);
  assert.equal(sections.length, 4);
  assert.equal(sections[1]?.rows[0]?.detail, '7 callers');
  assert.equal(sections[2]?.rows[1]?.detail, undefined);
  assert.equal(sections[3]?.rows[0]?.detail, '0');
});

test('sections as one list: titles, sentences, rows, and what an empty one says', () => {
  const long = { id: 'b', title: 'Long', detail: 'x'.repeat(80) };
  const items = itemsOf([
    { id: 's', title: 'Some', meta: '2', note: 'A sentence.', rows: [{ id: 'a', title: 'Short', detail: 'one' }, long], empty: 'none' },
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
