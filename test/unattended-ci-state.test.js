// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks of a branch or a pull request as a wait asks about them (src/main/agents/ci-state.ts), with GitHub and
// GitLab stood in for.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const world = { repo: null, answer: null, target: null, rest: null, asked: [] };
function standIn(file, exports) {
  const id = paths.file(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
standIn('src/main/pull-requests.ts', {
  resolveRepo: async () => world.repo,
  graphql: async (repository, query, variables) => {
    world.asked.push(variables);
    return world.answer;
  },
});
standIn('src/main/gitlab/mr-target.ts', { targetFor: async () => ({ target: world.target }) });
standIn('src/main/gitlab/api.ts', {
  projectEndpoint: (target, rest) => rest,
  restGet: async (target, endpoint) => {
    world.asked.push(endpoint);
    return world.rest;
  },
});

const { githubState, gitlabState, checksReader } = require(paths.file('src/main/agents/ci-state.ts'));

const commit = (state) => ({ statusCheckRollup: state === undefined ? null : { state } });
const branchRef = (target) => ({ ref: { target } });
const pull = (one) => ({ pullRequest: { commits: { nodes: [{ commit: one }] } } });

test("GitHub's words for the checks, of a branch and of a pull request", () => {
  const states = ['SUCCESS', 'FAILURE', 'ERROR', 'PENDING', 'EXPECTED'].map((state) => githubState(branchRef(commit(state)), { branch: 'b' }));
  assert.deepEqual(states, ['success', 'failure', 'failure', 'pending', 'pending']);
  assert.equal(githubState(branchRef(commit()), { branch: 'b' }), 'none');
  assert.equal(githubState(pull(commit('SUCCESS')), { pullRequest: 4 }), 'success');
  assert.equal(githubState({ ref: null }, { branch: 'gone' }), 'unknown', 'a branch that is not there');
  assert.equal(githubState({ pullRequest: null }, { pullRequest: 4 }), 'unknown');
});

test("GitLab's words for a pipeline", () => {
  const states = ['success', 'skipped', 'failed', 'canceled', 'running'].map((status) => gitlabState({ status }));
  assert.deepEqual(states, ['success', 'success', 'failure', 'failure', 'pending']);
  assert.equal(gitlabState(undefined), 'none');
});

test('a question about the same checks is asked at most once a minute, and a failed read is unknown', async () => {
  let now = 0;
  const asked = [];
  const read = checksReader(
    () => now,
    async (dir, ref) => {
      asked.push([dir, ref.branch]);
      if (ref.branch === 'bad') throw new Error('offline');
      return 'pending';
    },
  );
  assert.equal(await read('/r', { branch: 'a' }), 'pending');
  now = 59_999;
  await read('/r', { branch: 'a' });
  await read('/r', { branch: 'b' });
  assert.equal(asked.length, 2);
  now = 60_000;
  await read('/r', { branch: 'a' });
  assert.equal(asked.length, 3);
  assert.equal(await read('/r', { branch: 'bad' }), 'unknown');
});

test('a repository of GitHub is asked for the branch or the pull request by name', async () => {
  Object.assign(world, { repo: { owner: 'fern', repo: 'shop', host: 'example.invalid' }, answer: { data: { repository: branchRef(commit('SUCCESS')) } }, asked: [] });
  assert.equal(await checksReader(() => 0)('/r', { branch: 'main' }), 'success');
  world.answer = { data: { repository: pull(commit('FAILURE')) } };
  assert.equal(await checksReader(() => 0)('/r', { pullRequest: 9 }), 'failure');
  assert.deepEqual(world.asked, [
    { owner: 'fern', repo: 'shop', ref: 'refs/heads/main' },
    { owner: 'fern', repo: 'shop', number: 9 },
  ]);
  await checksReader(() => 0)('/r', {});
  assert.equal(world.asked[2].ref, 'refs/heads/');
  world.answer = { error: 'not found' };
  assert.equal(await checksReader(() => 0)('/r', { branch: 'main' }), 'unknown');
});

test('a folder that is not of GitHub is read from GitLab', async () => {
  Object.assign(world, { repo: null, target: null, asked: [] });
  assert.equal(await checksReader(() => 0)('/r', { branch: 'main' }), 'unknown', 'no forge at all');
  world.target = { host: 'example.invalid' };
  world.rest = { json: [{ status: 'success' }] };
  assert.equal(await checksReader(() => 0)('/r', { branch: 'feat/a b' }), 'success');
  await checksReader(() => 0)('/r', {});
  world.rest = { json: { head_pipeline: { status: 'failed' } } };
  assert.equal(await checksReader(() => 0)('/r', { pullRequest: 3 }), 'failure');
  assert.deepEqual(world.asked, ['/pipelines?ref=feat%2Fa%20b&per_page=1', '/pipelines?ref=&per_page=1', '/merge_requests/3']);
  world.rest = { error: 'forbidden' };
  assert.equal(await checksReader(() => 0)('/r', { branch: 'main' }), 'unknown');
});
