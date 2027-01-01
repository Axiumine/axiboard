// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views of the desktop app and the terminal ask of codebase-memory-mcp (shared/knowledge-ask).
const test = require('node:test');
const assert = require('node:assert/strict');
const Ask = require('../shared/src/knowledge-ask.ts');

const FORM = { query: '', label: '', meaning: false, namePattern: '', filePattern: '', regex: false };
const table = (names) => ({ cols: ['qn'], rows: names.map((name) => [name]) });

test('there is something to search for when there are words or a pattern', () => {
  assert.equal(Ask.nothingToSearch({ ...FORM, query: '  ', namePattern: ' ', filePattern: ' ' }), true);
  for (const key of ['query', 'namePattern', 'filePattern']) assert.equal(Ask.nothingToSearch({ ...FORM, [key]: 'x' }), false, key);
});

test('the symbols search: its filters, meaning on the first page alone, and the offset of the next one', () => {
  const asked = { ...FORM, query: ' load ', label: 'Function', meaning: true, namePattern: ' lo* ', filePattern: ' src/** ' };
  assert.deepEqual(Ask.symbolSearchArgs(asked, null), { limit: 30, offset: 0, query: 'load', label: 'Function', name_pattern: 'lo*', file_pattern: 'src/**', semantic_query: ['load'] });
  const first = Ask.symbolPage(null, { ...table(['a.load']), semantic: table(['a.read']), next_offset: 30, has_more: true });
  assert.equal(first.kind, 'symbols');
  assert.equal(Ask.symbolSearchArgs(asked, first).offset, 30);
  assert.equal(Ask.symbolSearchArgs(asked, first).semantic_query, undefined);
  assert.deepEqual(Ask.symbolSearchArgs({ ...FORM, meaning: true }, { ...first, nextOffset: null }), { limit: 30, offset: 0 });
  const next = Ask.symbolPage(first, table(['a.save']));
  assert.deepEqual(
    next.items.map((item) => item.name),
    ['load', 'save'],
  );
  assert.deepEqual(
    next.semantic.map((item) => item.name),
    ['read'],
  );
});

test('the code search: the pattern, a regular expression or not, and the pages one after the other', () => {
  const asked = { ...FORM, query: ' a( ', regex: true, filePattern: ' *.ts ' };
  assert.deepEqual(Ask.codeSearchArgs(asked, null), { pattern: 'a(', limit: 20, result_offset: 0, context: 0, regex: true, file_pattern: '*.ts' });
  assert.deepEqual(Ask.codeSearchArgs({ ...FORM, query: 'x' }, null), { pattern: 'x', limit: 20, result_offset: 0, context: 0 });
  const answer = { ...table(['a.load']), raw_matches: { cols: ['file', 'line', 'content'], rows: [['a.txt', 1, 'x']] }, next_offset: 20 };
  const first = Ask.codePage(null, answer);
  assert.equal(Ask.codeSearchArgs(asked, first).result_offset, 20);
  assert.equal(Ask.codeSearchArgs(asked, { ...first, nextOffset: null }).result_offset, 0);
  const next = Ask.codePage(first, answer);
  assert.deepEqual([next.kind, next.items.length, next.raw.length], ['code', 2, 2]);
});

test('the dependents of a next page come after those shown', () => {
  const first = Ask.impactAfter(null, { impacted: table(['a.run']) });
  const next = Ask.impactAfter(first, { impacted: table(['a.stop']) });
  assert.deepEqual(
    next.impacted.map((item) => item.name),
    ['run', 'stop'],
  );
});

test('a trace asks for its mode and the tests only when they are not the usual ones', () => {
  const usual = { function_name: 'f', direction: 'both', depth: 3, limit: 200, risk_labels: true };
  assert.deepEqual(Ask.traceArgs('f', { mode: 'calls', tests: false, depth: 3, direction: 'both' }), usual);
  assert.deepEqual(Ask.traceArgs('f', { mode: '', tests: false, depth: 3, direction: 'both' }), usual);
  assert.deepEqual(Ask.traceArgs('f', { mode: 'data_flow', tests: true, depth: 3, direction: 'both' }), { ...usual, mode: 'data_flow', include_tests: true });
});

test('the graph of a trace starts with the callers and callees one call away', () => {
  assert.deepEqual([Ask.isOneStep({}), Ask.isOneStep({ hop: 1 }), Ask.isOneStep({ hop: 2 })], [true, true, false]);
  const near = { qn: 'a.near', hop: 1 };
  const far = { qn: 'a.far', hop: 2 };
  assert.deepEqual(Ask.traceRoot({ root: 'a.load', callers: [near, far], callees: [far] }, 'load it', 'load'), { qn: 'a.load', name: 'load it', callers: [near], callees: [] });
  assert.deepEqual(Ask.traceRoot({ root: null, callers: [], callees: [] }, '', 'a.b'), { qn: 'a.b', name: 'b', callers: [], callees: [] });
});

test('a file of a folder is named from the folder; one outside it is none', () => {
  assert.equal(Ask.withoutEndSeparators('/a/b//\\'), '/a/b');
  assert.equal(Ask.relInFolder('/work/demo/', '/work/demo/src/a.ts'), 'src/a.ts');
  assert.equal(Ask.relInFolder('C:\\demo', 'C:\\demo\\a.ts'), 'a.ts');
  assert.equal(Ask.relInFolder('/work/demo', '/work/demo'), '');
  assert.equal(Ask.relInFolder('/work/demo', 'src/a.ts'), 'src/a.ts');
  assert.equal(Ask.relInFolder('', 'src/a.ts'), 'src/a.ts');
  assert.equal(Ask.relInFolder('/work/demo', '/other/a.ts'), null);
  assert.equal(Ask.relInFolder('/work/demo', ''), null);
});

test('coverage is asked of files, and of folders that end in a slash', () => {
  assert.equal(Ask.coverageArgs('  '), null);
  assert.equal(Ask.coverageArgs(' , /\n'), null);
  assert.deepEqual(Ask.coverageArgs('a.ts, b.ts'), { paths: ['a.ts', 'b.ts'] });
  assert.deepEqual(Ask.coverageArgs('src/\nlib\\'), { scopes: ['src', 'lib'] });
  assert.equal(Ask.coverageArgs(Array.from({ length: 130 }, (_, i) => `f${i}`).join()).paths.length, 128);
});

test('a query is kept under its name, or the start of its text, over one of that name', () => {
  const saved = [{ name: 'one', query: 'MATCH (a)' }];
  assert.deepEqual(Ask.queriesWith(saved, ' one ', 'MATCH (b)'), [{ name: 'one', query: 'MATCH (b)' }]);
  const long = `  MATCH ${'x'.repeat(60)}`;
  assert.deepEqual(Ask.queriesWith(saved, ' ', long)[1], { name: long.trim().slice(0, 40), query: long });
  assert.equal(Ask.queriesWith(saved, 'n'.repeat(90), 'q')[1].name, 'n'.repeat(80));
});

test('what the views offer to pick', () => {
  assert.equal(Ask.SYMBOL_KINDS[0], '');
  assert.deepEqual(
    [Ask.TRACE_DIRECTIONS, Ask.IMPACT_FROM, Ask.IMPACT_SCOPES].map((list) => list.map(([id]) => id)),
    [
      ['both', 'inbound', 'outbound'],
      ['uncommitted', 'branch', 'since'],
      ['impact', 'files', 'tests'],
    ],
  );
});
