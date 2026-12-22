// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which other open pull requests or merge requests change the same files (src/main/pull-request-overlap.ts,
// src/main/gitlab/merge-request-overlap.ts, src/common/pr-overlap.ts): one request, kept a few minutes (fake gh, fake glab).
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { rig, refused } = require('../testing/gitlab-mr-rig');

const pr = require(srcPaths.file('pull-requests'));
const overlap = require(srcPaths.file('src/main/pull-request-overlap'));
const github = require(srcPaths.file('ipc/github'));
const mergeRequests = require(srcPaths.file('src/main/gitlab/merge-request-overlap'));

const DIR = '/code/widgets';
const NONE = { ok: true, items: [], incomplete: false };

let glab = null;
beforeEach(() => { overlap.kept.clear(); });
afterEach(() => { glab?.stop(); glab = null; pr.init({}); });

function gh(answer) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args, opts) => { calls.push(JSON.parse(opts.input)); return answer(calls.length); },
  });
  return calls;
}

function deps(settings = {}) {
  const warned = [];
  return { warned, getSetting: () => settings, log: { warn: (...args) => warned.push(args) } };
}

const files = (paths, more = false) => ({ pageInfo: { hasNextPage: more }, nodes: paths.map(path => ({ path })) });
const node = (number, paths, more = false) => ({ number, title: `Pull ${number}`, url: `https://github.com/acme/widgets/pull/${number}`, files: files(paths, more) });
const answered = (own, nodes, totalCount = nodes.length + 1) => () => ({ code: 0, stderr: '', stdout: JSON.stringify({ data: { repository: { own, open: { totalCount, nodes } } } }) });

test('one request names the open pull requests that share files, with those files only', async () => {
  const calls = gh(answered({ files: files(['a.js', 'b.js']) }, [node(12, ['b.js', 'z.js', 'a.js']), node(3, ['a.js']), node(8, ['c.js']), node(9, ['a.js'])], 4));
  const found = await overlap.overlapping(DIR, { forge: 'github', number: 3 }, deps());
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].variables, { owner: 'acme', repo: 'widgets', number: 3 });
  assert.equal(calls[0].query, overlap.OVERLAP_QUERY);
  assert.match(calls[0].query, /pullRequests\(states: OPEN, first: 100, orderBy: \{ field: UPDATED_AT, direction: DESC }\)/);
  assert.deepEqual(found, {
    ok: true, incomplete: false, items: [
      { number: 12, title: 'Pull 12', url: 'https://github.com/acme/widgets/pull/12', files: ['b.js', 'a.js'] },
      { number: 9, title: 'Pull 9', url: 'https://github.com/acme/widgets/pull/9', files: ['a.js'] },
    ],
  });
});

test('more open pull requests, or more files, than were read make the answer incomplete', async () => {
  const cases = [
    answered({ files: files(['a'], true) }, []),
    answered({ files: files(['a']) }, [node(4, ['x'], true)]),
    answered({ files: files(['a']) }, [node(4, ['x'])], 40),
  ];
  for (const [at, answer] of cases.entries()) {
    gh(answer);
    const found = await overlap.overlapping(DIR, { forge: 'github', number: 100 + at }, deps());
    assert.equal(found.incomplete, true, String(at));
  }
  gh(answered({ files: null }, [{ ...node(4, []), files: null }]));
  assert.deepEqual(await overlap.overlapping(DIR, { number: 1 }, deps()), NONE);
});

test('with the switch off nothing is read', async () => {
  const calls = gh(answered({ files: files(['a']) }, []));
  assert.deepEqual(await overlap.overlapping(DIR, { forge: 'github', number: 1 }, deps({ overlappingPulls: false })), NONE);
  assert.equal(calls.length, 0);
});

test('an answer is kept a few minutes, also while it is still on its way', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const calls = gh(answered({ files: files(['a']) }, []));
  const ask = () => overlap.overlapping(DIR, { forge: 'github', number: 1 }, deps());
  await Promise.all([ask(), ask()]);
  t.mock.timers.tick(overlap.KEPT_MS - 1);
  await ask();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1);
  await ask();
  assert.equal(calls.length, 2);
});

test('a failure goes to the log, once for as long as it is kept', async () => {
  const calls = gh(() => ({ code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' }));
  const world = deps();
  const found = await overlap.overlapping(DIR, { number: 1 }, world);
  await overlap.overlapping(DIR, { number: 1 }, world);
  assert.ok(found.error);
  assert.equal(calls.length, 1);
  assert.deepEqual(world.warned, [['[pull-requests] overlapping files:', found.error]]);
});

test('a missing pull request, a folder with no GitHub remote, a gh that does not start and a bad number are errors', async () => {
  gh(answered(null, []));
  assert.equal((await overlap.overlapping(DIR, { number: 1 }, deps())).code, 'gh-failed');
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] } });
  assert.equal((await overlap.overlapping(DIR, { number: 2 }, deps())).code, 'no-github-remote');
  gh(() => { throw new Error('boom'); });
  assert.ok((await overlap.overlapping(DIR, { number: 3, remote: 'origin' }, deps())).error);
  assert.equal((await overlap.overlapping(DIR, { number: 'x' }, deps())).code, 'bad-request');
  assert.equal((await overlap.overlapping(DIR, undefined, deps())).code, 'bad-request');
});

test('a git that fails is answered and logged, not passed on', async () => {
  pr.init({ git: { remoteList: async () => { throw new Error('no git'); } } });
  const world = deps();
  assert.equal((await overlap.overlapping(DIR, { number: 1 }, world)).code, 'git-failed');
  assert.equal(world.warned.length, 1);
});

const paths = (...list) => list.map(path => ({ path }));
const merge = (iid, diffStats) => ({ iid: String(iid), title: `Merge ${iid}`, webUrl: `https://gitlab.com/acme/widgets/-/merge_requests/${iid}`, diffStats });

test('GitLab: one GraphQL query for the merge request and the open ones', async () => {
  const project = { own: { diffStats: paths('a.go') }, open: { count: 3, nodes: [merge(12, paths('a.go')), merge(7, paths('a.go', 'b.go')), merge(5, null)] } };
  glab = rig([[/^POST graphql$/, { code: 0, stderr: '', stdout: JSON.stringify({ data: { project } }) }]]);
  const found = await overlap.overlapping(DIR, { forge: 'gitlab', number: 12 }, deps());
  assert.equal(glab.calls.length, 1);
  assert.deepEqual(glab.calls[0].input.variables, { path: 'acme/widgets', iid: '12' });
  assert.equal(glab.calls[0].input.query, mergeRequests.OVERLAP_QUERY);
  assert.deepEqual(found, { ok: true, incomplete: false, items: [{ number: 7, title: 'Merge 7', url: 'https://gitlab.com/acme/widgets/-/merge_requests/7', files: ['a.go'] }] });
});

test('GitLab: more open merge requests than were read, a missing one, a refusal and no project', async () => {
  const answer = data => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
  glab = rig([[/^POST graphql$/, answer({ project: { own: {}, open: { count: 50, nodes: [] } } })]]);
  assert.deepEqual(await overlap.overlapping(DIR, { forge: 'gitlab', number: 1 }, deps()), { ok: true, items: [], incomplete: true });
  glab.stop();
  glab = rig([[/^POST graphql$/, answer({ project: null })]]);
  assert.equal((await overlap.overlapping(DIR, { forge: 'gitlab', number: 2 }, deps())).code, 'glab-failed');
  glab.stop();
  glab = rig([[/^POST graphql$/, refused(500, 'Broken')]]);
  assert.ok((await overlap.overlapping(DIR, { forge: 'gitlab', number: 3 }, deps())).error);
  glab.stop();
  glab = rig([], { remoteUrl: '/somewhere/else' });
  assert.ok((await overlap.overlapping(DIR, { forge: 'gitlab', number: 4 }, deps())).error);
});

test('the channel checks the folder against the project, then asks', async () => {
  const handlers = new Map();
  const asked = [];
  const wrap = fn => (event, ...args) => fn(...args);
  github.register({ handle: (channel, fn) => handlers.set(channel, fn), on: () => {} }, { guarded: wrap, guardedEvent: fn => fn }, () => ({
    projects: { requireGitFolder: (id, folder) => { asked.push([id, folder]); return { path: DIR }; } },
    ...deps({ overlappingPulls: false }),
  }));
  assert.deepEqual(await handlers.get('get-overlapping-pulls')({}, 'p1', '/f', { number: 1 }), NONE);
  assert.deepEqual(asked, [['p1', '/f']]);
});
