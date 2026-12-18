// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph in the engine: a removed worktree takes its graphs with it, and a folder that asks for it has each job's worktree
// indexed once its setup is done (src/main/factory/engine-core.ts removeTree, engine-steps.ts indexTree).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');
const srcPaths = require('../testing/paths');

const { defaultFolderSettings } = require(srcPaths.file('src/common/factory/settings'));

/** A fake of the graph the engine is given: every call recorded in the rig's calls. */
function fakeGraph(h, { forget = async () => 1, indexWorktree = async () => ({ indexed: true, name: 'g' }) } = {}) {
  return {
    forget: async (worktree) => { h.calls.push(['graph.forget', worktree]); return forget(worktree); },
    indexWorktree: async (job, opts) => { h.calls.push(['graph.indexWorktree', job.id, opts, job.worktree]); return indexWorktree(job, opts); },
  };
}

const withGraph = (extra = {}) => ({ folders: { '/repo': { ...defaultFolderSettings(), checkCommand: 'npm test', ...extra } } });

test('rejecting a job removes its worktree, and then the graphs CBM made of it', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h);
  h.enable();
  h.job({ stage: 'needs-human', humanReason: 'blocked', question: 'q', worktree: '/wt/a', branch: 'job/001-job' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' }), { ok: true });
  const order = h.calls.map(call => call[0]).filter(name => name === 'removeWorktree' || name === 'graph.forget');
  assert.deepEqual(order, ['removeWorktree', 'graph.forget']);
  assert.deepEqual(h.names('graph.forget'), [['graph.forget', '/wt/a']]);
  h.cleanup();
});

test('a graph that cannot be forgotten is logged and the job still ends', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h, { forget: async () => { throw new Error('CBM is down'); } });
  h.enable();
  h.job({ stage: 'needs-human', humanReason: 'blocked', question: 'q', worktree: '/wt/a', branch: 'job/001-job' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' }), { ok: true });
  assert.equal(h.stage('001-job'), 'rejected');
  assert.deepEqual(h.logs(), ['factory: forget the code graph of /wt/a: CBM is down']);
  h.cleanup();
});

test('a job with no worktree has no graph to forget', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h);
  h.enable();
  h.job({ stage: 'needs-info', question: 'q' });
  assert.deepEqual(await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' }), { ok: true });
  assert.deepEqual(h.names('graph.forget'), []);
  h.cleanup();
});

test('a folder that asks for it has the worktree of each job indexed after its setup, with the concurrency as the limit', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h);
  h.enable({ ...withGraph({ worktreeGraph: true }), concurrency: 2 });
  h.job();
  await h.settle();
  const calls = h.calls.map(call => call[0]);
  assert.ok(calls.indexOf('setupWorktree') < calls.indexOf('graph.indexWorktree'));
  assert.ok(calls.indexOf('graph.indexWorktree') < calls.indexOf('stage:spec'), 'the spec is judged with the graph there');
  const [, id, opts, worktree] = h.names('graph.indexWorktree')[0];
  assert.equal(id, '001-job');
  assert.deepEqual(opts, { maxLive: 2 });
  assert.equal(worktree, h.get('001-job').worktree, 'the job names its worktree by then');
  assert.equal(h.names('graph.indexWorktree').length, 1, 'once for the job');
  h.cleanup();
});

test('a folder that does not ask for it has no graph made, and a rig with no graph at all runs as before', async () => {
  const off = createRig();
  off.deps.graph = fakeGraph(off);
  off.enable();
  off.job();
  await off.settle();
  assert.deepEqual(off.names('graph.indexWorktree'), []);
  assert.equal(off.names('stage:spec').length, 1);

  const none = createRig();
  none.enable(withGraph({ worktreeGraph: true }));
  none.job();
  await none.settle();
  assert.equal(none.names('stage:spec').length, 1);
  none.cleanup();
  off.cleanup();
});

test('a graph that is not made for lack of room is logged with its reason, and the job goes on', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h, { indexWorktree: async () => ({ indexed: false, reason: '3 worktree graphs are there already (the concurrency is 3)' }) });
  h.enable(withGraph({ worktreeGraph: true }));
  h.job();
  await h.settle();
  assert.deepEqual(h.logs(), ['factory: no code graph for the worktree of 001-job: 3 worktree graphs are there already (the concurrency is 3)']);
  assert.equal(h.names('stage:spec').length, 1);
  h.cleanup();
});

test('a failure of CBM while it indexes is logged and the job goes on without the graph', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h, { indexWorktree: async () => { throw new Error('codebase-memory-mcp failed the indexing: out of memory'); } });
  h.enable(withGraph({ worktreeGraph: true }));
  h.job();
  await h.settle();
  assert.deepEqual(h.logs(), ['factory: code graph of 001-job: codebase-memory-mcp failed the indexing: out of memory']);
  assert.equal(h.names('stage:spec').length, 1);
  assert.notEqual(h.stage('001-job'), 'needs-human');
  h.cleanup();
});

test('a job that is run again after its setup was done does not index its worktree a second time', async () => {
  const h = createRig();
  h.deps.graph = fakeGraph(h);
  h.enable(withGraph({ worktreeGraph: true }));
  h.job();
  await h.settle();
  assert.equal(h.names('graph.indexWorktree').length, 1);
  await h.settle();
  assert.equal(h.names('graph.indexWorktree').length, 1);
  h.cleanup();
});
