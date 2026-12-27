// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of the Overview that read GitHub and GitLab (src/main/overview/readers/forge.ts, forge-lists.ts, forge-mine.ts):
// what they ask of the tabs' handlers and of a server, and what they make of the answers. The runs are in
// overview-forge-runs.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PROJECT, readTools, repoOn, SourceError } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const { gitlabReader, pullsReader } = require(paths.file('src/main/overview/readers/forge'));
const { issuesReader, overlapsReader } = require(paths.file('src/main/overview/readers/forge-lists'));
const { mineReader, myIssuesReader } = require(paths.file('src/main/overview/readers/forge-mine'));

const APP = repoOn('github.com', 'acme/app');
const LIB = repoOn('github.com', 'acme/lib');
const WORK = repoOn('github.example.com', 'team/work');
const SHOP = repoOn('gitlab.com', 'group/shop');
const read = async (reader, given) => {
  const made = readTools(given);
  const { value, ...rest } = await reader.read(PROJECT, made.tools);
  return { ...made, ...rest, parts: value?.parts };
};

const pull = (number, more = {}) => ({
  number,
  title: `Pull\n${number}`,
  author: 'ann',
  isDraft: false,
  reviewDecision: 'APPROVED',
  checks: 'SUCCESS',
  additions: 4,
  deletions: 2,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  ...more,
});
const row = (iid, more = {}) => ({
  iid,
  title: `Request ${iid}`,
  author: { username: 'bob' },
  draft: false,
  mergeability: { code: 'mergeable' },
  approval: null,
  pipeline: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
  ...more,
});
const forges = { repos: { github: [APP], gitlab: [SHOP] } };

test('the open pull requests are those of the tab, from an answer as old as the source may be, one question for each repository', async () => {
  const { parts, asked } = await read(pullsReader, {
    repos: { github: [APP, LIB], gitlab: [SHOP] },
    maxAge: 5000,
    answers: { 'get-pull-requests': (_project, folder) => (folder === APP.path ? { ok: true, items: [pull(1), pull(2, { updatedAt: undefined })], totalCount: 70 } : { ok: true, items: [] }), 'get-gitlab-merge-requests': () => ({ ok: true, items: [row(3)], total: null, nextPage: null }) },
  });
  assert.deepEqual(asked, [
    ['get-pull-requests', 'p1', APP.path, { maxAge: 5000 }],
    ['get-pull-requests', 'p1', LIB.path, { maxAge: 5000 }],
    ['get-gitlab-merge-requests', 'p1', SHOP.path, { state: 'opened', page: 1, maxAge: 5000 }],
  ]);
  assert.deepEqual(parts[0].items[0], {
    service: 'github',
    repoPath: APP.path,
    number: 1,
    title: 'Pull 1',
    author: 'ann',
    draft: false,
    review: 'APPROVED',
    checks: 'SUCCESS',
    additions: 4,
    deletions: 2,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
  });
  assert.deepEqual([parts[0].total, parts[0].items[1].updatedAt, parts[1].total], [70, null, 0]);
  assert.deepEqual([parts[2].items[0].service, parts[2].items[0].additions, parts[2].total], ['gitlab', null, 1], "GitLab's list does not say the lines");
});

test('what a merge request says of its review and of its pipeline, in the words of GitHub', async () => {
  const reviews = [
    [{ mergeability: { code: 'requested_changes' }, approval: { approved: true, left: 0 } }, 'CHANGES_REQUESTED'],
    [{ approval: { approved: true, left: 0 } }, 'APPROVED'],
    [{ approval: { approved: false, left: 2 } }, 'REVIEW_REQUIRED'],
    [{ approval: { approved: false, left: 0 } }, null],
    [{ approval: null }, null],
  ];
  const checks = [
    ['success', 'SUCCESS'],
    ['failed', 'FAILURE'],
    ['running', 'PENDING'],
    ['manual', 'PENDING'],
    ['skipped', null],
    ['canceled', null],
    ['canceling', null],
  ];
  const items = [...reviews.map(([more], at) => row(at + 1, more)), ...checks.map(([status], at) => row(at + 11, { pipeline: { status } }))];
  const { parts } = await read(gitlabReader, { ...forges, answers: { 'get-gitlab-merge-requests': () => ({ ok: true, items, total: 12, nextPage: null }) } });
  assert.equal(parts.length, 1, 'the card of GitLab has GitLab alone');
  assert.deepEqual(
    parts[0].items.slice(0, reviews.length).map(({ review }) => review),
    reviews.map(([, review]) => review),
  );
  assert.deepEqual(
    parts[0].items.slice(reviews.length).map((one) => one.checks),
    checks.map(([, one]) => one),
  );
});

test('where there are more merge requests than a page, those that changed last are read too, each once', async () => {
  const { parts, asked } = await read(gitlabReader, {
    ...forges,
    answers: { 'get-gitlab-merge-requests': (_project, _folder, { sort }) => ({ ok: true, total: 80, nextPage: 2, items: sort ? [row(1, { title: 'Changed' }), row(5)] : [row(9), row(1)] }) },
  });
  assert.deepEqual(
    asked.map(([, , , opts]) => opts.sort),
    [undefined, 'updated-desc'],
  );
  assert.deepEqual(
    [parts[0].items.map(({ number, title }) => [number, title]), parts[0].total],
    [
      [
        [9, 'Request 9'],
        [1, 'Changed'],
        [5, 'Request 5'],
      ],
      80,
    ],
  );
});

test('an answer that is no list is an error, never a repository without pull requests', async () => {
  const { parts, failures } = await read(pullsReader, { ...forges, answers: { 'get-pull-requests': () => ({ ok: true }), 'get-gitlab-merge-requests': () => ({ ok: true, items: [], total: 0 }) } });
  assert.match(parts[0].failed.message, /did not list the pull requests/);
  assert.equal(failures.length, 1);
  assert.deepEqual([(await read(pullsReader, {})).missing, (await read(gitlabReader, { repos: { github: [APP] } })).missing], ['No GitHub or GitLab repository in this project', 'No GitLab repository in this project']);
});

const listed = (number, more = {}) => ({ number, title: `Issue ${number}`, labels: [{ name: 'bug\n' }], comments: 3, createdAt: `2026-12-${number}T00:00:00Z`, ...more });

test('the open issues are those the tab opens with, and a repository that does without issues has none', async () => {
  const answers = {
    'get-issues': (_project, folder) => (folder === APP.path ? { ok: true, items: [listed(11)], openCount: 40 } : { error: 'Issues are turned off for this repository on GitHub.', code: 'issues-off' }),
    'get-gitlab-issues': () => ({ ok: true, items: [listed(12)], totalCount: null }),
  };
  const { parts, asked, failures } = await read(issuesReader, { repos: { github: [APP, LIB], gitlab: [SHOP] }, answers });
  assert.match(asked[0][3].query, /is:open|state:open/);
  assert.deepEqual([asked[2][3].filter.state, asked[2][3].page], ['opened', 1]);
  assert.deepEqual(parts[0].items, [{ service: 'github', repoPath: APP.path, number: 11, title: 'Issue 11', labels: ['bug'], comments: 3, createdAt: '2026-12-11T00:00:00Z' }]);
  assert.deepEqual(
    parts.map(({ total, failed }) => [total, failed]),
    [
      [40, undefined],
      [0, undefined],
      [1, undefined],
    ],
  );
  assert.deepEqual(failures, []);
  const broken = await read(issuesReader, { repos: { github: [APP, LIB] }, answers: { 'get-issues': (_project, folder) => (folder === APP.path ? answers['get-issues'](null, folder) : { error: 'gh: HTTP 502' }) } });
  assert.equal(broken.parts[1].failed.message, 'gh: HTTP 502');
});

test('of many issues the latest are given', async () => {
  const items = Array.from({ length: 70 }, (_, at) => listed(at, { createdAt: [null, 'no date'][at - 3] ?? new Date(Date.UTC(2026, 0, 1 + at)).toISOString() }));
  const { parts } = await read(issuesReader, { repos: { github: [APP] }, answers: { 'get-issues': () => ({ ok: true, items, openCount: 70 }) } });
  assert.deepEqual([parts[0].items.length, parts[0].items.some(({ number }) => number < 10), parts[0].total], [60, false, 70]);
});

const changed = (number, files) => ({ number, title: `Pull ${number}`, url: `u${number}`, files, cut: false });

test('the pull requests that change the same files are compared inside each repository, those with more files first', async () => {
  const { parts, asked } = await read(
    overlapsReader(() => true),
    {
      ...forges,
      maxAge: 300_000,
      answers: {
        'get-overlapping-pulls-all': () => ({ ok: true, isCut: true, pulls: [changed(1, ['a.js', 'b.js']), changed(2, ['a.js', 'b.js']), changed(3, ['b.js'])] }),
        'get-gitlab-overlapping-pulls-all': () => ({ ok: true, isCut: false, pulls: [changed(7, ['a.js']), changed(8, ['z.js'])] }),
      },
    },
  );
  assert.deepEqual(
    asked.map(([channel, , , opts]) => [channel, opts]),
    [
      ['get-overlapping-pulls-all', { maxAge: 300_000 }],
      ['get-gitlab-overlapping-pulls-all', { maxAge: 300_000 }],
    ],
  );
  assert.deepEqual(
    parts[0].items.map(({ first, second, files }) => [first.number, second.number, files]).toSorted(),
    [
      [1, 2, 2],
      [1, 3, 1],
      [2, 3, 1],
    ].toSorted(),
  );
  assert.deepEqual([parts[0].isCut, parts[1].items, parts[1].isCut], [true, [], undefined], 'the same name in two repositories is not the same file');
  // With more of them than are given, those with more files, then the newest.
  const many = Array.from({ length: 13 }, (_, at) => changed(at + 1, at < 2 ? ['a.js', 'b.js'] : ['a.js']));
  const cut = await read(
    overlapsReader(() => true),
    { repos: { github: [APP] }, answers: { 'get-overlapping-pulls-all': () => ({ ok: true, pulls: many }) } },
  );
  assert.deepEqual([cut.parts[0].items.length, cut.parts[0].total, cut.parts[0].items.some(({ files }) => files === 2)], [60, 78, true]);
  const off = await read(
    overlapsReader(() => false),
    forges,
  );
  assert.deepEqual([off.off, off.asked], ['“Show overlapping pull requests” is off in Settings › Features.', []]);
});

const waiting = { role: 'review', number: 4, title: 'Mine\t4', author: 'ann', draft: false, review: 'REVIEW_REQUIRED', checks: null, additions: 1, deletions: 1, createdAt: null, updatedAt: null };
const merged = { role: 'merged', number: 5, title: 'Merged 5', author: 'bob', mergedAt: '2026-12-12T00:00:00Z' };

test('what waits for the user is one question for each server, for all its repositories', async () => {
  const lost = { ...repoOn('github.com', 'acme/lost'), unread: { message: 'The folder lost is not there.', isKnown: true } };
  const answers = {
    'get-pull-requests-mine': (_project, _folder, { host }) => (host === 'github.com' ? { ok: true, repos: { 'acme/app': { items: [waiting, merged], isCut: false }, 'acme/lib': { error: 'GitHub does not know this repository', code: 'not-found' } } } : { ok: true, repos: { 'team/work': { items: [], isCut: true } } }),
    'get-gitlab-merge-requests-mine': () => ({ error: 'Sign in to GitLab', code: 'glab-auth' }),
  };
  const { parts, asked, failures } = await read(mineReader, { repos: { github: [APP, lost, LIB, WORK], gitlab: [SHOP] }, answers });
  assert.deepEqual(asked, [
    ['get-pull-requests-mine', 'p1', APP.path, { host: 'github.com', slugs: ['acme/app', 'acme/lib'] }],
    ['get-pull-requests-mine', 'p1', WORK.path, { host: 'github.example.com', slugs: ['team/work'] }],
    ['get-gitlab-merge-requests-mine', 'p1', SHOP.path, { host: 'gitlab.com', slugs: ['group/shop'] }],
  ]);
  assert.deepEqual(parts[0].items, [
    { ...waiting, service: 'github', repoPath: APP.path, title: 'Mine 4' },
    { ...merged, service: 'github', repoPath: APP.path },
  ]);
  assert.deepEqual(
    parts.map(({ name, isCut, failed }) => [name, isCut, failed?.message]),
    [
      ['app', undefined, undefined],
      ['lost', undefined, 'The folder lost is not there.'],
      ['lib', undefined, 'GitHub does not know this repository'],
      ['work', true, undefined],
      ['GitLab', undefined, 'Sign in to GitLab to see your reviews'],
    ],
  );
  assert.equal(failures.length, 2);
});

test('a server that says nothing of a repository is an error, and one that fails fails for all its repositories', async () => {
  for (const answer of [{ ok: true, repos: {} }, { ok: true }, 'odd', { ok: true, repos: { 'acme/app': 'odd' } }]) {
    await assert.rejects(read(mineReader, { repos: { github: [APP] }, answers: { 'get-pull-requests-mine': () => answer } }), /could not read it/);
  }
  const down = new SourceError('gh: HTTP 502', { code: 'gh-failed' });
  const made = readTools({
    repos: { github: [APP, LIB] },
    answers: {
      'get-pull-requests-mine': () => {
        throw down;
      },
    },
  });
  await assert.rejects(mineReader.read(PROJECT, made.tools), down);
  assert.equal(made.asked.length, 1, 'and is asked once');
  const none = await read(mineReader, { repos: { github: [APP] }, answers: { 'get-pull-requests-mine': () => ({ ok: true, repos: { 'acme/app': { items: null } } }) } });
  assert.deepEqual(none.parts[0].items, []);
});

test('the issues assigned to the user are asked the same way', async () => {
  const issue = { number: 6, title: 'Do\nit', labels: ['bug\n', 'ui'], comments: 2, createdAt: '2026-12-01T00:00:00Z' };
  const { parts, asked } = await read(myIssuesReader, {
    ...forges,
    answers: { 'get-issues-mine': () => ({ ok: true, repos: { 'acme/app': { items: [issue], isCut: false } } }), 'get-gitlab-issues-mine': () => ({ ok: true, repos: { 'group/shop': { items: [issue], isCut: true } } }) },
  });
  assert.deepEqual(
    asked.map(([channel]) => channel),
    ['get-issues-mine', 'get-gitlab-issues-mine'],
  );
  assert.deepEqual(
    parts.map(({ items, isCut }) => [items, isCut]),
    [
      [[{ service: 'github', repoPath: APP.path, number: 6, title: 'Do it', labels: ['bug', 'ui'], comments: 2, createdAt: '2026-12-01T00:00:00Z' }], undefined],
      [[{ service: 'gitlab', repoPath: SHOP.path, number: 6, title: 'Do it', labels: ['bug', 'ui'], comments: 2, createdAt: '2026-12-01T00:00:00Z' }], true],
    ],
  );
});
