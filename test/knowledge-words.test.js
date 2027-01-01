// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views say of a folder's graph (shared/knowledge-words).
const test = require('node:test');
const assert = require('node:assert/strict');
const Words = require('../shared/src/knowledge-words.ts');

test('the size of a graph, and when it was read', () => {
  const now = Date.parse('2026-01-01T00:00:10Z');
  assert.equal(Words.graphSize({ nodes: 1200, edges: 3000, indexedAt: '2026-01-01T00:00:00Z' }, now), '1,200 nodes · 3,000 links · indexed just now');
  assert.equal(Words.graphSize({ nodes: 1, edges: 0, indexedAt: null }), '1 nodes · 0 links');
});

test('what was left out of a graph or read in part', () => {
  const none = { partial: 0, unusable: 0, skipped: 0, files: 0, dirs: 0 };
  assert.equal(Words.gapLine(none), '');
  assert.equal(Words.gapLine({ ...none, files: 3, partial: 2, unusable: 1 }), '3 files left out · 2 read in part · 1 unreadable');
  assert.equal(Words.gapLine({ ...none, partial: 2 }), '2 read in part');
});

test('what the link across repositories found', () => {
  const cross = { status: 'ran', targets: ['web', 'api'], edges: 4 };
  assert.equal(Words.crossLine(cross), 'Linked with web, api · 4 cross-repo calls');
  assert.equal(Words.crossLine({ ...cross, targets: [], edges: 0 }), 'Linked with nothing · 0 cross-repo calls');
  assert.equal(Words.crossLine({ ...cross, status: 'never_run' }), '');
});

test('the other graphs of folders inside one', () => {
  assert.equal(Words.innerLine(undefined), '');
  assert.equal(Words.innerLine(0), '');
  assert.equal(Words.innerLine(1), '1 other graph of folders inside it repeats part of this one');
  assert.equal(Words.innerLine(2), '2 other graphs of folders inside it repeat part of this one');
});

test('what a repository inside a folder says after where its code is', () => {
  assert.equal(Words.moduleExtra({ state: 'in', gaps: 1, graph: null }), ' · 1 gap flagged');
  assert.equal(Words.moduleExtra({ state: 'in', gaps: 2, graph: null }), ' · 2 gaps flagged');
  assert.equal(Words.moduleExtra({ state: 'in', gaps: 0, graph: null }), '');
  assert.equal(Words.moduleExtra({ state: 'own', gaps: 0, graph: 'lib' }), ' · lib');
  assert.equal(Words.moduleExtra({ state: 'own', gaps: 0, graph: null }), '');
});

test('the names of the architecture, and the words of the Lens', () => {
  assert.equal(Words.ARCH_HINTS.hotspots, 'The most called code: a change here reaches far');
  assert.equal(Words.COLUMN_LABELS.qn, 'symbol');
  for (const text of [Words.LENS_WARNING, Words.LENS_ABOUT, Words.LENS_SILENT]) assert.ok(text.length > 50);
});
