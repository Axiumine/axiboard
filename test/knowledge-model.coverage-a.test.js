// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's reading of CBM tables, symbols, searches and traces, from the TypeScript
// source loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const KM = require('../shared/src/knowledge-model.ts');

test('the lists the tab offers', () => {
  assert.deepEqual(
    KM.VIEWS.map((v) => v.id),
    ['overview', 'search', 'trace', 'impact', 'query', 'adr', 'coverage', 'compare', 'lens', 'settings'],
  );
  assert.deepEqual(
    KM.VIEWS.filter((v) => v.desktopOnly).map((v) => v.id),
    ['lens'],
  );
  assert.deepEqual(
    KM.LENS_WORKSPACES.map((v) => v.id),
    ['galaxy', 'explore', 'architecture', 'adr', 'coverage', 'system'],
  );
  assert.deepEqual(
    KM.TRACE_MODES.map((v) => v.id),
    ['calls', 'data_flow', 'cross_service', 'topology', 'deploy', 'run'],
  );
  assert.deepEqual(
    KM.INDEX_MODES.map((v) => v.id),
    ['full', 'moderate', 'fast'],
  );
  assert.deepEqual(
    KM.TOOL_PROFILES.map((v) => v.id),
    ['all', 'analysis', 'scout'],
  );
  assert.deepEqual([...KM.RISKS], ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
  assert.deepEqual(Object.keys(KM.RISK_COLORS), ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'NONE']);
  assert.ok(KM.CYPHER_EXAMPLES.length >= 5 && KM.CYPHER_EXAMPLES.every((e) => e.name && /^MATCH /.test(e.query)));
  assert.equal(Object.isFrozen(KM.VIEWS), true);
});

test('shortName drops the qualified path and the quotes around names with dots or dashes', () => {
  assert.equal(KM.shortName('shop.api.orders.createOrder'), 'createOrder');
  assert.equal(KM.shortName("shop.api.main.'place-order'"), 'place-order');
  assert.equal(KM.shortName("shop.api.main.'a.b'"), 'a.b');
  assert.equal(KM.shortName("x'"), "x'", 'a closing quote with no opening one');
  assert.equal(KM.shortName('solo'), 'solo');
  assert.equal(KM.shortName(null), '');
  assert.equal(KM.shortName(undefined), '');
});

test('parseLines reads one line, a range with or without spaces, or a number', () => {
  assert.deepEqual(KM.parseLines('12-40'), { start: 12, end: 40 });
  assert.deepEqual(KM.parseLines(' 3 - 9 '), { start: 3, end: 9 });
  assert.deepEqual(KM.parseLines('7'), { start: 7, end: 7 });
  assert.deepEqual(KM.parseLines(9), { start: 9, end: 9 });
  for (const bad of ['x', '', '1-', '-5', '1-2-3', null, undefined]) assert.equal(KM.parseLines(bad), null);
});

test('tableRows reads plain rows, rows given as objects, and the column names of either spelling', () => {
  assert.deepEqual(KM.tableRows({ cols: ['qn', 'label'], rows: [['shop.a.f', 'Function']] }), [{ qn: 'shop.a.f', label: 'Function' }]);
  assert.deepEqual(KM.tableRows({ columns: ['f.name'], rows: [['x']] }), [{ 'f.name': 'x' }]);
  assert.deepEqual(KM.tableRows({ rows: [{ qn: 'a', label: 'L' }, ['ignored'], 5, null] }), [{ qn: 'a', label: 'L' }, {}, {}, {}]);
  assert.deepEqual(KM.tableRows({ cols: ['a'], rows: 'no' }), []);
  assert.deepEqual(KM.tableRows({ cols: ['a'] }), []);
  for (const none of [null, undefined, 'text', 5]) assert.deepEqual(KM.tableRows(none), []);
});

test('tableRows gives grouped rows the qualified name and file of their group', () => {
  const rows = KM.tableRows({
    cols: ['name', 'lines'],
    groups: [{ qn_prefix: 'shop.api', file: 'api/a.js', rows: [['one', '1-2'], { name: 'two', file: 'own.js', qn: 'custom.two' }] }, { qn_prefix: '', rows: [['top', '3-4']] }, { file: 'x.js', rows: [[null, '5-6']] }, { qn_prefix: 7, file: null, rows: [['seven']] }, { rows: 'not rows' }, null],
  });
  assert.deepEqual(rows, [
    { name: 'one', lines: '1-2', qn: 'shop.api.one', file: 'api/a.js' },
    { name: 'two', file: 'own.js', qn: 'custom.two' },
    { name: 'top', lines: '3-4', qn: 'top' },
    { name: null, lines: '5-6', file: 'x.js' },
    { name: 'seven', lines: undefined, qn: 'seven' },
  ]);
});

test("symbol reads a qualified name, a name, a label, a file and lines from any of CBM's spellings", () => {
  assert.deepEqual(KM.symbol({ qn: "shop.api.main.'place-order'", label: 'Function', file: 'api/main.js', lines: '20-31' }), {
    qn: "shop.api.main.'place-order'",
    name: 'place-order',
    label: 'Function',
    file: 'api/main.js',
    start: 20,
    end: 31,
  });
  assert.deepEqual(KM.symbol({ qualified_name: 'shop.pay.charge', name: 'charge', file_path: '/r/pay.js', start_line: 10, end_line: 30 }), {
    qn: 'shop.pay.charge',
    name: 'charge',
    label: null,
    file: '/r/pay.js',
    start: 10,
    end: 30,
  });
  assert.deepEqual(KM.symbol({ qn: 'a.b', start_line: '4' }), { qn: 'a.b', name: 'b', label: null, file: null, start: 4, end: 4 });
  assert.deepEqual(KM.symbol({ name: 'only' }), { qn: '', name: 'only', label: null, file: null, start: null, end: null });
  for (const none of [null, undefined, {}]) assert.deepEqual(KM.symbol(none), { qn: '', name: '', label: null, file: null, start: null, end: null });
});

test('symbol keeps the extra fields a table has, and reads a risk level as one of the four or none', () => {
  const s = KM.symbol({ qn: 'a.b', rank: -2.5, in: 0, out: 3, fan_in: 9, hop: 2, strategy: 'bm25', confidence: 0.5, matches: [1, 2], matches_omitted: 0, risk: 'high', other: 'dropped' });
  assert.deepEqual(s, {
    qn: 'a.b',
    name: 'b',
    label: null,
    file: null,
    start: null,
    end: null,
    rank: -2.5,
    in: 0,
    out: 3,
    fan_in: 9,
    hop: 2,
    risk: 'HIGH',
    strategy: 'bm25',
    confidence: 0.5,
    matches: [1, 2],
    matches_omitted: 0,
  });
  assert.equal(KM.symbol({ qn: 'a', risk: 'odd' }).risk, null);
  assert.equal(KM.symbol({ qn: 'a', risk: null }).risk, null);
  assert.equal('risk' in KM.symbol({ qn: 'a' }), false);
});

test('ambiguity gives the message and the suggestions, or null when the name was clear', () => {
  assert.equal(KM.ambiguity({ function: 'x' }), null);
  assert.equal(KM.ambiguity(null), null);
  const a = KM.ambiguity({ status: 'ambiguous', message: '3 matches for "emit".', suggestions: [{ qualified_name: 'shop.bus.emit', label: 'Function', file_path: 'bus.js' }] });
  assert.equal(a.message, '3 matches for "emit".');
  assert.deepEqual(a.suggestions, [{ qn: 'shop.bus.emit', name: 'emit', label: 'Function', file: 'bus.js', start: null, end: null }]);
  assert.deepEqual(KM.ambiguity({ status: 'ambiguous', suggestions: 'none' }), { message: 'More than one symbol has this name.', suggestions: [] });
});

test('searchResults reads the text matches, the semantic ones and their paging', () => {
  const r = KM.searchResults({
    cols: ['qn', 'label'],
    rows: [['shop.a.f', 'Function']],
    total: 7,
    has_more: true,
    next_offset: 0,
    search_mode: 'bm25',
    semantic: { cols: ['qn'], rows: [['shop.web.checkout']] },
    semantic_total: 3,
    semantic_has_more: true,
    semantic_next_offset: 4,
  });
  assert.deepEqual(
    r.items.map((i) => i.qn),
    ['shop.a.f'],
  );
  assert.deepEqual([r.total, r.hasMore, r.nextOffset, r.mode], [7, true, 0, 'bm25']);
  assert.deepEqual(
    r.semantic.map((i) => i.name),
    ['checkout'],
  );
  assert.deepEqual([r.semanticTotal, r.semanticHasMore, r.semanticNextOffset], [3, true, 4]);
  for (const none of [null, undefined, {}]) {
    assert.deepEqual(KM.searchResults(none), {
      items: [],
      total: 0,
      hasMore: false,
      nextOffset: null,
      mode: null,
      semantic: [],
      semanticTotal: 0,
      semanticHasMore: false,
      semanticNextOffset: null,
    });
  }
});

test('codeResults reads symbols with their match lines, plain matches and where they are', () => {
  const r = KM.codeResults({
    cols: ['qn', 'matches'],
    rows: [['shop.pay.charge', [12, 18]]],
    raw_matches: {
      cols: ['file', 'line', 'content'],
      rows: [
        ['README.md', 4, 'charge the card'],
        [null, 0, null],
        ['x', 'bad', 5],
      ],
    },
    directories: { 'api/': 2, 'README.md': 'many' },
    total_results: 1,
    total_grep_matches: 3,
    has_more: true,
    next_offset: 20,
  });
  assert.deepEqual(r.items[0].matches, [12, 18]);
  assert.deepEqual(r.raw, [
    { file: 'README.md', line: 4, content: 'charge the card' },
    { file: null, line: null, content: '' },
    { file: 'x', line: null, content: '5' },
  ]);
  assert.deepEqual(r.directories, [
    { path: 'api/', count: 2 },
    { path: 'README.md', count: 0 },
  ]);
  assert.deepEqual([r.total, r.matches, r.hasMore, r.nextOffset], [1, 3, true, 20]);
  assert.deepEqual(KM.codeResults({ directories: ['a', 'b'] }).directories, [], 'a list is not a folder count');
  assert.deepEqual(KM.codeResults({ directories: null }).directories, []);
  assert.deepEqual(KM.codeResults(null), { items: [], raw: [], directories: [], total: 0, matches: 0, hasMore: false, nextOffset: null });
});

test('snippetModel is the symbol and its source with the callers and callees', () => {
  const s = KM.snippetModel({
    name: 'charge',
    qualified_name: 'shop.pay.charge',
    label: 'Function',
    file_path: '/r/pay.js',
    start_line: 10,
    end_line: 30,
    source: 'function charge() {}',
    source_mode: 'full',
    callers: 1,
    callees: 2,
    caller_names: ['main', 7],
    callee_names: ['round'],
  });
  assert.deepEqual(s, {
    qn: 'shop.pay.charge',
    name: 'charge',
    label: 'Function',
    file: '/r/pay.js',
    start: 10,
    end: 30,
    source: 'function charge() {}',
    sourceMode: 'full',
    callers: 1,
    callees: 2,
    callerNames: ['main', '7'],
    calleeNames: ['round'],
  });
  const bare = KM.snippetModel(null);
  assert.deepEqual([bare.source, bare.sourceMode, bare.callers, bare.callees, bare.callerNames, bare.calleeNames], ['', null, 0, 0, [], []]);
  assert.deepEqual(KM.snippetModel({ caller_names: 'x', callee_names: {} }).callerNames, []);
});

test('outlineModel lists the declarations of a file, the paging and the docs that describe it', () => {
  const o = KM.outlineModel({
    file_path: 'api/pay.js',
    cols: ['name', 'qn'],
    rows: [['charge', 'shop.pay.charge']],
    total: 12,
    offset: 5,
    returned: 1,
    has_more: true,
    possibly_described_in: [{ section: 'Payments', file_path: 'docs/pay.md', start_line: 3 }],
  });
  assert.deepEqual([o.file, o.total, o.hasMore, o.nextOffset], ['api/pay.js', 12, true, 6]);
  assert.deepEqual(o.docs, [{ section: 'Payments', file: 'docs/pay.md', line: 3 }]);
  assert.deepEqual(
    o.items.map((i) => i.qn),
    ['shop.pay.charge'],
  );
  assert.equal(KM.outlineModel({ has_more: true }).nextOffset, 0);
  assert.equal(KM.outlineModel({ has_more: false, offset: 5, returned: 1 }).nextOffset, null);
  assert.deepEqual(KM.outlineModel(undefined), { file: null, items: [], total: 0, hasMore: false, nextOffset: null, docs: [] });
});

test('riskOf and riskColor read a level in any case, and give none for the rest', () => {
  assert.equal(KM.riskOf('high'), 'HIGH');
  assert.equal(KM.riskOf('LOW'), 'LOW');
  for (const bad of ['odd', '', null, undefined, 3]) assert.equal(KM.riskOf(bad), null);
  assert.equal(KM.riskColor('critical'), KM.RISK_COLORS.CRITICAL);
  assert.equal(KM.riskColor('Medium'), KM.RISK_COLORS.MEDIUM);
  assert.equal(KM.riskColor('odd'), KM.RISK_COLORS.NONE);
  assert.equal(KM.riskColor(undefined), KM.RISK_COLORS.NONE);
});

test('traceSides sorts each side by hop and carries the totals and the cursor', () => {
  const t = KM.traceSides({
    function: 'charge',
    callers: {
      cols: ['qn', 'hop', 'risk'],
      rows: [
        ['m', undefined],
        ['b', 2, 'HIGH'],
        ['a', 1, 'odd'],
        ['n', undefined, null],
      ],
    },
    callees: {
      cols: ['qn', 'hop'],
      rows: [
        ['z', 3],
        ['y', 1],
      ],
    },
    callers_total: 4,
    callees_total: 2,
    next_cursor: 'n1',
    cursor: 'c0',
  });
  assert.equal(t.root, 'charge');
  assert.deepEqual(
    t.callers.map((c) => [c.qn, c.hop, c.risk]),
    [
      ['m', undefined, undefined],
      ['n', undefined, null],
      ['a', 1, null],
      ['b', 2, 'HIGH'],
    ],
  );
  assert.deepEqual(
    t.callees.map((c) => c.qn),
    ['y', 'z'],
  );
  assert.deepEqual([t.callersTotal, t.calleesTotal, t.cursor], [4, 2, 'n1']);
  assert.equal(KM.traceSides({ cursor: 'c0' }).cursor, 'c0');
  assert.deepEqual(KM.traceSides(null), { root: null, callers: [], callees: [], callersTotal: 0, calleesTotal: 0, cursor: null });
});
