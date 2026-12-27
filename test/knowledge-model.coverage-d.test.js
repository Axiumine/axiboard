// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's graph comparison and index jobs, from the TypeScript source loaded as it is
// (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const KM = require('../shared/src/knowledge-model.ts');

const node = (qn, label, file) => ({ qualified_name: qn, label, file_path: file });
const edge = (type, from, to, fromFile) => ({ type, source: node(from, undefined, fromFile), target: node(to) });

test('compareModel takes the project names off and drops what both sides have', () => {
  const c = KM.compareModel({
    base: { project: 'shop-main', node_count: 5, edge_count: 4, generation: 'g1' },
    target: { project: 'shop-feature', node_count: '6', edge_count: 5 },
    nodes: {
      added: { items: [node('shop-feature', 'Project', '{}'), node('shop-feature.api.refund', 'Function', 'api/pay.js'), node('shop-feature.api.charge', 'Function', 'api/pay.js'), node('shop-feature.b', 'Branch', '{}'), node('shop-feature', 'Folder', '{}')] },
      removed: { items: [node('shop-main', 'Project', '{}'), node('shop-main.api.charge', 'Function', 'api/pay.js'), node('shop-main.api.legacy', 'Class', 'api/old.js')] },
    },
    edges: {
      added: { items: [edge('CALLS', 'shop-feature.api.charge', 'shop-feature.api.refund', 'api/pay.js'), edge('CALLS', 'shop-feature.api.same', 'shop-feature.api.same2'), edge('HAS_BRANCH', 'shop-feature', 'shop-feature.b')] },
      removed: { items: [edge('CALLS', 'shop-main.api.charge', 'shop-main.api.legacy', '{}'), edge('CALLS', 'shop-main.api.same', 'shop-main.api.same2'), edge('HAS_BRANCH', 'shop-main', 'shop-main.b')] },
    },
  });
  assert.deepEqual(c.addedNodes, [
    { qn: 'api.refund', name: 'refund', label: 'Function', file: 'api/pay.js', start: null, end: null },
    { qn: 'shop-feature', name: 'shop-feature', label: 'Folder', file: null, start: null, end: null },
  ]);
  assert.deepEqual(
    c.removedNodes.map((n) => [n.qn, n.label, n.file]),
    [['api.legacy', 'Class', 'api/old.js']],
  );
  assert.deepEqual(c.addedEdges, [{ type: 'CALLS', from: 'charge', to: 'refund', fromFile: 'api/pay.js' }]);
  assert.deepEqual(c.removedEdges, [{ type: 'CALLS', from: 'charge', to: 'legacy', fromFile: null }]);
  assert.deepEqual(c.base, { project: 'shop-main', nodes: 5, edges: 4, generation: 'g1' });
  assert.deepEqual(c.target, { project: 'shop-feature', nodes: 6, edges: 5, generation: null });
  assert.equal(c.partial, false);
});

test('compareModel is partial when CBM cut any of its four lists short', () => {
  for (const [side, kind] of [
    ['nodes', 'added'],
    ['nodes', 'removed'],
    ['edges', 'added'],
    ['edges', 'removed'],
  ]) {
    assert.equal(KM.compareModel({ [side]: { [kind]: { items: [], truncated: true } } }).partial, true, `${side} ${kind}`);
  }
  assert.equal(KM.compareModel({ nodes: { added: { items: [], truncated: false } } }).partial, false);
});

test('compareModel keeps a name that is not under the project as it is', () => {
  const c = KM.compareModel({
    base: { project: 'a' },
    target: { project: 'b' },
    nodes: {
      added: { items: [node('b.x', 'Function'), node('other.y', 'Function'), node('bb.z', 'Function'), node('', 'Function'), node('b.nolabel')] },
      removed: { items: [node('a.nolabel'), node('a.gone', 'Function')] },
    },
  });
  assert.deepEqual(
    c.addedNodes.map((n) => n.qn),
    ['x', 'other.y', 'bb.z', 'b'],
    'an unlabelled node with its twin on the other side is the same node',
  );
  assert.deepEqual(
    c.removedNodes.map((n) => n.qn),
    ['gone'],
  );
});

test('compareModel with no project names reads the names as they are', () => {
  const c = KM.compareModel({
    nodes: { added: { items: [node('x.y', 'Function')] }, removed: { items: [node(undefined, 'Function')] } },
    edges: { added: { items: [{ type: undefined, source: undefined, target: undefined }, { source: node('p.q', undefined, '{}') }] } },
  });
  assert.deepEqual(
    c.addedNodes.map((n) => n.qn),
    ['x.y'],
  );
  assert.deepEqual(
    c.removedNodes.map((n) => n.qn),
    [''],
  );
  assert.deepEqual(c.addedEdges, [
    { type: null, from: '', to: '', fromFile: null },
    { type: null, from: 'q', to: '', fromFile: null },
  ]);
  assert.deepEqual(c.base, { project: '', nodes: 0, edges: 0, generation: null });
});

test('compareModel copes with a missing result and lists that are not lists', () => {
  const empty = { addedNodes: [], removedNodes: [], addedEdges: [], removedEdges: [], partial: false };
  const out = KM.compareModel(null);
  assert.deepEqual({ addedNodes: out.addedNodes, removedNodes: out.removedNodes, addedEdges: out.addedEdges, removedEdges: out.removedEdges, partial: out.partial }, empty);
  assert.deepEqual(KM.compareModel({ nodes: { added: { items: 'no' }, removed: 'no' }, edges: { added: null } }).addedNodes, []);
});

test('jobText says what an index job is doing, in words', () => {
  const text = (state, extra = {}) => KM.jobText({ state, ...extra });
  assert.equal(text('queued'), 'Waiting to index');
  assert.equal(text('running'), 'Indexing…');
  assert.equal(text('cancelling'), 'Stopping…');
  assert.equal(text('succeeded'), 'Indexed');
  assert.equal(text('failed'), 'Indexing failed');
  assert.equal(text('cancelled'), 'Indexing stopped');
  assert.equal(text('failed', { error: 'disk full' }), 'Indexing failed: disk full');
  assert.equal(text('failed', { error: null }), 'Indexing failed');
  assert.equal(text('succeeded', { error: 'ignored' }), 'Indexed');
  assert.equal(text('running', { kind: 'refresh' }), 'Refreshing…');
  assert.equal(text('queued', { kind: 'refresh' }), 'Waiting to index');
  assert.equal(text('running', { kind: 'index' }), 'Indexing…');
  assert.equal(text('odd'), 'odd');
  assert.equal(text(undefined), '');
  assert.equal(KM.jobText(null), '');
  assert.equal(KM.jobText(undefined), '');
});

test('jobActive is true while a job waits, runs or stops', () => {
  for (const state of ['queued', 'running', 'cancelling']) assert.equal(KM.jobActive({ state }), true, state);
  for (const state of ['succeeded', 'failed', 'cancelled', 'odd', undefined]) assert.equal(KM.jobActive({ state }), false, String(state));
  assert.equal(KM.jobActive(null), false);
  assert.equal(KM.jobActive(undefined), false);
});

test('ago writes a time as just now, minutes, hours or days before now', () => {
  const now = Date.parse('2026-01-02T03:10:00Z');
  assert.equal(KM.ago('2026-01-02T03:09:30Z', now), 'just now');
  assert.equal(KM.ago('2026-01-02T03:05:00Z', now), '5 min ago');
  assert.equal(KM.ago('2026-01-02T00:10:00Z', now), '3 h ago');
  assert.equal(KM.ago('2026-01-01T03:10:00Z', now), '1 d ago');
  assert.equal(KM.ago('2025-12-02T03:10:00Z', now), '31 d ago');
  assert.equal(KM.ago('2026-01-03T03:10:00Z', now), 'just now', 'a time still to come');
  for (const bad of ['nope', '', null, undefined]) assert.equal(KM.ago(bad, now), '');
});

test('ago takes the present as now when none is given', () => {
  assert.equal(KM.ago(new Date(Date.now() - 1000).toISOString()), 'just now');
  assert.equal(KM.ago(new Date(Date.now() - 2 * 3600 * 1000).toISOString()), '2 h ago');
});

test('a document that describes a file is read with its section and line, or with empty ones', () => {
  const o = KM.outlineModel({ possibly_described_in: [{ section: 'Payments', file_path: 'docs/pay.md', start_line: 4 }, {}] });
  assert.deepEqual(o.docs, [
    { section: 'Payments', file: 'docs/pay.md', line: 4 },
    { section: '', file: '', line: 0 },
  ]);
});

test('answers of an unexpected shape read as empty', () => {
  assert.deepEqual(KM.modulesModel({ modules: [null] }).modules, [{ path: '', rel: '', kind: 'clone', state: 'unknown', gaps: 0, graph: null, attached: false }]);
  assert.deepEqual(KM.architectureModel({ cycles: [{ members: 'x' }] }).cycles, [{ size: 0, members: [] }]);
  const tree = { qn: 'root', callers: [] };
  assert.equal(KM.expandTrace(tree, 'c', [{ qn: 'a' }]), tree, 'a side without a node changes nothing');
});
