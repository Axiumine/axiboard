// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question to GitHub for all the repositories of a host (src/main/github-many.ts): what they have for the user and their
// default branches (pull-requests-mine.ts), and the files of the open pull requests of one of them, kept a few minutes
// (open-pull-files.ts), with a fake gh and a fake glab.
const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { rig: glabRig, refused } = require('../testing/gitlab-mr-rig');
const paths = require('../testing/paths');

const pr = require(paths.file('pull-requests'));
const overlap = require(paths.file('src/main/pull-request-overlap'));
const { askMany } = require(paths.file('src/main/github-many'));
const { defaultBranches, issuesForMe, pullsForMe } = require(paths.file('src/main/pull-requests-mine'));
const files = require(paths.file('src/main/open-pull-files'));

const HOST = 'github.com';
let glab = null;
beforeEach(() => {
  files.forgetPullFiles();
});
afterEach(() => {
  glab?.stop();
  glab = null;
  pr.init({});
  mock.timers.reset();
});

const json = (body, more = {}) => ({ code: 0, stderr: '', stdout: JSON.stringify(body), ...more });

/** A gh that answers with `answer(body, n)`; the calls it got, each with its arguments and what it read. */
function gh(answer, { remoteUrl = 'git@github.com:acme/widgets.git' } = {}) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => (remoteUrl ? [{ name: 'origin', url: remoteUrl }] : []), configListIncludes: async () => [] },
    runGh: async (args, opts) => {
      const body = JSON.parse(opts.input);
      calls.push({ args, ...body });
      return answer(body, calls.length);
    },
  });
  return calls;
}

test('one request for all the repositories: one that GitHub does not know fails by itself', async () => {
  const calls = gh(() =>
    json(
      {
        data: { viewer: { login: 'me' }, r0: { nameWithOwner: 'acme/app' }, r1: null, r2: null, r3: { nameWithOwner: 'acme/lib' } },
        errors: [
          { path: ['r1'], message: "Could not resolve to a Repository with the name 'acme/gone'." },
          { path: ['r3', 'refs', 'nodes', 2], message: 'Something about one of its refs' },
        ],
      },
      { code: 1, stderr: 'gh: Could not resolve to a Repository' },
    ),
  );
  const slugs = ['acme/app', 'acme/gone', 'acme/silent', 'acme/lib'];
  const { data, repos } = await askMany({ host: 'github.example.com', slugs }, { fields: 'nameWithOwner', once: { body: 'viewer { login }', declares: '$q: String!', variables: { q: 'x' } } });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['api', 'graphql', '--hostname', 'github.example.com', '--input', '-']);
  assert.deepEqual(calls[0].variables, { q: 'x', r0o: 'acme', r0n: 'app', r1o: 'acme', r1n: 'gone', r2o: 'acme', r2n: 'silent', r3o: 'acme', r3n: 'lib' });
  assert.match(calls[0].query, /^query\(\$q: String!, \$r0o: String!, \$r0n: String!, /);
  assert.equal(data.viewer.login, 'me');
  assert.deepEqual(
    slugs.map((slug) => repos.get(slug).ok ?? repos.get(slug).code),
    [true, 'not-found', 'not-found', true],
  );
});

test('an error about none of the repositories is of all of them, and so is an answer that is none', async () => {
  const ask = () => askMany({ host: HOST, slugs: ['acme/app'] }, { fields: 'id' });
  const app = { nameWithOwner: 'acme/app' };
  const cases = [
    [json({ data: { r0: app }, errors: [{ message: 'API rate limit exceeded for user' }] }), /rate limit/],
    [json({ data: { own: null, r0: app }, errors: [{ path: ['own'], message: 'The search is down' }] }), /The search is down/],
    [json({ errors: [{ message: 'Bad credentials' }] }), /gh auth login/],
    [json([], { stdout: 'not json' }), /something that is not GitHub data/],
    [json([], { stdout: 'null' }), /something that is not GitHub data/],
    [json([], { stdout: '[1]' }), /something that is not GitHub data/],
    [{ code: 1, stdout: '', stderr: 'gh: HTTP 502 (https://api.github.com/graphql)' }, /HTTP 502/],
  ];
  for (const [answer, words] of cases) {
    gh(() => answer);
    const failed = await ask();
    assert.match(failed.error, words);
    assert.equal('repos' in failed, false);
  }
  gh(() => {
    throw Object.assign(new Error('spawn gh ENOENT'), { code: 'gh-missing' });
  });
  assert.equal((await ask()).code, 'gh-missing');
  // An error in a part that is there, such as the checks of one pull request, leaves the rest.
  gh(() => json({ data: { own: { nodes: [] }, r0: app }, errors: [{ path: ['own', 'nodes', 3], message: 'no checks' }] }));
  assert.equal((await ask()).ok, true);
});

const pull = (number, more = {}) => ({
  number,
  title: `Pull ${number}`,
  isDraft: false,
  reviewDecision: null,
  additions: 3,
  deletions: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
  author: { login: 'ann' },
  repository: { nameWithOwner: 'acme/one' },
  commits: { nodes: [] },
  ...more,
});
const found = (nodes, issueCount = nodes.length) => ({ issueCount, nodes });

test('the pull requests for the user, theirs and the last merged ones, each in its repository', async () => {
  const calls = gh(() =>
    json({
      data: {
        review: found([pull(1, { reviewDecision: 'REVIEW_REQUIRED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }), pull(2), pull(9, { repository: { nameWithOwner: 'ACME/Two' }, author: null })]),
        own: found([pull(2, { isDraft: true }), null], 70),
        r0: { nameWithOwner: 'acme/one', merged: { nodes: [{ number: 5, title: 'Merged', url: 'u', mergedAt: '2026-12-10T00:00:00Z', author: { login: 'bob' } }] } },
        r1: { nameWithOwner: 'acme/two', merged: { nodes: [] } },
        r2: null,
      },
    }),
  );
  const { repos } = await pullsForMe({ host: HOST, slugs: ['acme/one', 'acme/two', 'acme/three'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].variables.review, 'is:pr is:open review-requested:@me repo:acme/one repo:acme/two repo:acme/three');
  assert.equal(calls[0].variables.own, 'is:pr is:open author:@me repo:acme/one repo:acme/two repo:acme/three');
  assert.deepEqual(
    repos['acme/one'].items.map(({ role, number }) => [role, number]),
    [
      ['review', 1],
      ['own', 2],
      ['merged', 5],
    ],
    'one of theirs is theirs, though a review is asked of them',
  );
  assert.deepEqual(repos['acme/one'].items[0], {
    role: 'review',
    number: 1,
    title: 'Pull 1',
    author: 'ann',
    draft: false,
    review: 'REVIEW_REQUIRED',
    checks: 'FAILURE',
    additions: 3,
    deletions: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  });
  assert.deepEqual(repos['acme/one'].items[2], { role: 'merged', number: 5, title: 'Merged', author: 'bob', mergedAt: '2026-12-10T00:00:00Z', url: 'u' });
  assert.deepEqual(
    repos['acme/two'].items.map(({ number, author }) => [number, author]),
    [[9, 'ghost']],
    'GitHub names a repository in letters of its own',
  );
  assert.equal(repos['acme/one'].isCut, true, 'more were found than were given');
  assert.equal(repos['acme/three'].code, 'not-found');
});

test('a repository with another name now is asked for once more by that, and from then on by it alone', async () => {
  const answer = ({ variables }) =>
    json({
      data: { mine: found(variables.mine.includes('repo:acme/new-name') ? [{ number: 3, title: 'T', labels: { nodes: [{ name: 'bug' }] }, comments: { totalCount: 2 }, createdAt: null, repository: { nameWithOwner: 'acme/new-name' } }] : []), r0: { nameWithOwner: 'acme/new-name' } },
    });
  const calls = gh(answer);
  const repos = { host: HOST, slugs: ['acme/old-name'] };
  assert.deepEqual(await issuesForMe(repos), { ok: true, repos: { 'acme/old-name': { items: [{ number: 3, title: 'T', labels: ['bug'], comments: 2, createdAt: null }], isCut: false } } });
  assert.deepEqual(
    calls.map(({ variables }) => variables.mine),
    ['is:issue is:open assignee:@me repo:acme/old-name', 'is:issue is:open assignee:@me repo:acme/new-name'],
  );
  await issuesForMe(repos);
  assert.equal(calls.length, 3);
  await issuesForMe({ ...repos, host: 'github.example.com' });
  assert.equal(calls.length, 5, 'the names of a host are its own');
  gh((_, n) => (n === 1 ? json({ data: { mine: found([]), r0: { nameWithOwner: 'acme/newest-name' } } }) : { code: 1, stdout: '', stderr: 'gh: HTTP 502' }));
  assert.match((await issuesForMe(repos)).error, /HTTP 502/, 'the second question may fail');
  gh(() => ({ code: 4, stdout: '', stderr: '' }));
  assert.equal((await issuesForMe(repos)).code, 'gh-auth');
});

test('the default branches of the repositories, empty where nothing is there yet', async () => {
  gh(() => json({ data: { r0: { defaultBranchRef: { name: 'trunk' } }, r1: { defaultBranchRef: null }, r2: null } }));
  const { repos } = await defaultBranches({ host: HOST, slugs: ['a/a', 'a/b', 'a/c'] });
  assert.deepEqual([repos['a/a'], repos['a/b'], repos['a/c'].code], [{ branch: 'trunk' }, { branch: '' }, 'not-found']);
  gh(() => ({ code: 1, stdout: '', stderr: 'gh: HTTP 504' }));
  assert.match((await defaultBranches({ host: HOST, slugs: ['a/a'] })).error, /HTTP 504/);
});

const DIR = '/code/widgets';
const onGitHub = (more = {}) => ({ forge: 'github', remote: null, maxAge: files.KEPT_MS, ...more });
const changed = (number, all, more = false) => ({ number, title: `Pull ${number}`, url: `u${number}`, files: { pageInfo: { hasNextPage: more }, nodes: all.map((path) => ({ path })) } });
const open = (nodes, totalCount = nodes.length) => json({ data: { repository: { open: { totalCount, nodes } } } });

test('the files of the open pull requests are one request, kept five minutes for a repository, whichever folder asks', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const calls = gh(() => open([changed(1, ['a.js']), changed(2, ['a.js', 'b.js'])]));
  const [first, same] = await Promise.all([files.openPullFiles(DIR, onGitHub()), files.openPullFiles('/code/worktree', onGitHub())]);
  assert.equal(first, same);
  assert.deepEqual(first, {
    ok: true,
    isCut: false,
    pulls: [
      { number: 1, title: 'Pull 1', url: 'u1', files: ['a.js'], cut: false },
      { number: 2, title: 'Pull 2', url: 'u2', files: ['a.js', 'b.js'], cut: false },
    ],
  });
  assert.deepEqual(
    calls.map(({ variables }) => variables),
    [{ owner: 'acme', repo: 'widgets', first: 100 }],
  );
  mock.timers.tick(5000);
  await files.openPullFiles(DIR, onGitHub({ maxAge: 5000 }));
  assert.equal(calls.length, 2, 'the user asked to read it again');
  mock.timers.tick(files.KEPT_MS);
  await files.openPullFiles(DIR, onGitHub({ maxAge: 10 * files.KEPT_MS }));
  assert.equal(calls.length, 3);
  files.forgetPullFiles();
  await files.openPullFiles(DIR, onGitHub());
  assert.equal(calls.length, 4);
});

test('where GitHub gives up on a hundred of them it is asked for thirty, once; any other failure is told, and not kept', async () => {
  const words = ['gh: HTTP 502', 'gh: HTTP 503', 'gh: HTTP 504', 'gh did not answer within 60 seconds'];
  for (const stderr of words) {
    files.forgetPullFiles();
    const calls = gh((_, n) => (n === 1 ? { code: 1, stdout: '', stderr } : open([changed(1, ['a.js'])], 80)));
    assert.deepEqual([(await files.openPullFiles(DIR, onGitHub())).isCut, calls.map(({ variables }) => variables.first)], [true, [100, 30]], stderr);
  }
  files.forgetPullFiles();
  let calls = gh(() => ({ code: 1, stdout: '', stderr: 'gh: HTTP 502' }));
  assert.match((await files.openPullFiles(DIR, onGitHub())).error, /HTTP 502/);
  assert.equal(calls.length, 2);
  await files.openPullFiles(DIR, onGitHub());
  assert.equal(calls.length, 4);
  calls = gh(() => ({ code: 1, stdout: '', stderr: 'gh: API rate limit exceeded' }));
  assert.match((await files.openPullFiles(DIR, onGitHub())).error, /rate limit/);
  assert.equal(calls.length, 1);
  gh(() => open([changed(1, ['a.js'], true)]));
  assert.equal((await files.openPullFiles(DIR, onGitHub())).isCut, true, 'one with more files than a page');
  files.forgetPullFiles();
  gh(() => assert.fail('nobody to ask'), { remoteUrl: null });
  assert.equal((await files.openPullFiles(DIR, onGitHub())).code, 'no-github-remote');
});

test('one that failed late does not forget the answer that came after it', async () => {
  const waiting = [];
  gh(
    () =>
      new Promise((resolve) => {
        waiting.push(resolve);
      }),
  );
  const late = files.openPullFiles(DIR, onGitHub());
  while (waiting.length < 1) await Promise.resolve();
  const good = files.openPullFiles(DIR, onGitHub({ maxAge: 0 }));
  while (waiting.length < 2) await Promise.resolve();
  waiting[1](open([changed(7, ['x.js'])]));
  assert.equal((await good).ok, true);
  waiting[0]({ code: 1, stdout: '', stderr: 'refused' });
  assert.match((await late).error, /refused/);
  assert.equal((await files.keptPullFiles(DIR, onGitHub())).pulls[0].number, 7);
  // One that is on its way is waited for, and gives nothing when it fails.
  const failing = files.openPullFiles(DIR, onGitHub({ maxAge: 0 }));
  while (waiting.length < 3) await Promise.resolve();
  const kept = files.keptPullFiles(DIR, onGitHub());
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  waiting[2]({ code: 1, stdout: '', stderr: 'refused' });
  assert.deepEqual([(await failing).ok ?? false, await kept], [false, null]);
});

test('the page of a pull request finds its files among those, and asks nothing', async () => {
  const quiet = { getSetting: () => ({}), log: { warn() {} } };
  assert.equal(await files.keptPullFiles(DIR, onGitHub()), null);
  const calls = gh(({ variables }) => (variables.first ? open([changed(1, ['a.js', 'b.js']), changed(2, ['b.js']), changed(3, ['c.js'])]) : json({ data: { repository: { own: { files: { pageInfo: {}, nodes: [] } }, open: { totalCount: 0, nodes: [] } } } })));
  await files.openPullFiles(DIR, onGitHub());
  overlap.kept.clear();
  assert.deepEqual(await overlap.overlapping(DIR, { forge: 'github', number: 1 }, quiet), { ok: true, incomplete: false, items: [{ number: 2, title: 'Pull 2', url: 'u2', files: ['b.js'] }] });
  assert.equal(calls.length, 1);
  await overlap.overlapping(DIR, { forge: 'github', number: 40 }, quiet);
  assert.equal(calls.length, 2, 'one that is not among them, such as one just opened, is asked for');
  overlap.kept.clear();
});

test('the merge requests of GitLab: their files in one request, and a project that is not there', async () => {
  const where = onGitHub({ forge: 'gitlab' });
  const nodes = [
    { iid: '4', title: 'One', webUrl: 'w', diffStats: [{ path: 'a.js' }] },
    { title: 'Two', webUrl: 'x', diffStats: null },
  ];
  glab = glabRig([[/graphql/, json({ data: { project: { open: { count: 3, nodes } } } })]]);
  assert.deepEqual(await files.openPullFiles(DIR, where), {
    ok: true,
    isCut: true,
    pulls: [
      { number: 4, title: 'One', url: 'w', files: ['a.js'], cut: false },
      { number: 0, title: 'Two', url: 'x', files: [], cut: false },
    ],
  });
  assert.equal((await files.keptPullFiles(DIR, where)).pulls.length, 2);
  assert.equal(await files.keptPullFiles(DIR, onGitHub()), null, 'the folder has no remote on GitHub');
  assert.equal(glab.calls.filter(({ endpoint }) => endpoint === 'graphql').length, 1);
  glab.stop();
  files.forgetPullFiles();
  glab = glabRig([[/graphql/, json({ data: { project: null } })]]);
  assert.equal((await files.openPullFiles(DIR, where)).code, 'not-found');
  glab.stop();
  glab = glabRig([[/graphql/, refused(502, 'Bad gateway')]]);
  assert.match((await files.openPullFiles(DIR, where)).error, /Bad gateway|502/);
  glab.stop();
  glab = glabRig([], { remoteUrl: 'git@github.com:acme/widgets.git' });
  assert.ok((await files.openPullFiles(DIR, where)).error);
});
