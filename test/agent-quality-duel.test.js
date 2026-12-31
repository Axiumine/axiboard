// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The same work given to two agents (src/main/agents/quality/duel.ts): what starts and what does not, a second run that
// fails, the comparison of the two worktrees with their cost, and "Keep this one".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { agent, qualityWorld, runGit, git, makeRepo, ownGitConfig, write } = require('../testing/agent-quality-world');
const paths = require('../testing/paths');

const duels = require(paths.file('src/main/agents/quality/duel.ts'));
const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));

ownGitConfig();

const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

function world({ profiles, failOn } = {}) {
  const base = qualityWorld(profiles);
  const activity = new ActivityStore(base.database);
  const repo = makeRepo();
  const started = [];
  const archived = [];
  const running = new Set();
  const deps = {
    store: base.store,
    db: base.database,
    git: runGit,
    profile: base.profile,
    repositories: (id) =>
      new Map([
        ['p1', [repo.root, '/second']],
        ['none', []],
      ]).get(id) ?? null,
    startRun: async (run) => {
      if (run.profile.id === failOn) throw new Error('no quota');
      const worktreePath = path.join(repo.base, run.branch.replace('/', '-'));
      git(repo.root, 'worktree', 'add', '--quiet', '-b', run.branch, worktreePath);
      started.push({ ...run, worktreePath });
      return { sessionId: `s-${run.profile.id}`, worktreePath };
    },
    isRunning: (id) => running.has(id),
    archive: (id) => archived.push(id),
    now: base.now,
    newId: base.newId,
  };
  return { ...base, activity, repo, deps, started, archived, running };
}

const request = (more = {}) => ({ projectId: 'p1', title: '  Add the Filter, please!  ', prompt: 'Add a filter.', profileIds: ['a', 'b'], ...more });

test('two agents start in worktrees of their own, on branches named after the work', async () => {
  const w = world();
  assert.deepEqual(await duels.startDuel(w.deps, request()), { sessionId: 's-a' });
  assert.deepEqual(
    w.started.map((run) => [run.profile.id, run.branch, run.root, run.prompt, run.projectId]),
    [
      ['a', 'try/add-the-filter-please-id-0-a', w.repo.root, 'Add a filter.', 'p1'],
      ['b', 'try/add-the-filter-please-id-0-b', w.repo.root, 'Add a filter.', 'p1'],
    ],
  );
  const duel = w.store.duelOfSession('s-b');
  assert.deepEqual([duel.title, duel.kept, duel.runs.map((run) => run.cli)], ['Add the Filter, please!', null, ['claude', 'codex']]);
});

test('with no title the prompt names it, cut short, and a title with no letters is called work', async () => {
  const w = world();
  await duels.startDuel(w.deps, request({ title: ' ', prompt: `${'x'.repeat(200)}` }));
  assert.equal(w.store.duelOfSession('s-a').title.length, 120);
  assert.match(w.started[0].branch, /^try\/x{30}-/);
  const other = world();
  await duels.startDuel(other.deps, request({ title: undefined, prompt: '¿¡!', folder: other.repo.root }));
  assert.match(other.started[0].branch, /^try\/work-id-0-a$/);
});

test('nothing starts without a project, a repository of it, a prompt and two agents that can start', async () => {
  const w = world({ profiles: [agent('a'), agent('b'), agent('old', { status: 'archived' }), agent('new', { approved: false })] });
  const refused = async (change, message) => assert.rejects(duels.startDuel(w.deps, request(change)), message);
  await refused({ projectId: 'zz' }, /no such project/);
  await refused({ projectId: 3 }, /no such project/);
  await refused({ projectId: 'none' }, /needs a git repository/);
  await refused({ folder: '/etc' }, /needs a git repository/);
  await refused({ prompt: '   ' }, /nothing to do/);
  await refused({ prompt: 4 }, /nothing to do/);
  await refused({ prompt: 'x'.repeat(100_001) }, /nothing to do/);
  for (const profileIds of [['a', 'a'], ['a'], ['a', 'b', 'old'], ['a', 'old'], ['a', 'new'], ['a', 'gone'], ['a', 5], 'a,b']) {
    await refused({ profileIds }, /two different agents/);
  }
  assert.equal(w.started.length, 0);
});

test('when the second cannot start the first is kept and the user is told it stays', async () => {
  const w = world({ failOn: 'b' });
  await assert.rejects(duels.startDuel(w.deps, request()), /^Error: Agent b could not start: no quota The first session was started, and its worktree stays\.$/);
  assert.equal(w.store.duelOfSession('s-a').runs.length, 1);
  const none = world({ failOn: 'a' });
  await assert.rejects(duels.startDuel(none.deps, request()), /^Error: Agent a could not start: no quota$/);
  assert.equal(none.started.length, 0);
  assert.equal(none.database.prepare('SELECT COUNT(*) AS n FROM agent_duels').get().n, 0);
});

const usage = (at, costUsd) => ({ kind: 'usage', at, model: 'some-model', responses: 1, costUsd, tokens: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40, cacheWriteLong: 50 } });

/** The tokens of one answer of a session, as the indexing of its transcript keeps them. */
function spent(w, sessionId, events) {
  const cursor = w.activity.open(`/t/${sessionId}`, { sessionId, agent: null, head: 'h', size: 1000 });
  w.activity.commit({ ...cursor, offset: 1, stamp: 's', state: 'null' }, { sessionId, cli: 'claude', projectPath: '/p', title: 't' }, events);
}

test('the two sides show what changed, what to look at and what it cost, with secrets masked', async () => {
  const w = world();
  await duels.startDuel(w.deps, request());
  const [one, two] = w.started;
  write(one.worktreePath, { '.github/workflows/ci.yml': 'on: push\n', '.env': 'PASSWORD=hunter2hunter2\n', 'key.txt': `${TOKEN}\n` });
  write(two.worktreePath, { 'a.txt': 'two\n' });
  spent(w, 's-a', [usage('2026-03-01T10:00:00.000Z', 0.25)]);
  spent(w, 's-b', [usage('2026-03-01T10:00:00.000Z', null)]);
  w.running.add('s-b');
  const view = await duels.duelOf(w.deps, 's-b');
  const [a, b] = view.sides;
  assert.deepEqual([view.title, view.kept, a.running, b.running], ['Add the Filter, please!', null, false, true]);
  assert.deepEqual([a.tokens, a.costUsd, b.tokens, b.costUsd], [150, 0.25, 150, null]);
  assert.deepEqual(a.files.map((file) => file.path).sort(), ['.env', '.github/workflows/ci.yml', 'key.txt']);
  assert.ok(a.risks.some((risk) => /CI or workflow/.test(risk)));
  assert.doesNotMatch(a.diff, /hunter2/);
  assert.ok(!a.diff.includes(TOKEN));
  assert.match(b.diff, /\+two/);
  assert.deepEqual(b.files, [{ path: 'a.txt', added: 1, removed: 1 }]);
});

test('a side with no usage costs nothing known, and one whose worktree is gone says so', async () => {
  const w = world();
  await duels.startDuel(w.deps, request());
  git(w.repo.root, 'worktree', 'remove', '--force', w.started[1].worktreePath);
  const [a, b] = (await duels.duelOf(w.deps, 's-a')).sides;
  assert.deepEqual([a.tokens, a.costUsd, a.diff, a.files], [0, null, '', []]);
  assert.deepEqual([b.files, b.diff], [[], '']);
  assert.match(b.risks[0], /^Its worktree cannot be read: /);
  assert.equal(await duels.duelOf(w.deps, 'none'), null);
  assert.equal(await duels.duelOf(w.deps, null), null);
});

test('"Keep this one" archives the other session alone, and an unknown try or side changes nothing', async () => {
  const w = world();
  await duels.startDuel(w.deps, request());
  const { id } = w.store.duelOfSession('s-a');
  for (const [duelId, slot] of [
    ['none', 0],
    [7, 0],
    [id, 2],
    [id, '1'],
  ])
    assert.throws(() => duels.keepDuel(w.deps, duelId, slot), /no such try/);
  assert.deepEqual(w.archived, []);
  duels.keepDuel(w.deps, id, 1);
  assert.deepEqual(w.archived, ['s-a']);
  assert.equal(w.store.duel(id).kept, 1);
});
