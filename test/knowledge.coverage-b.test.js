// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts, indexing: how a job is followed and when it is given up, the
// name CBM gives the project folder, all the folders of a project, the links
// between folders, the git watch, and the graphs left behind by a folder that
// went away.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { knowledge, setup, listed, flush } = require('../testing/knowledge-rig');

const HOURS = 60 * 60 * 1000;

/** Handlers for a folder that indexes at once: `status` is what the poll answers while it runs. */
function indexing({ start = { state: 'running' }, status = () => ({ state: 'succeeded' }), graphs = [] } = {}) {
  return {
    list_projects: listed(...graphs),
    index_repository: (args) => (args.status ? status(args) : start),
    check_index_coverage: () => ({ scopes: [] }),
  };
}

/** Indexes one folder to the end and says how its job ended. */
async function runJob(rig, folder = '/work/api') {
  const answer = await knowledge.index('p1', folder, { wait: true });
  return answer.job;
}

test('getSettings answers the settings of a project, and fails for one that is not there', () => {
  setup();
  assert.deepEqual(knowledge.getSettings('p1'), { ok: true, settings: knowledge.settingsFor('p1') });
  assert.throws(() => knowledge.getSettings('nope'), /Project not found/);
});

// --- a job and its end ---

test('a job whose answers carry the state as `status`, or none, still runs and ends', async () => {
  const rig = setup({ handlers: indexing({ start: { status: 'queued' } }) });
  assert.equal((await runJob(rig)).state, 'succeeded');
  const nothing = setup({ handlers: indexing({ start: null }) });
  assert.equal((await runJob(nothing)).state, 'succeeded');
  assert.equal(nothing.client.calls.filter((c) => c.args.status).length, 1);
});

test('every poll of a job says that a job is followed, so a session busy with it is not taken for hung', async () => {
  const rig = setup({ handlers: indexing({ status: () => ({ state: 'succeeded' }) }) });
  assert.equal((await runJob(rig)).state, 'succeeded');
  const polls = rig.client.calls.filter((c) => c.args.status);
  assert.ok(polls.length > 0);
  assert.ok(polls.every((c) => c.options?.job === true));
  assert.equal(rig.client.calls.find((c) => c.tool === 'index_repository' && !c.args.status).options?.job, undefined, 'the start of the job is an ordinary call');
});

test('a job that goes on for more than two hours is given up', async () => {
  const clock = { t: 1000 };
  const rig = setup({
    handlers: indexing({ status: () => ({ state: 'running' }) }),
    over: { now: () => clock.t },
  });
  const pending = knowledge.index('p1', '/work/api', { wait: true });
  await flush();
  await flush();
  clock.t += 3 * HOURS;
  const job = (await pending).job;
  assert.deepEqual([job.state, job.error], ['failed', 'codebase-memory-mcp did not finish within two hours']);
  assert.ok(rig.events.some((e) => e.reason === 'job'));
});

test('answers without a state CBM uses are ten strikes, and the job is then lost; a good answer resets them', async () => {
  let n = 0;
  const odd = setup({ handlers: indexing({ status: () => ({ state: 'weird' }) }) });
  const lost = await runJob(odd);
  assert.deepEqual([lost.state, lost.error], ['failed', 'codebase-memory-mcp lost track of the job (weird)']);
  assert.equal(odd.client.calls.filter((c) => c.args.status).length, 10);
  const none = setup({ handlers: indexing({ status: () => ({}) }) });
  assert.equal((await runJob(none)).error, 'codebase-memory-mcp lost track of the job');
  const mixed = setup({
    handlers: indexing({
      status: () => {
        n += 1;
        if (n === 20) return { state: 'succeeded' };
        return n === 10 ? { state: 'running' } : { state: 'weird' };
      },
    }),
  });
  assert.equal((await runJob(mixed)).state, 'succeeded');
  assert.equal(n, 20, 'nine strikes, a good answer, nine more: never ten in a row');
});

test('ten failed polls in a row fail the job with the last error; one success in between starts the count again', async () => {
  const failing = setup({
    handlers: indexing({
      status: () => {
        throw new Error('daemon gone');
      },
    }),
  });
  const job = await runJob(failing);
  assert.deepEqual([job.state, job.error], ['failed', 'daemon gone']);
  assert.equal(failing.client.calls.filter((c) => c.args.status).length, 10);
  let n = 0;
  const recovering = setup({
    handlers: indexing({
      status: () => {
        n += 1;
        if (n === 20) return { state: 'succeeded' };
        if (n % 5 === 0) return { state: 'running' };
        throw new Error('flaky');
      },
    }),
  });
  assert.equal((await runJob(recovering)).state, 'succeeded');
  assert.equal(n, 20);
});

test("a job that changes state keeps CBM's reason when it failed, and has none when it succeeded", async () => {
  const failing = setup({ handlers: indexing({ start: { state: 'queued' }, status: () => ({ state: 'failed', error: 'out of memory', message: 'ignored' }) }) });
  assert.deepEqual([(await runJob(failing)).state, (await runJob(failing)).error], ['failed', 'out of memory']);
  const messaged = setup({ handlers: indexing({ start: { state: 'queued' }, status: () => ({ state: 'cancelled', message: 'stopped by user' }) }) });
  assert.equal((await runJob(messaged)).error, 'stopped by user');
  const fine = setup({ handlers: indexing({ start: { state: 'queued' }, status: () => ({ state: 'succeeded', message: 'done in 3s' }) }) });
  assert.equal((await runJob(fine)).error, null);
  const steady = setup({ handlers: indexing({ start: { state: 'running' }, status: () => ({ state: 'running' }) }) });
  let polls = 0;
  steady.client.handlers.index_repository = (args) => {
    if (!args.status) return { state: 'running' };
    polls += 1;
    return { state: polls > 3 ? 'succeeded' : 'running' };
  };
  assert.equal((await runJob(steady)).state, 'succeeded');
});

// --- the project folder's graph, named by CBM ---

test("the project folder's first graph takes the name CBM gave it, in every project that has the folder and has no name for it yet", async () => {
  // CBM lists the graph only once it has made it.
  const graphs = [];
  const rig = setup({
    projects: { p1: [], p2: [] },
    projectExtra: { p1: { root: '/proj/shared' }, p2: { root: '/proj/shared' } },
    handlers: { ...indexing({ start: { state: 'succeeded' } }), list_projects: () => ({ projects: graphs, has_more: false }) },
  });
  // Another window of the app names the folder while CBM reads it.
  const read = rig.client.handlers.index_repository;
  rig.client.handlers.index_repository = (args) => {
    rig.db.setSetting('knowledge:p2', { names: { '/proj/shared': 'named-meanwhile' } });
    graphs.push({ name: 'proj-shared', root_path: '/proj/shared' });
    return read(args);
  };
  const job = (await knowledge.index('p1', '/proj/shared', { wait: true })).job;
  assert.equal(job.state, 'succeeded');
  assert.equal(knowledge.settingsFor('p1').names['/proj/shared'], 'proj-shared');
  assert.equal(knowledge.settingsFor('p2').names['/proj/shared'], 'named-meanwhile');
});

test('a project folder CBM did not list afterwards, or listed under a name that cannot be used, is a failed job', async () => {
  for (const graphs of [[], [{ name: 'bad name!', root_path: '/proj/one' }]]) {
    const { events } = setup({
      projects: { p1: [] },
      projectExtra: { p1: { root: '/proj/one' } },
      handlers: indexing({ start: { state: 'succeeded' }, graphs }),
    });
    const job = (await knowledge.index('p1', '/proj/one', { wait: true })).job;
    assert.deepEqual([job.state, job.error], ['failed', 'codebase-memory-mcp indexed the folder but lists no graph of it']);
    assert.ok(events.some((e) => e.reason === 'job'));
  }
});

// --- all the folders ---

test('indexAll reads every folder one after the other, and a folder that fails does not stop the rest', async () => {
  const warned = [];
  const { client } = setup({
    handlers: {
      ...indexing({ start: { state: 'succeeded' } }),
      index_repository: (args) => {
        if (args.repo_path === '/work/api' && !args.status) throw new Error('cannot read api');
        return { state: 'succeeded' };
      },
    },
    over: { log: { warn: (...a) => warned.push(a) } },
  });
  assert.deepEqual(await knowledge.indexAll('p1', { wait: true }), { ok: true, folders: 2 });
  assert.deepEqual(
    warned.find((w) => w[0] === '[knowledge] index failed'),
    ['[knowledge] index failed', '/work/api', 'cannot read api'],
  );
  assert.deepEqual(
    client.calls.filter((c) => c.tool === 'index_repository' && !c.args.status).map((c) => c.args.repo_path),
    ['/work/api', '/work/web'],
  );
  await assert.rejects(knowledge.indexAll('nope'), /Project not found/);
});

test('indexAll without wait answers at once and goes on in the background', async () => {
  const { client } = setup({ handlers: indexing({ start: { state: 'succeeded' } }) });
  assert.deepEqual(await knowledge.indexAll('p1'), { ok: true, folders: 2 });
  for (let i = 0; i < 50 && client.calls.filter((c) => c.tool === 'index_repository' && !c.args.status).length < 2; i++) await flush();
  assert.equal(client.calls.filter((c) => c.tool === 'index_repository' && !c.args.status).length, 2);
});

// --- links between folders ---

test('folders are linked only when two of them have a graph, and a folder with nothing to link to is skipped', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-link-')));
  try {
    const outer = path.join(dir, 'outer');
    const inner = path.join(outer, 'inner');
    const real = path.join(dir, 'real');
    fs.mkdirSync(inner, { recursive: true });
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'file'), '');
    // A .cbmignore that is a link cannot take a block: the overlap of outer and inner is reported instead.
    fs.symlinkSync(path.join(real, 'file'), path.join(outer, '.cbmignore'));
    const graphs = [
      { name: 'outer', root_path: outer },
      { name: 'inner', root_path: inner },
    ];
    const { db, client } = setup({ projects: { p1: [outer, inner] }, handlers: { list_projects: listed(...graphs) } });
    db.setSetting('knowledge:p1', { enabled: true, names: { [outer]: 'outer', [inner]: 'inner' }, indexed: { [outer]: true, [inner]: true } });
    await knowledge.reconcileExclusions();
    await assert.rejects(knowledge.linkCrossRepo('p1'), /No folder could be linked: codebase-memory-mcp did not answer/);
    assert.equal(
      client.calls.some((c) => c.args.mode === 'cross-repo-intelligence'),
      false,
    );
    // One folder named and indexed, the other not listed by CBM: nothing to link.
    const lonely = setup({ projects: { p1: [outer, inner] }, handlers: { list_projects: listed(graphs[0]) } });
    lonely.db.setSetting('knowledge:p1', { names: { [outer]: 'outer', [inner]: 'inner' }, indexed: { [outer]: true, [inner]: true } });
    assert.deepEqual(await knowledge.linkCrossRepo('p1'), { ok: true, linked: 0 });
    const few = setup({ projects: { p1: [outer] }, handlers: { list_projects: listed(graphs[0]) } });
    few.db.setSetting('knowledge:p1', { names: { [outer]: 'outer' }, indexed: { [outer]: true } });
    assert.deepEqual(await knowledge.linkCrossRepo('p1'), { ok: true, linked: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a link that fails for every folder says why, whatever was thrown', async () => {
  for (const [thrown, text] of [
    [new Error('timed out'), 'timed out'],
    ['plain text', 'plain text'],
    [{ code: 'x' }, '[object Object]'],
  ]) {
    const { db } = setup({
      handlers: {
        list_projects: listed({ name: 'api', root_path: '/work/api' }, { name: 'web', root_path: '/work/web' }),
        index_repository: () => {
          throw thrown;
        },
      },
    });
    db.setSetting('knowledge:p1', { names: { '/work/api': 'api', '/work/web': 'web' }, indexed: { '/work/api': true, '/work/web': true } });
    await assert.rejects(knowledge.linkCrossRepo('p1'), (err) => err.message === `No folder could be linked: ${text}`);
    assert.equal(Object.keys(db.getSetting('knowledge-link-errors:p1')).length, 2);
  }
});

// --- the git watch and the refresh ---

test('a session that ends in a project with no folder of its own, or no project at all, refreshes nothing', () => {
  setup();
  assert.equal(knowledge.sessionEnded(null), false);
  assert.equal(knowledge.sessionEnded(undefined), false);
  assert.equal(knowledge.sessionEnded('p1'), false);
});

test('the git watch is asked for each indexed folder, and one that cannot be watched does not stop the others', async () => {
  const watched = [];
  const { db } = setup({
    over: {
      watchRepo: (folder) => {
        watched.push(folder);
        if (folder === '/work/api') throw new Error('no watcher');
        return Promise.reject(new Error('stopped'));
      },
    },
  });
  db.setSetting('knowledge:p1', { enabled: true, names: { '/work/api': 'api', '/work/web': 'web' }, indexed: { '/work/api': true, '/work/web': true } });
  assert.deepEqual(knowledge.watchEnabledFolders(), ['/work/api', '/work/web']);
  await flush();
  assert.deepEqual(watched, ['/work/api', '/work/web']);
  setup();
  assert.deepEqual(knowledge.watchEnabledFolders(), [], 'without a watcher there is nothing to keep');
});

test('startWatching keeps the watch alive on a timer, once, and stopWatching ends it', () => {
  const watched = [];
  const { db } = setup({
    over: {
      watchRepo: (folder) => {
        watched.push(folder);
      },
    },
  });
  db.setSetting('knowledge:p1', { enabled: true, names: { '/work/api': 'api' }, indexed: { '/work/api': true } });
  knowledge.stopWatching();
  try {
    knowledge.startWatching();
    knowledge.startWatching();
    assert.deepEqual(watched, ['/work/api', '/work/api']);
  } finally {
    knowledge.stopWatching();
    knowledge.stopWatching();
  }
});

test('a folder that changed without a project or a folder is ignored', () => {
  const { events } = setup();
  for (const change of [undefined, {}, { projectId: 'p1' }, { projectId: 'p1', folder: {} }, { projectId: 'p1', folder: { path: 5 } }, { folder: { path: '/x' } }]) {
    assert.equal(knowledge.folderChanged(change), undefined);
  }
  assert.deepEqual(events, []);
});

// --- what a folder that went away leaves ---

test('a folder that had no name leaves nothing to delete', async () => {
  const { client } = setup();
  assert.deepEqual(await knowledge.forgetFolder('p1', '/work/none'), { ok: true, name: null, deleted: false });
  assert.deepEqual(client.calls, []);
});

test('the sweep deletes the graphs whose delete failed before, skips what is not a graph name, and drops a name a folder took again', async () => {
  const { db, client } = setup({ handlers: { delete_project: () => ({ ok: true }) } });
  db.setSetting('knowledge-orphans', [null, { name: 'bad name!' }, { name: 'nopath', path: 5 }, { name: 'gone', path: '/work/gone' }, { name: 'in-use', path: '/work/api' }]);
  db.setSetting('knowledge:p1', { names: { '/work/api': 'in-use' } });
  assert.deepEqual(await knowledge.sweepOrphans(), { ok: true, deleted: 2 });
  assert.deepEqual(client.calls.map((c) => c.args.project).sort(), ['gone', 'nopath']);
  assert.deepEqual(db.getSetting('knowledge-orphans'), []);
  db.setSetting('knowledge-orphans', { not: 'a list' });
  assert.deepEqual(await knowledge.sweepOrphans(), { ok: true, deleted: 0 });
});

test("the sweep of the app's own graphs does nothing when its folder is gone by the time it runs", async () => {
  let asked = 0;
  const { db, client } = setup({
    handlers: { delete_project: () => ({ ok: true }), list_projects: listed({ name: 'app-cbm', root_path: '/data/cbm' }) },
    over: {
      cbmDir: () => {
        asked += 1;
        return asked === 1 ? '/data/cbm' : null;
      },
    },
  });
  assert.deepEqual(await knowledge.sweepOrphans(), { ok: true, deleted: 0 });
  assert.deepEqual(client.calls, []);
  assert.equal(db.getSetting('knowledge-app-graphs-swept'), null);
});
