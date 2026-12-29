// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Graph } from '@axiboard/shared/graph-groups';
import { deleteGraphs, measureAgain, reindexGraph } from '../../../src/views/processes/disk-actions';
import { acting, called, fails, marks } from './support';

const graph: Graph = { name: 'work-a', path: '/work/a', bytes: 10, state: 'gone', projectId: null, projectName: null, folder: null };
const asked = { graphs: [graph], state: 'gone' as const, format: (bytes: number) => `${String(bytes)} B` };

function hooks() {
  const { mark, said } = marks();
  return { said, mark, reload: () => said.push('reload') };
}

describe('delete code graphs', () => {
  it('asks first', async () => {
    const deps = acting({}, false);
    assert.equal(await deleteGraphs(deps, asked, hooks()), false);
    assert.deepEqual(called(deps.link), []);
    assert.equal(deps.asked[0]?.title, 'Delete the code graph of “a” and free 10 B?');
    assert.equal(deps.asked[0].yes, 'Delete');
  });

  it('marks them until the list is read again', async () => {
    const deps = acting({ 'delete-graphs': { ok: true, deleted: ['work-a'], freedBytes: 10, failed: [], skipped: [] } });
    const after = hooks();
    assert.equal(await deleteGraphs(deps, asked, after), true);
    assert.deepEqual(called(deps.link), [['delete-graphs', 'gone', ['work-a']]]);
    assert.deepEqual(after.said, ['deleting work-a true', 'reload', 'deleting work-a false']);
    assert.deepEqual(deps.notices, []);
  });

  it('says what was not deleted', async () => {
    const deps = acting({ 'delete-graphs': fails('busy') });
    await deleteGraphs(deps, asked, hooks());
    assert.deepEqual(deps.notices, ['error: Not all of it was deleted: busy']);
  });
});

describe('re-index', () => {
  it('marks the graph meanwhile', async () => {
    const deps = acting({ 'reindex-graph': { ok: true } });
    const after = hooks();
    await reindexGraph(deps, graph, after);
    assert.deepEqual(after.said, ['indexing work-a true', 'reload', 'indexing work-a false']);
    assert.deepEqual(deps.notices, []);
  });

  it('says what failed', async () => {
    const deps = acting({ 'reindex-graph': fails('no folder') });
    await reindexGraph(deps, graph, hooks());
    assert.deepEqual(deps.notices, ['error: Could not index the folder: no folder']);
  });
});

describe('measure again', () => {
  it('measures the projects, and the graphs where there are any', async () => {
    const both = acting({ 'get-graph-usage': {}, 'get-project-disk-usage': {} });
    await measureAgain(both, true);
    assert.deepEqual(called(both.link), [
      ['get-graph-usage', true],
      ['get-project-disk-usage', true],
    ]);
    const disk = acting({ 'get-project-disk-usage': {} });
    await measureAgain(disk, false);
    assert.deepEqual(called(disk.link), [['get-project-disk-usage', true]]);
  });

  it('says why the projects could not be measured, and leaves the graphs to their list', async () => {
    const deps = acting({ 'get-graph-usage': fails('a'), 'get-project-disk-usage': fails('b') });
    await measureAgain(deps, true);
    assert.deepEqual(deps.notices, ['error: Could not measure the projects: b']);
  });
});
