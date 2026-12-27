// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/graph.ts: the code graph of the software factory, over a fake CBM (a list of graphs), a fake disk and a scripted git.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createFactoryGraph, isStale, worktreeGraphName } = require(srcPaths.file('src/main/factory/graph'));

const ROOT = '/data/factory/worktrees';
const MiB = 1024 * 1024;
const JOB = { id: '0f3a9c1e-001-add-thing', projectId: 'p1', folder: '/repos/app', baseBranch: 'main', worktree: `${ROOT}/p1/0f3a9c1e-001-add-thing` };

/** A fake CBM: `graphs` is what list_projects says, `calls` every call; `over[tool]` answers a tool in its own way. */
function createRig({ graphs = [], over = {}, files = [], ...rest } = {}) {
  const calls = [];
  const logs = [];
  const exists = new Set([ROOT, '/data/cache', ...files]);
  const state = { graphs: [...graphs], clock: 0, free: 100 * 1024 * MiB, binary: '/bin/cbm', commit: '2026-12-18T10:00:00+01:00', jobs: [] };
  const client = {
    async call(tool, args = {}, opts) {
      calls.push([tool, args, opts]);
      if (over[tool]) return over[tool](args, state);
      if (tool === 'list_projects') {
        const page = state.graphs.slice(args.offset, args.offset + args.limit);
        return {
          projects: page.map((g) => ({ name: g.name, root_path: g.root, ...(args.detail === 'stats' && g.size !== undefined ? { size_bytes: g.size } : {}) })),
          has_more: args.offset + args.limit < state.graphs.length,
        };
      }
      if (tool === 'delete_project') {
        state.graphs = state.graphs.filter((g) => g.name !== args.project);
        return { status: 'deleted' };
      }
      if (tool === 'index_status') {
        const graph = state.graphs.find((g) => g.name === args.project);
        return graph === undefined ? { error: 'project not found or not indexed' } : { project: graph.name, status: 'ready', root_path: graph.root, indexed_at: graph.at };
      }
      throw new Error(`unscripted ${tool}`);
    },
  };
  const deps = {
    client,
    binary: () => state.binary,
    graphOf: (projectId, folder) => (projectId === 'p1' && folder === '/repos/app' ? { name: 'app-main', indexed: true } : null),
    git: async (args, cwd) => {
      calls.push(['git', args, cwd]);
      return { code: 0, stdout: `${state.commit}\n` };
    },
    worktreesRoot: ROOT,
    cacheDir: '/data/cache/cbm',
    statfs: async (dir) => {
      calls.push(['statfs', dir]);
      return { bavail: Math.floor(state.free / 4096), bsize: 4096 };
    },
    exists: (file) => exists.has(file),
    realpath: (file) => file,
    platform: 'darwin',
    sleep: async (ms) => {
      state.clock += ms;
    },
    now: () => state.clock,
    log: (message) => logs.push(message),
    ...rest,
  };
  return { graph: createFactoryGraph(deps), deps, state, calls, logs, exists };
}

const MAIN = { name: 'app-main', root: '/repos/app', at: '2026-12-18T09:30:00Z', size: 360 * MiB };
const names = (rig) => rig.state.graphs.map((g) => g.name);
const deleted = (rig) => rig.calls.filter((c) => c[0] === 'delete_project').map((c) => c[1].project);

// --- the freshness of a graph ---

test('a graph is stale when the base branch has a commit after its index, or when its date cannot be read', () => {
  assert.equal(isStale('2026-12-18T09:00:00Z', '2026-12-18T09:30:00+01:00'), false, 'the commit is older');
  assert.equal(isStale('2026-12-18T09:00:00Z', '2026-12-18T11:30:00+01:00'), true, 'the commit is newer');
  assert.equal(isStale(null, '2026-12-18T11:30:00+01:00'), true);
  assert.equal(isStale('not a date', null), true);
  assert.equal(isStale('2026-12-18T09:00:00Z', null), false, 'a commit date git did not give counts for nothing');
  assert.equal(isStale('2026-12-18T09:00:00Z', 'garbage'), false);
});

test('the graph of a worktree is named after the main graph and the job', () => {
  assert.equal(worktreeGraphName('app-main', '0f3a9c1e-001-add-thing'), 'app-main-wt-job-0f3a9c1e');
  assert.equal(worktreeGraphName('x'.repeat(100), 'abcdefghijkl'), `${'x'.repeat(60)}-wt-job-abcdefgh`);
});

// --- the graph a job's runs read ---

test('a job reads the main folder graph: its name, its date, whether the base branch moved, and no server of its own (the graph server is bound to it)', async () => {
  const rig = createRig({ graphs: [MAIN] });
  const found = await rig.graph.forJob(JOB, 'origin/main');
  assert.deepEqual(found, {
    name: 'app-main',
    indexedAt: '2026-12-18T09:30:00Z',
    stale: false,
    scope: 'folder',
  });
  assert.deepEqual(
    rig.calls.find((c) => c[0] === 'git'),
    ['git', ['log', '-1', '--format=%cI', 'origin/main'], '/repos/app'],
  );
});

test('the graph is stale when the base branch has a commit newer than its index', async () => {
  const rig = createRig({ graphs: [MAIN] });
  rig.state.commit = '2026-12-18T12:00:00+01:00';
  assert.equal((await rig.graph.forJob(JOB, 'origin/main'))?.stale, true);
});

test('a ref that git cannot resolve leaves the graph as fresh as its date allows, and a git that fails too', async () => {
  const failing = createRig({ graphs: [MAIN], git: async () => ({ code: 128, stdout: '' }) });
  assert.equal((await failing.graph.forJob(JOB, 'origin/gone'))?.stale, false);
  const empty = createRig({ graphs: [MAIN], git: async () => ({ code: 0, stdout: '  \n' }) });
  assert.equal((await empty.graph.forJob(JOB, 'origin/main'))?.stale, false);
  const throwing = createRig({
    graphs: [MAIN],
    git: async () => {
      throw new Error('no git');
    },
  });
  assert.equal((await throwing.graph.forJob(JOB, 'origin/main'))?.stale, false);
});

test('a job has no graph without CBM, on Windows, for a folder with none, or one not indexed yet', async () => {
  const noBinary = createRig({ graphs: [MAIN] });
  noBinary.state.binary = null;
  assert.equal(await noBinary.graph.forJob(JOB, 'main'), null);
  assert.equal(noBinary.calls.length, 0, 'CBM is not asked');

  const windows = createRig({ graphs: [MAIN], platform: 'win32' });
  assert.equal(await windows.graph.forJob(JOB, 'main'), null);

  const unknown = createRig({ graphs: [MAIN] });
  assert.equal(await unknown.graph.forJob({ ...JOB, folder: '/repos/other' }, 'main'), null);

  const notIndexed = createRig({ graphs: [MAIN], graphOf: () => ({ name: 'app-main', indexed: false }) });
  assert.equal(await notIndexed.graph.forJob(JOB, 'main'), null);

  const gone = createRig({ graphs: [] });
  assert.equal(await gone.graph.forJob(JOB, 'main'), null, 'CBM no longer has the graph the tab thinks it has');
});

test('a graph that CBM does not call ready, or that has no folder, is none', async () => {
  const building = createRig({ graphs: [MAIN], over: { index_status: async () => ({ status: 'indexing', root_path: '/repos/app' }) } });
  assert.equal(await building.graph.forJob(JOB, 'main'), null);
  const nothing = createRig({ graphs: [MAIN], over: { index_status: async () => 'text' } });
  assert.equal(await nothing.graph.forJob(JOB, 'main'), null);
  const undated = createRig({ graphs: [MAIN], over: { index_status: async () => ({ status: 'ready', root_path: '/repos/app' }) } });
  assert.deepEqual(await undated.graph.forJob(JOB, 'main'), {
    name: 'app-main',
    indexedAt: null,
    stale: true,
    scope: 'folder',
  });
});

test('an error of CBM is logged and the job goes on without a graph', async () => {
  const rig = createRig({
    graphs: [MAIN],
    over: {
      index_status: async () => {
        throw new Error('daemon down');
      },
    },
  });
  assert.equal(await rig.graph.forJob(JOB, 'main'), null);
  assert.deepEqual(rig.logs, ['factory: code graph of /repos/app: daemon down']);
  const odd = createRig({
    graphs: [MAIN],
    over: {
      index_status: async () => {
        throw 'plain text';
      },
    },
  });
  assert.equal(await odd.graph.forJob(JOB, 'main'), null);
  assert.deepEqual(odd.logs, ['factory: code graph of /repos/app: plain text']);
});

test('a job whose worktree has a graph of its own reads that one, as its setup left it', async () => {
  const own = { name: 'app-main-wt-job-0f3a9c1e', root: JOB.worktree, at: '2026-12-18T09:45:00Z' };
  const rig = createRig({ graphs: [MAIN, own] });
  assert.deepEqual(await rig.graph.forJob(JOB, 'origin/main'), {
    name: own.name,
    indexedAt: own.at,
    stale: false,
    scope: 'worktree',
  });
  assert.equal(
    rig.calls.some((c) => c[0] === 'git'),
    false,
    'no commit to compare with',
  );
});

test('a graph of that name for another folder, an error of CBM about it, or a job before its worktree: the folder graph', async () => {
  const elsewhere = { name: 'app-main-wt-job-0f3a9c1e', root: '/somewhere/else', at: '2026-12-18T09:45:00Z' };
  assert.equal((await createRig({ graphs: [MAIN, elsewhere] }).graph.forJob(JOB, 'main'))?.scope, 'folder');
  const failing = createRig({
    graphs: [MAIN],
    over: {
      index_status: async (args) => {
        if (args.project !== 'app-main') throw new Error('not found');
        return { status: 'ready', root_path: '/repos/app', indexed_at: 'x' };
      },
    },
  });
  assert.equal((await failing.graph.forJob(JOB, 'main'))?.scope, 'folder');
  assert.equal((await createRig({ graphs: [MAIN] }).graph.forJob({ ...JOB, worktree: undefined }, 'main'))?.scope, 'folder');
  const noMain = createRig({ graphs: [MAIN] });
  assert.equal(await noMain.graph.forJob({ ...JOB, folder: '/repos/none' }, 'main'), null);
});

// --- the sweep of graphs of worktrees that are gone ---

const GONE = { name: 'private-tmp-factory-worktrees-p1-job-1', root: `${ROOT}/p1/job-1`, at: 'x' };
const GONE_NAMED = { name: 'app-main-wt-job-aaaa', root: `${ROOT}/p1/job-2`, at: 'x' };
const LIVE = { name: 'app-main-wt-job-bbbb', root: `${ROOT}/p1/job-3`, at: 'x' };

test('the sweep deletes the graphs of worktrees that are gone, whoever named them, and keeps live ones and every graph outside the folder', async () => {
  const outside = [MAIN, { name: 'a-gone-folder-elsewhere', root: '/projects/gone', at: 'x' }, { name: 'sibling', root: '/data/factory/worktrees-old/p1/job-9', at: 'x' }, { name: 'the-root-itself', root: ROOT, at: 'x' }, { name: 'parent-folder', root: '/data/factory', at: 'x' }];
  const rig = createRig({ graphs: [GONE, ...outside, GONE_NAMED, LIVE], files: [LIVE.root] });
  assert.equal(await rig.graph.sweep(), 2);
  assert.deepEqual(deleted(rig), [GONE.name, GONE_NAMED.name]);
  assert.deepEqual(names(rig), [...outside.map((g) => g.name), LIVE.name]);
});

test('the sweep reads every page of the list, and a delete that fails is logged and the others go on', async () => {
  const many = Array.from({ length: 620 }, (_, i) => ({ name: `g${i}`, root: i % 2 === 0 ? `${ROOT}/p1/j${i}` : `/other/g${i}`, at: 'x' }));
  const rig = createRig({
    graphs: many,
    over: {
      delete_project: async (args, state) => {
        if (args.project === 'g0') throw new Error('busy');
        state.graphs = state.graphs.filter((g) => g.name !== args.project);
        return {};
      },
    },
  });
  assert.equal(await rig.graph.sweep(), 309);
  assert.equal(rig.calls.filter((c) => c[0] === 'list_projects').length, 2);
  assert.deepEqual(rig.logs, ['factory: could not delete the code graph g0: busy']);
  const odd = createRig({
    graphs: [GONE],
    over: {
      delete_project: async () => {
        throw 'x';
      },
    },
  });
  assert.equal(await odd.graph.sweep(), 0);
  assert.deepEqual(odd.logs, ['factory: could not delete the code graph private-tmp-factory-worktrees-p1-job-1: x']);
});

test('the sweep does nothing, and does not start CBM, when there is no CBM or the factory never made a worktree', async () => {
  const none = createRig({ graphs: [GONE] });
  none.state.binary = null;
  assert.equal(await none.graph.sweep(), 0);
  assert.equal(none.calls.length, 0);
  const never = createRig({ graphs: [GONE] });
  never.exists.delete(ROOT);
  assert.equal(await never.graph.sweep(), 0);
  assert.equal(never.calls.length, 0);
  assert.equal(await never.graph.forget(GONE.root), 0);
});

test('an answer of list_projects that is not a list, or entries without a name or a folder, are no graphs', async () => {
  const rig = createRig({ over: { list_projects: async () => ({ projects: [null, { name: 'a' }, { root_path: '/x' }, { name: '', root_path: '/y' }, 'text'], has_more: true }) } });
  assert.equal(await rig.graph.sweep(), 0, 'and a page with entries but no more to say would have been asked again for nothing');
  const empty = createRig({ over: { list_projects: async () => 'nothing' } });
  assert.equal(await empty.graph.sweep(), 0);
  assert.equal(empty.calls.filter((c) => c[0] === 'list_projects').length, 1);
});

test('a worktree folder written through a link (/tmp on macOS) is still a worktree of the factory', async () => {
  const rig = createRig({ graphs: [{ name: 'linked', root: '/private/data/factory/worktrees/p1/job-1', at: 'x' }], realpath: () => '/private/data/factory/worktrees' });
  assert.equal(await rig.graph.sweep(), 1);
  const noReal = createRig({
    graphs: [GONE],
    realpath: () => {
      throw new Error('ENOENT');
    },
  });
  assert.equal(await noReal.graph.sweep(), 1);
});

test('forget deletes the graphs of one worktree once it is gone, and only those', async () => {
  const rig = createRig({ graphs: [GONE, GONE_NAMED, MAIN, LIVE], files: [LIVE.root] });
  assert.equal(await rig.graph.forget(GONE.root), 1);
  assert.deepEqual(deleted(rig), [GONE.name]);
  assert.equal(await rig.graph.forget(LIVE.root), 0, 'its folder is still there');
  assert.equal(await rig.graph.forget('/repos/app'), 0, "a folder outside the factory's");
  assert.deepEqual(names(rig), [GONE_NAMED.name, MAIN.name, LIVE.name]);
});

test('forget finds a graph CBM keeps under the real path of a worktree given by a link', async () => {
  const graphs = [{ name: 'real', root: '/private/data/factory/worktrees/p1/job-1', at: 'x' }];
  const rig = createRig({ graphs, realpath: () => '/private/data/factory/worktrees' });
  assert.equal(await rig.graph.forget(`${ROOT}/p1/job-1`), 1);
});

// --- the graph of a worktree, on request ---

/** The answers of index_repository: a start, then the states of the job in turn. */
function indexing(states) {
  const queue = [...states];
  return {
    index_repository: async (args) => {
      if (args.status === true) return queue.shift() ?? { state: 'running' };
      return { state: 'queued' };
    },
  };
}
const indexCalls = (rig) => rig.calls.filter((c) => c[0] === 'index_repository');

test('a worktree is indexed under its own name once there is room, and the call waits for CBM to finish', async () => {
  const rig = createRig({ graphs: [MAIN], over: indexing([{ state: 'running' }, { state: 'succeeded' }]) });
  const result = await rig.graph.indexWorktree(JOB, { maxLive: 3 });
  assert.deepEqual(result, { indexed: true, name: 'app-main-wt-job-0f3a9c1e' });
  const [start, ...polls] = indexCalls(rig);
  assert.deepEqual(start[1], { repo_path: JOB.worktree, name: 'app-main-wt-job-0f3a9c1e', index_worktree: true, async: true });
  assert.equal(polls.length, 2);
  assert.deepEqual(polls[0][1], { repo_path: JOB.worktree, name: 'app-main-wt-job-0f3a9c1e', status: true });
  assert.deepEqual(polls[0][2], { job: true });
  assert.equal(rig.state.clock, 2000, 'it looks once a second');
});

test('without a graph of its folder the worktree is named after the folder', async () => {
  const rig = createRig({ graphs: [], graphOf: () => null, over: indexing([{ status: 'succeeded' }]) });
  const result = await rig.graph.indexWorktree({ ...JOB, folder: '/repos/My App!' }, { maxLive: 3 });
  assert.deepEqual(result, { indexed: true, name: 'My-App--wt-job-0f3a9c1e' });
  const bare = createRig({ graphOf: () => null, over: indexing([{ state: 'succeeded' }]) });
  assert.equal((await bare.graph.indexWorktree({ ...JOB, folder: '/' }, { maxLive: 3 })).name, 'repo-wt-job-0f3a9c1e');
});

test('a worktree is not indexed with less than twice the size of the main graph free: the size of the main graph is the estimate', async () => {
  const rig = createRig({ graphs: [MAIN], over: indexing([{ state: 'succeeded' }]) });
  rig.state.free = 719 * MiB;
  assert.deepEqual(await rig.graph.indexWorktree(JOB, { maxLive: 3 }), {
    indexed: false,
    reason: '719 MiB are free and the graph needs about 360 MiB, twice that is asked',
  });
  assert.equal(indexCalls(rig).length, 0);
  assert.deepEqual(
    rig.calls.find((c) => c[0] === 'statfs'),
    ['statfs', '/data/cache'],
    'the disk of the cache, the nearest folder of it that exists',
  );
  rig.state.free = 720 * MiB;
  assert.equal((await rig.graph.indexWorktree(JOB, { maxLive: 3 })).indexed, true);
});

test('a repository with no graph yet is taken to need half a gigabyte, and a graph of no known size too', async () => {
  const rig = createRig({ graphs: [], graphOf: () => null });
  rig.state.free = 1000 * MiB;
  assert.match((await rig.graph.indexWorktree(JOB, { maxLive: 3 })).reason, /1000 MiB are free and the graph needs about 512 MiB/);
  const unsized = createRig({ graphs: [{ ...MAIN, size: undefined }] });
  unsized.state.free = 1000 * MiB;
  assert.match((await unsized.graph.indexWorktree(JOB, { maxLive: 3 })).reason, /needs about 512 MiB/);
});

test('the disk is read where the cache is, and when the cache folder is there, in it', async () => {
  const rig = createRig({ graphs: [MAIN], files: ['/data/cache/cbm'], over: indexing([{ state: 'succeeded' }]) });
  await rig.graph.indexWorktree(JOB, { maxLive: 3 });
  assert.deepEqual(
    rig.calls.find((c) => c[0] === 'statfs'),
    ['statfs', '/data/cache/cbm'],
  );
  const lost = createRig({ graphs: [MAIN], over: indexing([{ state: 'succeeded' }]) });
  lost.exists.clear();
  await lost.graph.indexWorktree(JOB, { maxLive: 3 });
  assert.deepEqual(
    lost.calls.find((c) => c[0] === 'statfs'),
    ['statfs', '/'],
    'up to the first folder that exists',
  );
});

test('never more graphs of live worktrees than the concurrency: the graphs of worktrees that are gone are not counted', async () => {
  const live = (n) => ({ name: `wt${n}`, root: `${ROOT}/p1/live${n}`, at: 'x' });
  const rig = createRig({ graphs: [MAIN, live(1), live(2), GONE], files: [live(1).root, live(2).root], over: indexing([{ state: 'succeeded' }]) });
  assert.deepEqual(await rig.graph.indexWorktree(JOB, { maxLive: 2 }), {
    indexed: false,
    reason: '2 worktree graphs are there already (the concurrency is 2)',
  });
  assert.equal((await rig.graph.indexWorktree(JOB, { maxLive: 3 })).indexed, true);
});

test('a worktree is not indexed without CBM or before the job has a worktree', async () => {
  const none = createRig({ graphs: [MAIN] });
  none.state.binary = null;
  assert.deepEqual(await none.graph.indexWorktree(JOB, { maxLive: 3 }), { indexed: false, reason: 'codebase-memory-mcp is not installed' });
  assert.deepEqual(await createRig().graph.indexWorktree({ ...JOB, worktree: undefined }, { maxLive: 3 }), { indexed: false, reason: 'the job has no worktree' });
});

test('an indexing that fails, is cancelled, or is lost throws, and one that takes too long too', async () => {
  const failed = createRig({ graphs: [MAIN], over: indexing([{ state: 'failed', error: 'out of memory' }]) });
  await assert.rejects(failed.graph.indexWorktree(JOB, { maxLive: 3 }), /codebase-memory-mcp failed the indexing: out of memory/);
  const cancelled = createRig({ graphs: [MAIN], over: indexing([{ state: 'cancelled' }]) });
  await assert.rejects(cancelled.graph.indexWorktree(JOB, { maxLive: 3 }), /codebase-memory-mcp cancelled the indexing$/);
  const lost = createRig({ graphs: [MAIN], over: indexing(Array.from({ length: 10 }, () => ({ state: 'whatever' }))) });
  await assert.rejects(lost.graph.indexWorktree(JOB, { maxLive: 3 }), /lost track of the indexing/);
  const silent = createRig({ graphs: [MAIN], over: indexing(Array.from({ length: 10 }, () => 'text')) });
  await assert.rejects(silent.graph.indexWorktree(JOB, { maxLive: 3 }), /lost track/);
  const slow = createRig({ graphs: [MAIN], over: indexing([]) });
  slow.deps.sleep = async () => {
    slow.state.clock += 20 * 60 * 1000;
  };
  await assert.rejects(slow.graph.indexWorktree(JOB, { maxLive: 3 }), /did not finish within half an hour/);
});

test('unknown answers in a row are only lost track of after ten, and a known one starts the count again', async () => {
  const answers = [...Array.from({ length: 9 }, () => ({ state: 'odd' })), { state: 'running' }, ...Array.from({ length: 9 }, () => ({ state: 'odd' })), { state: 'succeeded' }];
  const rig = createRig({ graphs: [MAIN], over: indexing(answers) });
  assert.equal((await rig.graph.indexWorktree(JOB, { maxLive: 3 })).indexed, true);
});

test('a wait that is cancelled ends at the next look: nothing more is asked of CBM and the answer says the job was stopped', async () => {
  const rig = createRig({ graphs: [MAIN], over: indexing([{ state: 'running' }, { state: 'running' }, { state: 'succeeded' }]) });
  let looks = 0;
  const result = await rig.graph.indexWorktree(JOB, {
    maxLive: 3,
    cancelled: () => {
      looks += 1;
      return looks > 1;
    },
  });
  assert.deepEqual(result, { indexed: false, reason: 'the job was stopped' });
  assert.equal(indexCalls(rig).length, 2, 'the start and one look');
});
