// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's trace drawing, impact, architecture and index status, from the TypeScript
// source loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const KM = require('../shared/src/knowledge-model.ts');

const leaf = (qn, extra = {}) => ({ qn, ...extra });
const by = (layout, qn) => layout.nodes.find((n) => n.qn === qn);

test('traceLayout with nothing to draw is empty', () => {
  assert.deepEqual(KM.traceLayout(null), { nodes: [], edges: [], width: 0, height: 0, minX: 0, maxX: 0 });
  const alone = KM.traceLayout({ qn: 'shop.pay.charge' });
  assert.deepEqual(alone.nodes, [{ id: 'root', qn: 'shop.pay.charge', name: 'charge', label: null, risk: null, side: 'root', depth: 0, x: 0, y: 0 }]);
  assert.deepEqual([alone.edges, alone.width, alone.height, alone.minX, alone.maxX], [[], 200, 34, 0, 0]);
});

test('traceLayout puts callers left and callees right, one column per step, parents between their children', () => {
  const tree = {
    qn: 'shop.pay.charge',
    name: 'charge',
    label: 'Function',
    risk: 'high',
    callers: [leaf('shop.checkout', { name: 'checkout', children: [leaf('shop.main', { name: 'main' }), leaf('shop.retry')] })],
    callees: [leaf('shop.round', { label: 'Function', risk: 'low' }), leaf('shop.send'), leaf('shop.log')],
  };
  const layout = KM.traceLayout(tree, { colWidth: 100, rowHeight: 10 });
  assert.deepEqual(
    layout.nodes.map((n) => [n.qn, n.side, n.depth, n.x, n.y]),
    [
      ['shop.pay.charge', 'root', 0, 0, 10],
      ['shop.checkout', 'callers', 1, -100, 10],
      ['shop.main', 'callers', 2, -200, 5],
      ['shop.retry', 'callers', 2, -200, 15],
      ['shop.round', 'callees', 1, 100, 0],
      ['shop.send', 'callees', 1, 100, 10],
      ['shop.log', 'callees', 1, 100, 20],
    ],
  );
  assert.deepEqual([layout.width, layout.height, layout.minX, layout.maxX], [400, 30, -200, 100]);
  assert.deepEqual(by(layout, 'shop.pay.charge'), { id: 'root', qn: 'shop.pay.charge', name: 'charge', label: 'Function', risk: 'HIGH', side: 'root', depth: 0, x: 0, y: 10 });
  assert.deepEqual([by(layout, 'shop.main').name, by(layout, 'shop.retry').name, by(layout, 'shop.round').risk, by(layout, 'shop.round').label], ['main', 'retry', 'LOW', 'Function']);
  assert.deepEqual([by(layout, 'shop.checkout').expandable, by(layout, 'shop.main').expandable], [false, true]);
  assert.deepEqual(layout.edges, [
    { from: 'c/shop.checkout', to: 'root', side: 'callers' },
    { from: 'c/shop.checkout/shop.main', to: 'c/shop.checkout', side: 'callers' },
    { from: 'c/shop.checkout/shop.retry', to: 'c/shop.checkout', side: 'callers' },
    { from: 'root', to: 'e/shop.round', side: 'callees' },
    { from: 'root', to: 'e/shop.send', side: 'callees' },
    { from: 'root', to: 'e/shop.log', side: 'callees' },
  ]);
});

test('traceLayout centres the shorter side on the taller one, either of them', () => {
  const callersTaller = KM.traceLayout({ qn: 'r', callers: [leaf('a'), leaf('b'), leaf('c')], callees: [leaf('x')] }, { rowHeight: 10 });
  assert.deepEqual(
    callersTaller.nodes.map((n) => [n.qn, n.y]),
    [
      ['r', 10],
      ['a', 0],
      ['b', 10],
      ['c', 20],
      ['x', 10],
    ],
  );
  const calleesTaller = KM.traceLayout({ qn: 'r', callers: [leaf('a')], callees: [leaf('x'), leaf('y')] }, { rowHeight: 10 });
  assert.deepEqual(
    calleesTaller.nodes.map((n) => [n.qn, n.y]),
    [
      ['r', 5],
      ['a', 5],
      ['x', 0],
      ['y', 10],
    ],
  );
  const equal = KM.traceLayout({ qn: 'r', callers: [leaf('a')], callees: [leaf('x')] }, { rowHeight: 10 });
  assert.deepEqual(
    equal.nodes.map((n) => [n.qn, n.y]),
    [
      ['r', 0],
      ['a', 0],
      ['x', 0],
    ],
  );
  const deep = KM.traceLayout({ qn: 'r', callees: [leaf('a', { children: [leaf('a1', { children: [leaf('a2')] })] })] });
  assert.deepEqual(
    deep.nodes.map((n) => n.x),
    [0, 200, 400, 600],
  );
  assert.equal(deep.width, 800);
});

test('traceLayout takes its sizes from its defaults when none or zero are given', () => {
  const layout = KM.traceLayout({ qn: 'r', callees: [leaf('a')] }, { colWidth: 0, rowHeight: 0 });
  assert.deepEqual([by(layout, 'a').x, layout.height, layout.width], [200, 34, 400]);
  assert.equal(KM.traceLayout({ qn: 'r', callees: [leaf('a')] }, undefined).width, 400);
});

test('expandTrace sets the children of the node an id names, and copies the path to it', () => {
  const tree = { qn: 'r', callees: [leaf('a'), leaf('b')], callers: [leaf('c', { children: [leaf('c1')] })] };
  const first = KM.expandTrace(tree, 'e/a', [{ qn: 'a1', name: 'a1', label: 'Function', risk: 'LOW', extra: 'dropped' }]);
  assert.deepEqual(first.callees[0].children, [{ qn: 'a1', name: 'a1', label: 'Function', risk: 'LOW' }]);
  assert.equal(tree.callees[0].children, undefined, 'the tree it came from is as it was');
  const deeper = KM.expandTrace(first, 'e/a/a1', [leaf('a2')]);
  assert.equal(deeper.callees[0].children[0].children[0].qn, 'a2');
  const callers = KM.expandTrace(tree, 'c/c/c1', [leaf('c2')]);
  assert.equal(callers.callers[0].children[0].children[0].qn, 'c2');
  assert.deepEqual(tree.callers[0].children, [leaf('c1')]);
  assert.deepEqual(KM.expandTrace(tree, 'e/b', null).callees[1].children, []);
  const bare = { qn: 'r' };
  assert.equal(KM.expandTrace(bare, 'e/zzz', []), bare, 'a side with nothing in it has no such node');
});

test('expandTrace leaves the tree alone for the root, an empty id, an unknown side or a missing node', () => {
  const tree = { qn: 'r', callees: [leaf('a', { children: [leaf('a1')] })] };
  assert.equal(KM.expandTrace(tree, 'root', [leaf('x')]), tree);
  assert.equal(KM.expandTrace(tree, '', [leaf('x')]), tree);
  assert.equal(KM.expandTrace(tree, 'x/a', [leaf('x')]), tree);
  assert.equal(KM.expandTrace(tree, 'e/missing', [leaf('x')]), tree);
  assert.equal(KM.expandTrace(tree, 'e/a/missing', [leaf('x')]), tree);
  const childless = { qn: 'r', callees: [leaf('a')] };
  assert.equal(KM.expandTrace(childless, 'e/a/below', [leaf('x')]), childless, 'a node with no children has nothing below it');
  assert.equal(KM.expandTrace(null, 'e/a', []), null);
});

test('impactModel reads what changed, what depends on it, the paging and the modules hit', () => {
  const r = KM.impactModel({
    base: 'main',
    merge_base: 'abc',
    changed_total: 4,
    changed_has_more: true,
    changed_next_cursor: 'c1',
    changed_files: ['api/pay.js', 7],
    seed_symbols: 12,
    impacted_total: 30,
    impacted_has_more: true,
    impacted_next_cursor: 'i1',
    truncated: 1,
    impacted: [{ qn: 'shop.checkout', label: 'Function', file: 'api/checkout.js', hop: 1, via_qn: 'shop.pay.charge', via_edge: 'CALLS' }, { qn: 'shop.top' }],
    impacted_modules: [
      { module: 'api', count: 30 },
      { module: 7, count: 'x' },
    ],
  });
  assert.deepEqual(r.impacted, [
    { qn: 'shop.checkout', name: 'checkout', label: 'Function', file: 'api/checkout.js', start: null, end: null, hop: 1, via: 'shop.pay.charge', viaName: 'charge', viaEdge: 'CALLS' },
    { qn: 'shop.top', name: 'top', label: null, file: null, start: null, end: null, via: null, viaName: null, viaEdge: null },
  ]);
  assert.deepEqual([r.base, r.mergeBase, r.changedFiles, r.changedTotal, r.changedCursor, r.seeds], ['main', 'abc', ['api/pay.js', '7'], 4, 'c1', 12]);
  assert.deepEqual([r.impactedTotal, r.impactedCursor, r.truncated], [30, 'i1', true]);
  assert.deepEqual(r.modules, [
    { module: 'api', count: 30 },
    { module: '7', count: 0 },
  ]);
});

test('impactModel reads impacted symbols given as a table, and has no cursor when there is no more', () => {
  const r = KM.impactModel({ impacted: { cols: ['qn', 'via_qn'], rows: [['shop.a', 'shop.b']] }, changed_next_cursor: 'c1', impacted_next_cursor: 'i1', impacted_modules: 'none' });
  assert.deepEqual(
    r.impacted.map((i) => [i.qn, i.via, i.viaName]),
    [['shop.a', 'shop.b', 'b']],
  );
  assert.deepEqual([r.changedCursor, r.impactedCursor, r.modules], [null, null, []]);
  assert.equal(KM.impactModel({ changed_has_more: true, impacted_has_more: true }).changedCursor, null, 'more, but no cursor to ask with');
  assert.deepEqual(KM.impactModel(null), {
    base: null,
    mergeBase: null,
    changedFiles: [],
    changedTotal: 0,
    changedCursor: null,
    seeds: 0,
    impacted: [],
    impactedTotal: 0,
    impactedCursor: null,
    modules: [],
    truncated: false,
  });
});

test('testImpactModel reads the decision, the lanes, the totals and the warnings', () => {
  const t = KM.testImpactModel({
    test_impact: {
      decision: 'run-some',
      experimental: false,
      lanes: [{ name: 'unit' }],
      totals: { tests: 4, suites: 2 },
      run_all_reasons: ['config changed', 9],
      warnings: ['careful', { code: 'x' }],
    },
  });
  assert.deepEqual(t, {
    decision: 'run-some',
    experimental: false,
    lanes: [{ name: 'unit' }],
    tests: 4,
    suites: 2,
    runAllReasons: ['config changed', '9'],
    warnings: ['careful', '{"code":"x"}'],
  });
  assert.deepEqual(KM.testImpactModel({ test_impact: { experimental: true, lanes: 'no', warnings: 'no', run_all_reasons: 'no' } }), {
    decision: null,
    experimental: true,
    lanes: [],
    tests: 0,
    suites: 0,
    runAllReasons: [],
    warnings: [],
  });
  for (const none of [null, undefined, {}]) assert.deepEqual(KM.testImpactModel(none), { decision: null, experimental: true, lanes: [], tests: 0, suites: 0, runAllReasons: [], warnings: [] });
});

test('architectureModel gives its tables in a fixed order, and the cycles apart', () => {
  const a = KM.architectureModel({
    total_nodes: 100,
    total_edges: 300,
    routes: { cols: ['path'], rows: [['/orders']] },
    hotspots: { cols: ['qn', 'fan_in'], rows: [['shop.escape', 40]] },
    languages: { cols: ['language', 'files'], rows: [['JavaScript', 30]] },
    layers: 'not a table',
    clusters: null,
    edge_types: { columns: ['type'], rows: [['CALLS']] },
    cycles: [{ size: 2, members: ['shop.x', 'shop.y'] }, { members: ['a', 'b', 'c'] }, { size: 0 }],
    cycles_total: 3,
  });
  assert.deepEqual(
    a.sections.map((s) => [s.id, s.title, s.columns]),
    [
      ['languages', 'Languages', ['language', 'files']],
      ['hotspots', 'Hotspots', ['qn', 'fan_in']],
      ['routes', 'Routes', ['path']],
      ['edge_types', 'Relationships', []],
    ],
  );
  assert.deepEqual(a.sections[1].rows, [{ qn: 'shop.escape', fan_in: 40 }]);
  assert.deepEqual(a.sections[3].rows, [{ type: 'CALLS' }]);
  assert.deepEqual(a.cycles, [
    { size: 2, members: ['shop.x', 'shop.y'] },
    { size: 3, members: ['a', 'b', 'c'] },
    { size: 0, members: [] },
  ]);
  assert.deepEqual([a.nodes, a.edges, a.cyclesTotal], [100, 300, 3]);
  for (const none of [null, undefined, {}]) assert.deepEqual(KM.architectureModel(none), { nodes: 0, edges: 0, sections: [], cycles: [], cyclesTotal: null });
});

test('architectureModel gives every section its own title', () => {
  const keys = ['languages', 'packages', 'entry_points', 'hotspots', 'routes', 'layers', 'boundaries', 'clusters', 'node_labels', 'edge_types'];
  const a = KM.architectureModel(Object.fromEntries(keys.map((k) => [k, { cols: ['c'], rows: [] }])));
  assert.deepEqual(
    a.sections.map((s) => s.title),
    ['Languages', 'Packages', 'Entry points', 'Hotspots', 'Routes', 'Layers', 'Boundaries', 'Clusters', 'Node kinds', 'Relationships'],
  );
});

test('schemaModel reads node kinds and relationships given as lists or as tables', () => {
  assert.deepEqual(KM.schemaModel({ node_labels: [{ label: 'Function', count: 9 }], edge_types: [{ type: 'CALLS', count: 'x' }], adr_present: 1 }), {
    labels: [{ label: 'Function', count: 9 }],
    edges: [{ type: 'CALLS', count: 0 }],
    adr: true,
  });
  assert.deepEqual(
    KM.schemaModel({
      node_labels: { cols: ['label', 'count'], rows: [['Class', 2]] },
      edge_types: {
        cols: ['type', 'count'],
        rows: [
          ['INHERITS', 1],
          ['USES', 'many'],
        ],
      },
    }),
    {
      labels: [{ label: 'Class', count: 2 }],
      edges: [
        { type: 'INHERITS', count: 1 },
        { type: 'USES', count: 0 },
      ],
      adr: false,
    },
  );
  assert.deepEqual(KM.schemaModel({ node_labels: { cols: ['label', 'count'], rows: [['Odd', null]] } }).labels, [{ label: 'Odd', count: 0 }]);
  assert.deepEqual(KM.schemaModel(null), { labels: [], edges: [], adr: false });
});

test('indexSummary reads readiness, size, freshness, cross-repo links and gaps', () => {
  const s = KM.indexSummary({
    status: 'ready',
    nodes: 10,
    edges: 20,
    indexed_at: '2026-01-02T03:04:05Z',
    root_path: '/w/p',
    cross_repo: { status: 'ran', targets: ['web', 7], total_cross_edges: 5, last_run_at: '2026-01-02T03:05:00Z', outcome: 'complete' },
    parse_partial: { count: 2 },
    parse_unusable: { count: 1 },
    skipped: { count: 3 },
    not_indexed: { files_count: 7, dirs_count: 1 },
    doc_links: { mentions: 12 },
  });
  assert.deepEqual(s, {
    status: 'ready',
    nodes: 10,
    edges: 20,
    indexedAt: '2026-01-02T03:04:05Z',
    root: '/w/p',
    crossRepo: { status: 'ran', lastRunAt: '2026-01-02T03:05:00Z', targets: ['web', '7'], edges: 5, outcome: 'complete' },
    gaps: { partial: 2, unusable: 1, skipped: 3, files: 7, dirs: 1 },
    docs: { mentions: 12 },
  });
});

test('indexSummary has defaults for what a status leaves out', () => {
  const s = KM.indexSummary({ cross_repo: { targets: 'no' }, doc_links: 'no', parse_partial: 'no', not_indexed: null, doc_links2: 1 });
  assert.deepEqual(s.crossRepo, { status: 'never_run', lastRunAt: null, targets: [], edges: 0, outcome: null });
  assert.deepEqual([s.status, s.nodes, s.edges, s.indexedAt, s.root, s.docs], [null, 0, 0, null, null, null]);
  assert.deepEqual(s.gaps, { partial: 0, unusable: 0, skipped: 0, files: 0, dirs: 0 });
  assert.deepEqual(KM.indexSummary({ doc_links: {} }).docs, { mentions: 0 });
  assert.deepEqual(KM.indexSummary(null).crossRepo.status, 'never_run');
});
