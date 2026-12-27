// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/pull-request-search.ts that test/pull-request-search.test.js leaves out: connections GitHub answers
// without their count or their nodes, a folder with no GitHub remote, a pull request GitHub no longer has, and the
// pages of a long list of files that fail, end early or never end.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const search = require(srcPaths.file('pull-request-search'));

const DIR = '/code/widgets';
const git = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };
const json = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const withFiles = (number, files) => ({ number, files: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [{ path: 'a.sql' }], ...files } });

function setup(answer, remotes = git) {
  const calls = [];
  pr.init({
    git: remotes,
    runGh: async (args, opts = {}) => {
      calls.push(opts.input);
      return answer(calls.length);
    },
  });
  return calls;
}

test('a connection without its count has nothing more, and one without its nodes has more when it counts some', () => {
  assert.equal(search.textsOf({ number: 1, comments: { nodes: [{ body: 'x' }] } }).truncated, false);
  assert.deepEqual(search.textsOf({ number: 1, comments: { totalCount: 3 } }).comments, []);
  assert.equal(search.textsOf({ number: 1, reviews: { totalCount: 3 } }).truncated, true);
  assert.equal(search.textsOf({ number: 1, reviews: {} }).truncated, false);
  assert.equal(search.textsOf({ number: 1, reviewThreads: { totalCount: 2 } }).truncated, true);
});

test('texts: a folder with no GitHub remote has no texts to read, and a pull request GitHub no longer has is left out', async () => {
  setup(() => json({}), { remoteList: async () => [], configListIncludes: async () => [] });
  assert.equal((await search.texts(DIR, { numbers: [1] })).code, 'no-github-remote');
  setup(() => json({ repository: { p0: null, p1: { number: 7 } } }));
  assert.deepEqual(
    (await search.texts(DIR, { numbers: [6, 7] })).items.map((item) => item.number),
    [7],
  );
});

test('texts: the rest of a long list of files, when GitHub refuses a page, ends early or has no more files to say', async () => {
  setup((n) => (n === 1 ? json({ repository: { p0: withFiles(3) } }) : { code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' }));
  assert.match((await search.texts(DIR, { numbers: [3] })).error, /502/);
  // The pull request is gone between the pages: what was read stays, and the list is said to be cut.
  setup((n) => json({ repository: n === 1 ? { p0: withFiles(3) } : { pullRequest: null } }));
  const gone = await search.texts(DIR, { numbers: [3] });
  assert.deepEqual([gone.items[0].files, gone.items[0].truncated], [['a.sql'], true]);
  // A page with no nodes adds no path, and it is the last one: nothing is cut.
  setup((n) => json({ repository: n === 1 ? { p0: withFiles(3) } : { pullRequest: { files: { pageInfo: { hasNextPage: false } } } } }));
  const last = await search.texts(DIR, { numbers: [3] });
  assert.deepEqual([last.items[0].files, last.items[0].truncated], [['a.sql'], false]);
});

test('texts: a list of files that never ends is read for 30 pages and then said to be cut', async () => {
  const calls = setup((n) => json({ repository: n === 1 ? { p0: withFiles(3) } : { pullRequest: { files: { pageInfo: { hasNextPage: true, endCursor: `c${n}` }, nodes: [{ path: `f${n}.sql` }] } } } }));
  const result = await search.texts(DIR, { numbers: [3] });
  assert.equal(calls.length, 30);
  assert.equal(result.items[0].files.length, 30);
  assert.equal(result.items[0].truncated, true);
});
