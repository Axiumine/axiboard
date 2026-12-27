// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab reads of a project's merge queue (src/main/merge-queue/tab-state.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ownGitConfig, git, makeRepo, memoryStore } = require('../testing/merge-queue-repo');
const { fakeHost } = require('../testing/merge-queue-sessions');
const { queueLog, queueSetup, queueState } = require('../src/main/merge-queue/tab-state');
const { MAX_OVER } = require('../src/main/merge-queue/native/store');
const { runGit } = require('../src/main/factory/git-run');

ownGitConfig();

const entry = (id, state, more = {}) => ({
  id,
  name: id,
  title: `feat: ${id}`,
  branch: id,
  commit: null,
  state,
  reason: null,
  summary: null,
  submittedAt: 10,
  finishedAt: null,
  landedCommit: null,
  verifySeconds: null,
  submittedBy: null,
  session: null,
  after: [],
  owner: null,
  ownerExpiresAt: null,
  ...more,
});

const card = (more = {}) => ({
  entryId: 'x',
  name: 'x',
  reason: 'check-failed',
  gate: 'check',
  exitCode: 1,
  summary: 'the check failed',
  log: '',
  failedTest: 'adds',
  commit: null,
  baseCommit: null,
  branch: null,
  logPath: null,
  session: null,
  owner: null,
  ownerExpiresAt: null,
  at: 1,
  ...more,
});

const status = (more = {}) => ({
  targetBranch: 'main',
  targetCommit: null,
  behindTarget: 0,
  paused: false,
  entries: [],
  batch: null,
  blocked: [],
  ...more,
});

function world(view, cards = {}) {
  const host = fakeHost();
  const asked = [];
  const deps = {
    host,
    fixers: { fixOf: (_root, one) => cards.fixes?.[one.id] ?? null, auto: () => cards.auto === true },
    service: {
      view: () => ({ enabled: true, repository: '/repo', landing: 'direct', strategy: 'merge', unsupported: null, ...view }),
      repositories: async () => [],
      sharing: () => cards.sharing ?? [],
    },
    engine: {
      failures: async (root, { entryId }) => {
        asked.push(entryId);
        if (cards[entryId] instanceof Error) throw cards[entryId];
        return cards[entryId] ? [cards[entryId]] : [];
      },
    },
  };
  return { deps, host, asked };
}

test('a queue that is off says so, and nothing else is asked', async () => {
  const { deps, asked } = world({ enabled: false, repository: null });
  assert.deepEqual(await queueState(deps, 'p'), {
    enabled: false,
    unsupported: null,
    repository: null,
    landing: 'direct',
    target: null,
    paused: false,
    drain: 'idle',
    problem: null,
    mainFolder: null,
    check: null,
    items: [],
    autoFixer: false,
    sharedWith: [],
  });
  assert.deepEqual(asked, []);
});

test('a queue on the engine of the app says so', async () => {
  assert.equal((await queueState(world({ engine: 'native' }).deps, 'p')).ownEngine, true);
  assert.equal('ownEngine' in (await queueState(world({}).deps, 'p')), false);
});

test('each entry says who sent it and since when, and a session is found by its squad or its link', async () => {
  const entries = [entry('a', 'queued', { submittedBy: 'api@squad1' }), entry('b', 'verifying', { submittedBy: 'gone@squad1', session: 'axiboard://session/s9' }), entry('c', 'landed', { submittedBy: 'someone', finishedAt: 30 }), entry('d', 'unknown'), entry('e', 'queued', { title: null })];
  const { deps, host } = world({ status: status({ entries, blocked: [{ id: 'e', blockedBy: 'a' }], paused: true }), drain: 'running', problem: 'slow', mainFolder: { state: 'dirty', message: 'not updated' } });
  host.rows.set('s1', { sessionId: 's1', squadId: 'squad1', squadName: 'api' });
  const state = await queueState(deps, 'p');
  assert.deepEqual(
    state.items.map((item) => [item.id, item.state, item.sender, item.sessionId, item.since, item.blockedBy, item.title]),
    [
      ['a', 'queued', 'api', 's1', 10, null, 'feat: a'],
      ['b', 'verifying', 'gone', 's9', 10, null, 'feat: b'],
      ['c', 'landed', 'someone', null, 30, null, 'feat: c'],
      ['e', 'queued', null, null, 10, 'a', 'e'],
    ],
  );
  assert.deepEqual([state.paused, state.drain, state.problem, state.mainFolder, state.target], [true, 'running', 'slow', 'not updated', 'main']);
});

test('a main folder that is up to date is not mentioned, and only the last entries that landed are listed', async () => {
  const entries = Array.from({ length: 14 }, (_, index) => entry(`l${index}`, 'landed', { finishedAt: index < 2 ? null : 100 + index }));
  const { deps } = world({ status: status({ entries }), mainFolder: { state: 'synced', message: null } });
  const state = await queueState(deps, 'p');
  assert.equal(state.mainFolder, null);
  assert.deepEqual(
    state.items.map((item) => item.id),
    entries.slice(4).map((one) => one.id),
  );
});

test('a rejected entry carries why, with the files in conflict; a withdrawn one is not listed', async () => {
  const entries = [entry('a', 'rejected', { reason: 'conflict', finishedAt: 20 }), entry('b', 'rejected', { reason: 'check-failed', summary: 'kept by the queue' }), entry('c', 'rejected', { reason: 'cancelled' }), entry('d', 'rejected', { reason: null }), entry('e', 'rejected', { reason: 'timeout' })];
  const { deps, asked } = world(
    { status: status({ entries }) },
    {
      a: card({ reason: 'conflict', summary: 'rebase conflict in a.txt, src/b.js', failedTest: null }),
      b: card({ logPath: '/logs/b.log' }),
      e: new Error('the program failed'),
    },
  );
  const state = await queueState(deps, 'p');
  assert.deepEqual(state.items[0].failure, { reason: 'conflict', summary: 'rebase conflict in a.txt, src/b.js', gate: 'check', failedTest: null, files: ['a.txt', 'src/b.js'], hasLog: false, retry: true });
  assert.deepEqual(state.items[1].failure, { reason: 'check-failed', summary: 'the check failed', gate: 'check', failedTest: 'adds', files: [], hasLog: true, retry: true });
  assert.deepEqual(
    state.items.map((item) => item.id),
    ['a', 'b', 'd', 'e'],
  );
  assert.deepEqual(state.items[2].failure, { reason: 'unknown', summary: '', gate: null, failedTest: null, files: [], hasLog: false, retry: true });
  assert.deepEqual(state.items[3].failure, { reason: 'timeout', summary: '', gate: null, failedTest: null, files: [], hasLog: false, retry: true });
  assert.deepEqual(asked, ['a', 'b', 'd', 'e']);
});

const leaf = (entries, outcome) => ({ entries, outcome, children: [] });

test('the batch being verified, and where the search for the failing commit is', async () => {
  const batch = { number: 2, entries: ['a', 'b', 'c', 'd'], baseCommit: null, startedAt: 5, currentGate: 'check', gates: [], bisection: leaf(['a'], 'testing') };
  const whole = world({ status: status({ batch }) });
  assert.deepEqual((await queueState(whole.deps, 'p')).check, { step: 'check', startedAt: 5, entries: ['a', 'b', 'c', 'd'], search: null });
  const bisection = {
    entries: batch.entries,
    outcome: 'split',
    children: [{ entries: ['a', 'b'], outcome: 'split', children: [leaf(['a'], 'landed'), leaf(['b'], 'rejected')] }, leaf(['c'], 'testing'), leaf(['d'], 'other')],
  };
  const split = world({ status: status({ batch: { ...batch, bisection } }) });
  assert.deepEqual((await queueState(split.deps, 'p')).check.search, { testing: ['c'], passed: ['a'], failed: ['b'], waiting: ['d'] });
  const none = world({ status: status({ batch: { ...batch, bisection: null } }) });
  assert.equal((await queueState(none.deps, 'p')).check.search, null);
});

test('the log of a rejected entry: its end, without colour codes, or why there is none', async () => {
  const repo = makeRepo();
  const file = path.join(repo.base, 'check.log');
  fs.writeFileSync(file, `${'x'.repeat(100_000)}\n\x1b[31mnot ok\x1b[0m\n`);
  const { deps } = world({}, { a: card({ logPath: file }), b: card(), c: card({ logPath: path.join(repo.base, 'gone.log') }) });
  const { text } = await queueLog(deps, 'p', 'a');
  assert.equal(text.length, 64 * 1024);
  assert.ok(text.endsWith('\nnot ok\n'));
  assert.deepEqual(await queueLog(deps, 'p', 'b'), { error: 'There is no log for this entry.' });
  assert.deepEqual(await queueLog(deps, 'p', 'z'), { error: 'There is no log for this entry.' });
  assert.deepEqual(await queueLog(deps, 'p', 'c'), { error: 'The log is not there any more.' });
  const off = world({ enabled: false, repository: null });
  assert.deepEqual(await queueLog(off.deps, 'p', 'a'), { error: 'The merge queue of this project is not on.' });
});

test('before it is turned on: the program, and what each repository would meet', async () => {
  const repo = makeRepo({ 'a.txt': 'one\n', 'package.json': '{"scripts":{"test":"node --test"}}\n' });
  const other = makeRepo();
  fs.writeFileSync(path.join(other.root, '.mq.toml'), '');
  git(other.root, 'config', 'core.hooksPath', 'hooks');
  git(other.root, 'remote', 'set-head', 'origin', '--delete');
  git(other.root, 'remote', 'set-url', 'origin', path.join(other.base, 'nowhere'));
  const deps = {
    git: runGit,
    store: memoryStore(),
    program: () => '/usr/bin/git-mq',
    platform: 'darwin',
    service: { repositories: async () => [repo.root, other.root, path.join(repo.base, 'gone')], sharing: () => [] },
    checkCommand: (projectId, root) => (root === other.root ? 'sh check.sh' : ''),
  };
  const setup = await queueSetup(deps, 'p');
  assert.equal(setup.installed, true);
  assert.match(setup.installCommand, /^cargo install --git .* --rev [0-9a-f]{40} --locked$/);
  assert.equal(setup.integrationBranch, 'merge-queue');
  assert.deepEqual(
    setup.repositories.map(({ root, branch, check, ownConfig }) => ({ root, branch, check, ownConfig })),
    [
      { root: repo.root, branch: 'main', check: 'npm test', ownConfig: null },
      { root: other.root, branch: null, check: 'sh check.sh', ownConfig: '' },
    ],
  );
  assert.equal(setup.repositories[0].noHooks, null);
  assert.match(setup.repositories[1].noHooks, /core\.hooksPath/);
  const without = await queueSetup({ ...deps, program: () => null, service: { repositories: async () => [], sharing: () => [] } }, 'p');
  assert.deepEqual([without.installed, without.repositories], [false, []]);
  const windows = await queueSetup({ ...deps, program: () => null, platform: 'win32', service: { repositories: async () => [repo.root], sharing: () => [] } }, 'p');
  assert.deepEqual([windows.installed, windows.repositories[0].noHooks], [true, null]);
});

test('a rejected entry carries what is known of its fixer, and the choice of the project is said', async () => {
  const entries = [entry('a', 'rejected', { reason: 'check-failed' }), entry('b', 'queued')];
  const { deps } = world({ status: status({ entries }) }, { fixes: { a: { sessionId: null, offered: true } }, auto: true });
  const state = await queueState(deps, 'p');
  assert.equal(state.autoFixer, true);
  assert.deepEqual(
    state.items.map((item) => item.fix),
    [{ sessionId: null, offered: true }, undefined],
  );
});

test('what landed today is counted, and is at least that many when the engine of the app remembers no more', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 24, 12).getTime() });
  const landed = (count) => Array.from({ length: count }, (_, i) => entry(`e${i}`, 'landed', { finishedAt: Date.now() - i }));
  const countOf = async (engine, count) => {
    const { landedToday } = await queueState(world({ engine, status: status({ entries: landed(count) }) }).deps, 'p');
    return [landedToday.count, landedToday.isLeast === true];
  };
  assert.deepEqual(await countOf('native', MAX_OVER), [MAX_OVER, true]);
  assert.deepEqual(await countOf('native', 3), [3, false]);
  assert.deepEqual(await countOf('git-mq', MAX_OVER), [MAX_OVER, false]);
});
