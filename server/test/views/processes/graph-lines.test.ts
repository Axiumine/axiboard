// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Graph, GraphUsage } from '@axiboard/shared/graph-groups';
import { graphLines, graphSummary, type GraphSummary } from '../../../src/views/processes/graph-lines';
import { NO_MARKS, marked } from '../../../src/views/processes/marks';

const graph = (name: string, state: Graph['state'], patch: Partial<Graph> = {}): Graph => ({ name, path: `/work/${name}`, bytes: 10, state, projectId: state === 'project' ? 'p' : null, projectName: state === 'project' ? 'Alpha' : null, folder: null, ...patch });
const usage = (graphs: Graph[] | null): GraphUsage => ({ ok: true, measuring: false, measuredAt: 1, graphs, totalBytes: null, error: null });
const format = (bytes: number) => `${String(bytes)} B`;

function summaryOf(graphs: Graph[], marks = NO_MARKS): GraphSummary {
  const summary = graphSummary(usage(graphs), marks, format);
  assert.ok(summary);
  return summary;
}

test('without graphs there is no summary', () => {
  assert.equal(graphSummary(null, NO_MARKS, format), null);
  assert.equal(graphSummary(usage([]), NO_MARKS, format), null);
});

test('the summary counts them and offers to free the ones nothing uses', () => {
  const graphs = [graph('a', 'project'), graph('b', 'gone')];
  const summary = summaryOf(graphs);
  assert.equal(summary.value, '20 B');
  assert.equal(summary.key, '2 graphs of codebase-memory-mcp, for every agent on the computer');
  assert.deepEqual(summary.parts[0], { label: 'In your projects', bytes: 10, count: '1 graph', value: '10 B' });
  assert.equal(summary.free, 'Free 10 B…');
  assert.deepEqual(
    summary.gone.map((one) => one.name),
    ['b'],
  );
  const busy = summaryOf(graphs, marked(NO_MARKS, 'deleting', ['b'], true));
  assert.equal(busy.free, 'Deleting…');
  assert.deepEqual(busy.gone, []);
  assert.equal(summaryOf([graph('a', 'project')]).free, 'Nothing to clean up');
});

test('the groups to review come first, and each open one shows its graphs', () => {
  const graphs = [graph('a', 'project'), graph('b', 'project', { path: '/work/a', bytes: 30 }), graph('c', 'gone'), graph('d', 'project', { projectId: 'q', projectName: 'Beta', bytes: 80 })];
  const marks = marked(marked(NO_MARKS, 'indexing', ['a'], true), 'deleting', ['c'], true);
  const lines = graphLines(graphs, { marks, open: new Set(['project:p']) }, format);
  assert.deepEqual(
    lines.map((line) => (line.kind === 'section' ? line.title : line.key)),
    ['To review', 'gone', 'Projects', 'project:q', 'project:p', 'graph:a', 'graph:b'],
  );
  const [, review, , beta, alpha, first] = lines;
  assert.ok(review?.kind === 'group' && beta?.kind === 'group' && alpha?.kind === 'group' && first?.kind === 'graph');
  assert.deepEqual([review.share, review.busy, review.count, review.size], [null, true, '1 graph', '10 B']);
  assert.deepEqual([beta.share, beta.open, alpha.share, alpha.open, alpha.busy], [1, false, 0.5, true, false]);
  assert.deepEqual([first.title, first.size, first.twice, first.indexing, first.deleting], ['a', '10 B', true, true, false]);
});

test('no graphs, no lines', () => {
  assert.deepEqual(graphLines([], { marks: NO_MARKS, open: new Set() }, format), []);
});
