// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight as the app does it (agents/unattended-night.ts): the refusals, the worktree and the session of one
// item, and what is left behind when the start does not work.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { unattendedDatabase, nightItem } = require('./helpers/unattended-db');

const src = (name) => require(paths.file(`src/main/agents/${name}`));
const { choicesOf, entryGone, handOver, nightViews, startNightItem } = src('unattended-night.ts');
const { NightShift } = src('night-shift.ts');
const { NightStore } = src('night-store.ts');

const PROFILE = { id: 'p1', name: 'Builder', cli: 'codex', approved: true, status: 'active' };
const REPOSITORY = '/work/shop';

function world(more = {}) {
  const w = { profiles: { p1: PROFILE }, repositories: [{ path: REPOSITORY, name: 'shop' }], launches: [], removed: [], made: [], factory: new Set(), launched: { sessionId: 's1' }, kept: null };
  w.plan = { todos: [{ id: 't1', text: 'Fix the cart', done: false }], phases: [] };
  w.postCreate = {};
  w.deps = {
    projects: () => [{ id: 'shop', name: 'Fernwood Shop', root: '/work/shop-root' }],
    repositories: () => w.repositories,
    removeWorktree: async (projectId, path) => {
      w.removed.push([projectId, path]);
      return w.kept;
    },
    plan: () => w.plan,
    factoryKeys: () => w.factory,
    profile: (id) => w.profiles[id] ?? null,
    createWorktree: async (projectId, spec) => {
      w.made.push([projectId, spec]);
      return { worktree: { path: '/work/wt', branch: spec.branch, mainPath: REPOSITORY }, ...w.postCreate };
    },
    launcher: {
      launch: async (spec, trusted) => {
        w.launches.push([spec, trusted]);
        return typeof w.launched === 'function' ? w.launched() : w.launched;
      },
      defaultOptions: (root) => ({ from: root }),
    },
    now: () => 1000,
    newId: (() => {
      let n = 0;
      return () => `id${n++}`;
    })(),
    ...more,
  };
  const store = new NightStore(unattendedDatabase());
  w.night = new NightShift({ store, now: () => 1000, changed: () => {}, log: { error: () => {} } });
  return w;
}

const request = (more = {}) => ({ projectId: 'shop', profileId: 'p1', entryIds: ['t1'], startAt: 1000, until: 5000, parallel: 1, ...more });

test('what was chosen goes in the queue with the only repository, and cannot be handed over twice', () => {
  const w = world();
  assert.deepEqual(handOver(w.deps, w.night, request()), { ok: true, queued: 1 });
  assert.equal(w.night.list()[0].repository, REPOSITORY);
  assert.equal(choicesOf(w.deps, w.night, 'shop').entries[0].taken, 'Already handed over.');
  assert.deepEqual(handOver(w.deps, w.night, request()), { error: 'Nothing of what you chose can be handed over now.' });
  w.night.cancel(w.night.list()[0].id);
  assert.equal(choicesOf(w.deps, w.night, 'shop').entries[0].taken, '', 'what was taken back is free again');
});

test('with two repositories the one named is used, and one that is not of the project is refused', () => {
  const w = world();
  w.repositories = [...w.repositories, { path: '/work/api', name: 'api' }];
  assert.deepEqual(handOver(w.deps, w.night, request({ repository: '/etc' })), { error: 'That repository is not one of the project.' });
  assert.deepEqual(handOver(w.deps, w.night, request({ repository: '/work/api' })), { ok: true, queued: 1 });
  assert.equal(w.night.list()[0].repository, '/work/api');
});

test('nothing is queued for a bad request, an unusable agent, no repository or a plan that cannot be read', () => {
  const w = world();
  assert.match(handOver(w.deps, w.night, {}).error, /Choose what to hand over/);
  assert.deepEqual(handOver(w.deps, w.night, request({ profileId: 'gone' })), { error: 'The agent was deleted.' });
  for (const change of [{ approved: false }, { status: 'archived' }]) {
    w.profiles.p1 = { ...PROFILE, ...change };
    assert.deepEqual(handOver(w.deps, w.night, request()), { error: 'The agent Builder is archived or waits for your approval.' });
  }
  w.profiles.p1 = PROFILE;
  w.plan = { error: 'The plan cannot be read.' };
  assert.deepEqual(handOver(w.deps, w.night, request()), { error: 'The plan cannot be read.' });
  w.repositories = [];
  assert.match(handOver(w.deps, w.night, request()).error, /no repository/);
  assert.deepEqual(w.night.list(), []);
});

test('an entry is gone when it was ticked, deleted or taken by the factory, and not when the plan cannot be read', () => {
  const w = world();
  const item = { projectId: 'shop', entryId: 't1' };
  assert.equal(entryGone(w.deps, item), null);
  w.factory = new Set(['todo:t1']);
  assert.equal(entryGone(w.deps, item), 'The software factory has it.');
  w.plan = { todos: [], phases: [] };
  assert.equal(entryGone(w.deps, item), 'Done or deleted since it was handed over.');
  w.plan = { error: 'locked' };
  assert.equal(entryGone(w.deps, item), null);
});

test('a window is told the names of the project and the agent, or that they are gone', () => {
  const w = world();
  const [kept, gone] = nightViews(w.deps, [nightItem({ repository: '/secret/path' }), nightItem({ id: 'n2', projectId: 'x', profileId: 'y' })]);
  assert.deepEqual([kept.project, kept.agent], ['Fernwood Shop', 'Builder']);
  assert.deepEqual([gone.project, gone.agent], ['A project that is gone', 'A deleted agent']);
  assert.equal('repository' in kept, false);
  assert.equal('entryId' in kept, false);
});

test('an item starts in a worktree and a branch of its own, as its agent, with the text of the item', async () => {
  const w = world();
  const item = nightItem({ id: 'abcdef99' });
  assert.deepEqual(await startNightItem(w.deps, item), { sessionId: 's1', branch: 'night/fix-the-cart-abcdef' });
  assert.deepEqual(w.made, [['shop', { repoPath: REPOSITORY, mode: 'new', branch: 'night/fix-the-cart-abcdef', attach: true }]]);
  const [[spec, trusted]] = w.launches;
  assert.deepEqual([spec.mode, spec.projectPath, spec.projectId, spec.runtime], ['new', '/work/wt', 'shop', 'codex']);
  assert.deepEqual(spec.options, { from: '/work/shop-root', runtime: 'codex', agentProfileId: 'p1', agentHow: 'started' });
  assert.match(spec.initialPrompt, /^Task:\nThis todo was handed to you/);
  assert.deepEqual(trusted, {});
  assert.deepEqual(w.removed, []);
});

test('the worktree is told of as soon as it is there, before the session starts in it', async () => {
  const w = world();
  const told = [];
  w.launched = () => {
    told.push('launch');
    return { sessionId: 's1' };
  };
  await startNightItem(w.deps, nightItem({ id: 'abcdef99' }), (place) => told.push(place));
  assert.deepEqual(told, [{ path: '/work/wt', branch: 'night/fix-the-cart-abcdef' }, 'launch']);
});

test('the post-create command goes with the session where the project says so for agents', async () => {
  const w = world();
  w.postCreate = { postCreateCmd: 'npm ci', postCreateForAgents: true };
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'linux' });
  try {
    await startNightItem(w.deps, nightItem({ profileId: 'p1' }));
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
  const [[spec, trusted]] = w.launches;
  // OpenCode and Windows run none; this agent is Codex on Linux.
  assert.equal(trusted.setup.command, 'npm ci');
  assert.match(spec.initialPrompt, /AXIBOARD_POST_CREATE_EXIT/);
});

const cannot = [
  ['the agent was deleted', (w) => delete w.profiles.p1, 'The agent was deleted.'],
  ['the agent is archived', (w) => (w.profiles.p1 = { ...PROFILE, status: 'archived' }), 'The agent Builder is archived or waits for your approval.'],
  ['the project is gone', (w) => (w.deps.projects = () => []), 'The project is gone.'],
  ['the repository was detached', (w) => (w.repositories = []), 'The repository is not one of the project any more.'],
  ['git makes no worktree', (w) => (w.deps.createWorktree = async () => ({ error: 'The branch exists.' })), 'The branch exists.'],
  ['the folder is no repository', (w) => (w.deps.createWorktree = () => Promise.reject(new Error('not a repository'))), 'A worktree needs a project folder that is a git repository.'],
];
for (const [name, arrange, error] of cannot) {
  test(`nothing is launched when ${name}`, async () => {
    const w = world();
    arrange(w);
    assert.deepEqual(await startNightItem(w.deps, nightItem()), { error });
    assert.deepEqual([w.launches, w.removed], [[], []]);
  });
}

test('an answer of the worktree code that is not one is thrown, not taken for a refusal', async () => {
  const w = world({ createWorktree: async () => ({}) });
  await assert.rejects(startNightItem(w.deps, nightItem()), TypeError);
});

test('a session that does not start takes its worktree away, and says where it is when it could not', async () => {
  const w = world();
  w.launched = { error: 'No CLI.' };
  assert.deepEqual(await startNightItem(w.deps, nightItem()), { error: 'No CLI.' });
  assert.deepEqual(w.removed, [['shop', '/work/wt']]);
  w.launched = {};
  w.kept = 'it has changes.';
  assert.deepEqual(await startNightItem(w.deps, nightItem()), { error: 'The session did not start. Its worktree /work/wt was kept: it has changes.' });
});

test('a launch that throws takes the worktree away too, and a worktree that stays is named to the user', async () => {
  const w = world();
  w.launched = () => Promise.reject(new Error('spawn failed'));
  await assert.rejects(startNightItem(w.deps, nightItem()), /spawn failed/);
  assert.equal(w.removed.length, 1);
  w.kept = 'it is locked.';
  assert.deepEqual(await startNightItem(w.deps, nightItem()), { error: 'spawn failed Its worktree /work/wt was kept: it is locked.' });
});
