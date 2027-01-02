// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipelines.ts, pipelines-common.ts, pipelines-target.ts: the list of pipelines (answers shaped
// on what GitLab 17 gave for a public project: the list's short form, the whole pipeline), its filters, the
// pipelines kept once read, and the project a folder is.
const srcPaths = require('../testing/paths');
const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');

const pipelines = require(srcPaths.file('src/main/gitlab/pipelines'));
const common = require(srcPaths.file('src/main/gitlab/pipelines-common'));
const targets = require(srcPaths.file('src/main/gitlab/pipelines-target'));
after(() => fake.uninstall());

const short = (id, extra = {}) => ({
  id,
  iid: id - 1000,
  project_id: 7,
  sha: `${id}`.repeat(10).slice(0, 40),
  ref: 'main',
  status: 'success',
  source: 'push',
  created_at: '2026-12-18T20:12:09.374Z',
  updated_at: '2026-12-18T20:13:17.931Z',
  web_url: `https://gitlab.com/acme/widgets/-/pipelines/${id}`,
  name: null,
  ...extra,
});
const whole = (id, extra = {}) => ({
  ...short(id),
  before_sha: '0'.repeat(40),
  tag: false,
  yaml_errors: null,
  user: { id: 5, username: 'ann', name: 'Ann Lee', avatar_url: 'https://gitlab.com/a.png', web_url: 'https://gitlab.com/ann' },
  started_at: '2026-12-18T20:12:10.500Z',
  finished_at: '2026-12-18T20:21:45.228Z',
  duration: 572,
  queued_duration: 1,
  coverage: '79.70',
  ...extra,
});

test('the list asks for a page, newest first, and each pipeline of it once more for its user and duration', async () => {
  const calls = fake.install((endpoint) => {
    if (endpoint.startsWith('/pipelines?')) return fake.json([short(2001), short(2002, { ref: 'refs/merge-requests/12/head', source: 'merge_request_event' })], { 'X-Next-Page': '2', 'X-Page': '1' });
    const m = /^\/pipelines\/(\d+)$/.exec(endpoint);
    if (!m) return null;
    const mr = { ref: 'refs/merge-requests/12/head', source: 'merge_request_event' };
    return fake.json(whole(Number(m[1]), m[1] === '2002' ? mr : {}));
  });
  const result = await pipelines.list('/code/widgets', {});
  assert.equal(calls.find((c) => c.args[1].includes('/pipelines?')).args[1], 'projects/acme%2Fwidgets/pipelines?per_page=25&page=1&order_by=id&sort=desc');
  assert.deepEqual([result.ok, result.page, result.nextPage, result.items.length], [true, 1, 2, 2]);
  const [first, second] = result.items;
  assert.deepEqual([first.id, first.status, first.duration, first.coverage, first.user.username, first.mrIid], [2001, 'success', 572, '79.70', 'ann', null]);
  assert.deepEqual([second.mrIid, second.source], [12, 'merge_request_event']);
});

test('the filters are sent when they are valid, and a page that is not a page is the first', async () => {
  const calls = fake.install((endpoint) => (endpoint.startsWith('/pipelines?') ? fake.json([]) : null));
  const result = await pipelines.list('/code/widgets', { page: 3, status: 'failed', ref: 'feature/x', source: 'schedule', username: 'ann.lee' });
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/pipelines?per_page=25&page=3&order_by=id&sort=desc&status=failed&ref=feature%2Fx&source=schedule&username=ann.lee');
  assert.deepEqual([result.items, result.page, result.nextPage], [[], 3, null]);
  await pipelines.list('/code/widgets', { page: 0, status: 'bogus', ref: '--evil', source: 'a b', username: 'a/b' });
  await pipelines.list('/code/widgets', { username: 'a..b' });
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/pipelines?per_page=25&page=1&order_by=id&sort=desc');
  assert.deepEqual(pipelines.filtersOf(undefined), { status: '', ref: '', source: '', username: '' });
  for (const page of ['x', 1.5, 1001, -1]) assert.equal(common.pageOf(page), 1, String(page));
  assert.equal(common.pageOf('4'), 4);
});

test('a pipeline read is kept until it changes, and one that cannot be read whole stays as the list gave it', async () => {
  let reads = 0;
  let updated = 'A';
  fake.install((endpoint) => {
    if (endpoint.startsWith('/pipelines?')) return fake.json([short(2001, { updated_at: updated }), short(2002), { bad: true }, short(2003, { updated_at: undefined })]);
    if (endpoint === '/pipelines/2001') {
      reads++;
      return fake.json(whole(2001, { updated_at: updated }));
    }
    if (endpoint === '/pipelines/2002') return fake.json('not a pipeline');
    if (endpoint === '/pipelines/2003') return fake.failure(404, '404 Not Found');
    return null;
  });
  const first = await pipelines.list('/code/widgets', {});
  assert.deepEqual([first.items.length, first.items[0].user.username, first.items[1].user, first.items[1].duration, first.items[2].updatedAt], [3, 'ann', null, null, null]);
  await pipelines.list('/code/widgets', {});
  assert.equal(reads, 1, 'the second list reads nothing again');
  updated = 'B';
  await pipelines.list('/code/widgets', {});
  assert.equal(reads, 2, 'a pipeline that changed is read again');
});

test('a list GitLab refuses, glab missing, and a folder with no GitLab remote are failures in words', async () => {
  fake.install(() => fake.failure(403, '403 Forbidden'));
  assert.equal((await pipelines.list('/code/widgets', {})).code, 'forbidden');
  fake.install(() => fake.json({}));
  assert.deepEqual((await pipelines.list('/code/widgets', {})).items, [], 'an answer that is no list is an empty one');
  fake.install(() => null, { remotes: [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }] });
  assert.equal((await pipelines.list('/code/widgets', {})).code, 'no-remote');
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  fake.install(() => null);
  glab.init({
    runGlab: async () => {
      throw Object.assign(new Error('x'), { code: 'glab-missing' });
    },
  });
  assert.equal((await pipelines.list('/code/widgets', {})).code, 'glab-missing');
  const remote = require(srcPaths.file('src/main/gitlab/remote'));
  fake.install(() => null);
  remote.init({
    git: {
      remoteList: async () => {
        throw new Error('not a repository');
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual(await targets.targetFor('/code/widgets', null), { failure: { error: 'not a repository', code: 'git-failed' } });
});

test('the hosts glab knows are asked once a minute, and a remote the caller names is the one used', async () => {
  const calls = fake.install(() => null, {
    remotes: [
      { name: 'origin', url: 'git@gitlab.com:acme/widgets.git' },
      { name: 'up', url: 'git@gitlab.com:upstream/widgets.git' },
    ],
  });
  assert.equal((await targets.targetFor('/code/w', 'up')).target.path, 'upstream/widgets');
  assert.equal((await targets.targetFor('/code/w', null)).target.path, 'acme/widgets');
  assert.equal(calls.filter((c) => c.args[0] === 'auth').length, 1);
  mock.timers.tick(61_000);
  await targets.targetFor('/code/w', null);
  assert.equal(calls.filter((c) => c.args[0] === 'auth').length, 2, 'a minute later glab is asked again');
  const unreadable = fake.install(() => null, { hosts: { stdout: 'nope', stderr: '', code: 1 } });
  assert.equal((await targets.targetFor('/code/w', null)).target.host, 'gitlab.com', 'glab failing is no reason to stop');
  assert.equal(unreadable.length, 1);
});

test('a merge request is told from a ref, and a pipeline of a short answer has no user', () => {
  assert.deepEqual(['refs/merge-requests/4802/head', 'refs/merge-requests/9/merge', 'main', 'refs/merge-requests/x/head'].map(pipelines.mrOfRef), [4802, 9, null, null]);
  assert.equal(pipelines.normalizePipeline({ status: 'x' }), null);
  assert.equal(pipelines.normalizePipeline(null), null);
  const row = pipelines.normalizePipeline({ id: 3, yaml_errors: 'jobs:build config should be a hash', user: { username: '' } });
  assert.deepEqual([row.yamlErrors, row.user, row.status, row.name], ['jobs:build config should be a hash', null, '', null]);
});

test('the checks of a ref, an id, a text, a person and a bounded fan-out', async () => {
  for (const ref of ['main', 'feature/x', 'v1.0.0', '07a0710b']) assert.equal(common.isRef(ref), true, ref);
  for (const ref of ['', '-x', 'a..b', 'a b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[', 'a\\b', 'a/', 'x.lock', 5, null, 'a\u007fb', 'x'.repeat(256)]) assert.equal(common.isRef(ref), false, String(ref));
  assert.deepEqual([1, 5, 0, -1, 1.5, '3', null].map(common.isId), [true, true, false, false, false, false, false]);
  assert.deepEqual([common.arr('x'), common.arr([1]), common.rec([1]), common.rec(null)], [[], [1], {}, {}]);
  assert.deepEqual(common.personOf({ username: 'ann' }), { username: 'ann', name: 'ann', avatarUrl: null, webUrl: null });
  assert.equal(common.personOf('x'), null);
  assert.equal(common.queryOf({ a: 1, b: '', c: null, d: undefined, e: 'x y' }), 'a=1&e=x%20y');
  const out = await common.mapLimit([30, 10, 20, 5], 2, async (ms) => {
    await new Promise((r) => setTimeout(r, ms));
    return ms * 2;
  });
  assert.deepEqual(out, [60, 20, 40, 10], 'the answers keep the order of the items');
  assert.deepEqual(await common.mapLimit([], 3, async (x) => x), []);
});

test('pages are read until the last or the limit, a failure on the way is the answer, and what is kept is kept for its time', async () => {
  const seen = [];
  fake.install((endpoint) => {
    seen.push(endpoint);
    if (endpoint.includes('page=3')) return fake.failure(500, '500 Internal Server Error');
    const page = Number(/&page=(\d+)/.exec(endpoint)[1]);
    return fake.json([{ n: page }], page < 5 ? { 'X-Next-Page': String(page + 1) } : {});
  });
  const two = await common.readPages('gitlab.com', 'projects/acme%2Fwidgets/jobs?per_page=1', 2);
  assert.deepEqual([two.items, two.nextPage, seen.length], [[{ n: 1 }, { n: 2 }], 3, 2]);
  assert.equal((await common.readPages('gitlab.com', 'projects/acme%2Fwidgets/jobs?per_page=1', 5)).code, 'glab-failed');
  const kept = new common.Remembered(100, 2);
  kept.set('a', 1, 0);
  kept.set('b', 2, 0);
  kept.set('c', 3, 0);
  assert.deepEqual([kept.get('a', 10), kept.get('b', 10), kept.get('c', 10), kept.get('c', 100)], [undefined, 2, 3, undefined]);
});

test('the filters a view starts from narrow nothing: the list is asked with none of them', async () => {
  const { NO_PIPELINE_FILTERS } = require(srcPaths.file('shared/src/gitlab-ci-model'));
  const calls = fake.install((endpoint) => (endpoint.startsWith('/pipelines?') ? fake.json([]) : null));
  assert.deepEqual(pipelines.filtersOf(NO_PIPELINE_FILTERS), NO_PIPELINE_FILTERS);
  await pipelines.list('/code/widgets', NO_PIPELINE_FILTERS);
  assert.equal(calls.at(-1).args[1], 'projects/acme%2Fwidgets/pipelines?per_page=25&page=1&order_by=id&sort=desc');
});
