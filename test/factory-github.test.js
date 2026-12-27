// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createGithub } = require(srcPaths.file('src/main/factory/github'));

const REPO = 'acme/widgets';
const OID = 'a'.repeat(40);

/** A gh stand-in: `answers` is a list of [code, stdout, stderr] taken in order, and every call is recorded. */
function setup(...answers) {
  const calls = [];
  const run = async (args, opts = {}) => {
    calls.push({ args, opts });
    const [code = 0, stdout = '', stderr = ''] = answers[calls.length - 1] ?? [];
    return { code, stdout, stderr };
  };
  return { gh: createGithub(run, async () => {}), calls };
}

const json = (value) => [0, JSON.stringify(value)];

test('listLabeledIssues reads the open labeled issues through the API, with the author association, and leaves pull requests out', async () => {
  const { gh, calls } = setup(
    json([
      { number: 4, title: 'T', body: 'B', html_url: 'u', user: { login: 'ann' }, author_association: 'OWNER', created_at: 'd' },
      { number: 5, title: 'T2', body: null, html_url: 'u2', user: null, author_association: 'NONE', created_at: 'd2' },
      { number: 6, title: 'A pull request', body: '', html_url: 'u3', user: { login: 'bob' }, author_association: 'MEMBER', created_at: 'd3', pull_request: { url: 'x' } },
    ]),
  );
  const issues = await gh.listLabeledIssues('git.example.com/acme/widgets', 'needs work');
  assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/issues?labels=needs%20work&state=open&per_page=100', '--hostname', 'git.example.com']);
  assert.equal(calls[0].opts.timeoutMs, 30_000);
  assert.deepEqual(issues, [
    { number: 4, title: 'T', body: 'B', url: 'u', author: 'ann', authorAssociation: 'OWNER', createdAt: 'd' },
    { number: 5, title: 'T2', body: '', url: 'u2', author: '', authorAssociation: 'NONE', createdAt: 'd2' },
  ]);
});

/** The GraphQL answer of the edit times: one page per list of comments. */
const edits = (...pages) => json(pages.map(({ body = null, comments = [] }) => ({ data: { repository: { issue: { lastEditedAt: body, comments: { nodes: comments } } } } })));

test('issue gives the issue with its comments, the association of its author and when the texts were last edited', async () => {
  const { gh, calls } = setup(
    json({
      number: 7,
      title: 'T',
      body: 'B',
      url: 'u',
      author: { login: 'ann' },
      state: 'OPEN',
      comments: [
        { author: { login: 'bob' }, body: 'hi', createdAt: 'c', authorAssociation: 'MEMBER', id: 'IC_1' },
        { author: null, body: 'x', createdAt: 'c2', authorAssociation: 'NONE', id: 'IC_2' },
        { author: { login: 'eve' }, body: 'late', createdAt: 'c3', authorAssociation: 'NONE', id: 'IC_beyond' },
      ],
    }),
    json({ number: 7, author_association: 'CONTRIBUTOR' }),
    edits({ body: '2026-01-02T00:00:00Z', comments: [{ id: 'IC_1', lastEditedAt: null }] }, { comments: [{ id: 'IC_2', lastEditedAt: '2026-01-03T00:00:00Z' }] }),
  );
  const got = await gh.issue('git.example.com/acme/widgets', 7);
  assert.deepEqual(calls[0].args, ['issue', 'view', '7', '-R', 'git.example.com/acme/widgets', '--json', 'number,title,body,url,author,state,comments']);
  assert.deepEqual(calls[1].args, ['api', 'repos/acme/widgets/issues/7', '--hostname', 'git.example.com']);
  assert.deepEqual(calls[2].args.slice(0, 6), ['api', 'graphql', '--paginate', '--slurp', '--hostname', 'git.example.com']);
  assert.ok(calls[2].args.includes('owner=acme') && calls[2].args.includes('name=widgets') && calls[2].args.includes('number=7'));
  assert.match(
    calls[2].args.find((a) => a.startsWith('query=')),
    /lastEditedAt/,
  );
  assert.deepEqual(got, {
    number: 7,
    title: 'T',
    body: 'B',
    url: 'u',
    author: 'ann',
    authorAssociation: 'CONTRIBUTOR',
    state: 'OPEN',
    bodyEditedAt: '2026-01-02T00:00:00Z',
    comments: [
      { author: 'bob', body: 'hi', createdAt: 'c', authorAssociation: 'MEMBER', editedAt: null },
      { author: '', body: 'x', createdAt: 'c2', authorAssociation: 'NONE', editedAt: '2026-01-03T00:00:00Z' },
      { author: 'eve', body: 'late', createdAt: 'c3', authorAssociation: 'NONE', editedAt: '9999-12-31T23:59:59Z' },
    ],
  });
});

test('issue says a body that was never edited has no edit time', async () => {
  const { gh } = setup(json({ number: 7, title: 'T', body: 'B', url: 'u', author: { login: 'ann' }, state: 'OPEN', comments: [] }), json({ author_association: 'NONE' }), edits({}));
  assert.equal((await gh.issue(REPO, 7)).bodyEditedAt, null);
});

test('issueComments reads every page of the comments of an issue, with who wrote them and when', async () => {
  const page1 = [{ user: { login: 'ann' }, body: 'one', created_at: 't1', updated_at: 't1', author_association: 'OWNER' }];
  const page2 = [{ user: null, body: null, created_at: 't2' }];
  const { gh, calls } = setup(json([page1, page2]));
  assert.deepEqual(await gh.issueComments(REPO, 9), [
    { author: 'ann', body: 'one', createdAt: 't1' },
    { author: '', body: '', createdAt: 't2' },
  ]);
  assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/issues/9/comments?per_page=100', '--paginate', '--slurp']);
});

test('labelActor gives the actor of the last matching labeled event across pages', async () => {
  const page1 = [{ event: 'labeled', label: { name: 'factory' }, actor: { login: 'old', type: 'User' }, created_at: 't1' }, { event: 'commented' }, { event: 'labeled', label: { name: 'bug' }, actor: { login: 'x', type: 'User' } }];
  const page2 = [{ event: 'labeled', label: { name: 'factory' }, actor: { login: 'bot[bot]', type: 'Bot' }, created_at: 't2' }, { event: 'unlabeled' }, { event: 'labeled' }];
  const { gh, calls } = setup(json([page1, page2]));
  assert.deepEqual(await gh.labelActor(REPO, 9, 'factory'), { login: 'bot[bot]', type: 'Bot', at: 't2', renamedAt: null });
  assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/issues/9/timeline', '--paginate', '--slurp']);
});

test('labelActor also gives the time of the last rename of the issue', async () => {
  const labeled = { event: 'labeled', label: { name: 'factory' }, actor: { login: 'maya', type: 'User' }, created_at: '2026-01-01T00:00:00Z' };
  const { gh } = setup(json([[labeled, { event: 'renamed', created_at: '2026-01-02T00:00:00Z' }], [{ event: 'renamed', created_at: '2026-01-03T00:00:00Z' }]]));
  assert.deepEqual(await gh.labelActor(REPO, 9, 'factory'), { login: 'maya', type: 'User', at: '2026-01-01T00:00:00Z', renamedAt: '2026-01-03T00:00:00Z' });
});

test('labelActor is null when the last actor is gone (a deleted account)', async () => {
  const { gh } = setup(json([[{ event: 'labeled', label: { name: 'factory' }, actor: null }]]));
  assert.equal(await gh.labelActor(REPO, 9, 'factory'), null);
});

test('labelActor is null when the label was never put on, and names the host', async () => {
  const { gh, calls } = setup(json([[{ event: 'closed' }]]));
  assert.equal(await gh.labelActor('git.example.com/acme/widgets', 9, 'factory'), null);
  assert.deepEqual(calls[0].args.slice(-2), ['--hostname', 'git.example.com']);
});

test('canWrite is true for admin, maintain and write, false for read, a 404, an error or a bad login', async () => {
  for (const [permission, expected] of [
    ['admin', true],
    ['maintain', true],
    ['write', true],
    ['triage', false],
    ['read', false],
  ]) {
    const { gh, calls } = setup(json({ permission }));
    assert.equal(await gh.canWrite(REPO, 'ann'), expected, permission);
    assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/collaborators/ann/permission']);
  }
  const missing = setup([1, '', 'gh: Not Found (HTTP 404)']);
  assert.equal(await missing.gh.canWrite(REPO, 'stranger'), false);
  const bot = setup(json({ permission: 'write' }));
  assert.equal(await bot.gh.canWrite('git.example.com/acme/widgets', 'dependabot[bot]'), true);
  assert.deepEqual(bot.calls[0].args, ['api', 'repos/acme/widgets/collaborators/dependabot%5Bbot%5D/permission', '--hostname', 'git.example.com']);
  const bad = setup();
  assert.equal(await bad.gh.canWrite(REPO, 'a/../b'), false);
  assert.equal(bad.calls.length, 0);
});

test('commentIssue sends the body on stdin', async () => {
  const { gh, calls } = setup([0, 'https://github.com/acme/widgets/issues/3#issuecomment-1']);
  assert.equal(await gh.commentIssue(REPO, 3, 'Hello\nworld'), undefined);
  assert.deepEqual(calls[0].args, ['issue', 'comment', '3', '-R', REPO, '--body-file', '-']);
  assert.equal(calls[0].opts.input, 'Hello\nworld');
});

test('createDraftPr passes every text as one argument, the body on stdin, and parses the URL', async () => {
  const { gh, calls } = setup([0, 'Creating draft pull request...\nhttps://github.com/acme/widgets/pull/42\n']);
  const made = await gh.createDraftPr(REPO, { base: 'main', head: 'job/x y; rm', title: 'Add "things"', body: 'Body text' });
  assert.deepEqual(made, { number: 42, url: 'https://github.com/acme/widgets/pull/42' });
  assert.deepEqual(calls[0].args, ['pr', 'create', '-R', REPO, '--draft', '--base', 'main', '--head', 'job/x y; rm', '--title', 'Add "things"', '--body-file', '-']);
  assert.equal(calls[0].opts.input, 'Body text');
  assert.equal(calls[0].opts.timeoutMs, 120_000);
});

test('createDraftPr fails when gh prints no URL', async () => {
  const { gh } = setup([0, 'done\n']);
  await assert.rejects(gh.createDraftPr(REPO, { base: 'main', head: 'h', title: 't', body: 'b' }), /no pull request URL: done/);
});

test('createDraftPr reads a long answer with no URL in a blink, and the URL of a host with a path', async () => {
  // gh's answer is read with a pattern that, from every `https://`, looked for `/pull/` to the end of the text: minutes at this size.
  const { gh } = setup([0, 'https://'.repeat(60_000)]);
  const begun = performance.now();
  await assert.rejects(gh.createDraftPr(REPO, { base: 'main', head: 'h', title: 't', body: 'b' }), /no pull request URL/);
  assert.ok(performance.now() - begun < 2000, `${String(performance.now() - begun)} ms`);
  const other = setup([0, 'noise https://\nhttps://git.example.com/code/acme/widgets/pull/7\n']);
  assert.deepEqual(await other.gh.createDraftPr(REPO, { base: 'main', head: 'h', title: 't', body: 'b' }), { number: 7, url: 'https://git.example.com/code/acme/widgets/pull/7' });
});

test('prView gives the fields the factory reads, and the merge commit of a merged pull request', async () => {
  const view = { number: 8, url: 'u', state: 'OPEN', isDraft: true, headRefOid: OID, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null, extra: 1 };
  const { gh, calls } = setup(json(view));
  const { extra, ...expected } = view;
  assert.equal(extra, 1);
  assert.deepEqual(await gh.prView(REPO, 8), expected);
  assert.deepEqual(calls[0].args, ['pr', 'view', '8', '-R', REPO, '--json', 'number,url,state,isDraft,headRefOid,baseRefName,mergeable,mergeCommit']);
  const merged = setup(json({ ...view, state: 'MERGED', mergeCommit: { oid: OID } }));
  assert.equal((await merged.gh.prView(REPO, 8)).mergeCommit, OID);
  const odd = setup(json({ ...view, state: 'MERGED', mergeCommit: { oid: 'not a commit' } }));
  assert.equal((await odd.gh.prView(REPO, 8)).mergeCommit, null, 'what is not a commit id is not told');
  const none = setup(json({ ...view, mergeCommit: undefined }));
  assert.equal((await none.gh.prView(REPO, 8)).mergeCommit, null);
});

test('findOpenPr gives the open pull request of a head branch of the repository itself, or null', async () => {
  const mine = { number: 12, url: 'https://github.com/acme/widgets/pull/12', headRepositoryOwner: { login: 'acme' }, extra: true };
  const found = setup(json([mine]));
  assert.deepEqual(await found.gh.findOpenPr(REPO, 'job/003-x'), { number: 12, url: 'https://github.com/acme/widgets/pull/12' });
  assert.deepEqual(found.calls[0].args, ['pr', 'list', '-R', REPO, '--head', 'job/003-x', '--state', 'open', '--json', 'number,url,headRepositoryOwner', '--limit', '100']);
  const none = setup(json([]));
  assert.equal(await none.gh.findOpenPr(REPO, 'job/x'), null);
  await assert.rejects(none.gh.findOpenPr(REPO, '-x'), /Not a branch name/);
  assert.equal(none.calls.length, 1);
});

test('findOpenPr never takes the pull request of a fork that uses the same branch name', async () => {
  const fork = { number: 99, url: 'https://github.com/acme/widgets/pull/99', headRepositoryOwner: { login: 'stranger' } };
  const gone = { number: 98, url: 'https://github.com/acme/widgets/pull/98', headRepositoryOwner: null };
  const mine = { number: 12, url: 'https://github.com/acme/widgets/pull/12', headRepositoryOwner: { login: 'ACME' } };
  assert.equal(await setup(json([fork, gone])).gh.findOpenPr(REPO, 'job/003-x'), null);
  assert.deepEqual(await setup(json([fork, gone, mine])).gh.findOpenPr('git.example.com/acme/widgets', 'job/003-x'), { number: 12, url: mine.url });
});

test('mergedPr says whether a merged pull request of the repository itself ended at that commit', async () => {
  const mine = { headRefOid: OID, headRepositoryOwner: { login: 'ACME' } };
  const found = setup(json([mine]));
  assert.equal(await found.gh.mergedPr(REPO, 'feature/x', OID), true);
  assert.deepEqual(found.calls[0].args, ['pr', 'list', '-R', REPO, '--head', 'feature/x', '--state', 'merged', '--json', 'headRefOid,headRepositoryOwner', '--limit', '100']);
  const others = [
    { ...mine, headRefOid: 'f'.repeat(40) },
    { ...mine, headRepositoryOwner: { login: 'stranger' } },
  ];
  assert.equal(await setup(json(others)).gh.mergedPr(REPO, 'feature/x', OID), false);
  await assert.rejects(setup(json([])).gh.mergedPr(REPO, '-x', OID), /Not a branch name/);
});

test('closePr closes the pull request by number', async () => {
  const { gh, calls } = setup([0]);
  await gh.closePr(REPO, 8);
  assert.deepEqual(calls[0].args, ['pr', 'close', '8', '-R', REPO]);
  await assert.rejects(gh.closePr(REPO, 0), /Not an issue or pull request number/);
});

test('markReady and editBase run their gh commands', async () => {
  const { gh, calls } = setup([0], [0]);
  await gh.markReady(REPO, 8);
  await gh.editBase(REPO, 8, 'main');
  assert.deepEqual(calls[0].args, ['pr', 'ready', '8', '-R', REPO]);
  assert.deepEqual(calls[1].args, ['pr', 'edit', '8', '-R', REPO, '--base', 'main']);
});

test('mergePr merges only the head commit given and needs 40 hex characters', async () => {
  const { gh, calls } = setup([0]);
  await gh.mergePr(REPO, 8, OID);
  assert.deepEqual(calls[0].args, ['pr', 'merge', '8', '-R', REPO, '--merge', '--match-head-commit', OID]);
  assert.equal(calls[0].opts.timeoutMs, 120_000);
  await assert.rejects(gh.mergePr(REPO, 8, 'abc123'), /Not a commit id/);
  await assert.rejects(gh.mergePr(REPO, 8, `${OID}0`), /Not a commit id/);
  assert.equal(calls.length, 1);
});

test('baseProtection is true when the classic protection requires pull requests, without asking for rulesets', async () => {
  const { gh, calls } = setup(json({ required_pull_request_reviews: { required_approving_review_count: 1 } }));
  assert.equal(await gh.baseProtection(REPO, 'release/1.x'), true);
  assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/branches/release/1.x/protection']);
  assert.equal(calls.length, 1);
});

test('baseProtection falls back to the rulesets on a 404, or on a protection that does not require pull requests', async () => {
  const rule = setup([1, '', 'gh: Branch not protected (HTTP 404)'], json([{ type: 'deletion' }, { type: 'pull_request' }]));
  assert.equal(await rule.gh.baseProtection('git.example.com/acme/widgets', 'main'), true);
  assert.deepEqual(rule.calls[1].args, ['api', 'repos/acme/widgets/rules/branches/main', '--hostname', 'git.example.com']);
  const checksOnly = setup(json({ required_status_checks: { strict: true }, enforce_admins: { enabled: true } }), json([{ type: 'deletion' }]));
  assert.equal(await checksOnly.gh.baseProtection(REPO, 'main'), false);
  assert.equal(checksOnly.calls.length, 2);
  const checksAndRule = setup(json({ required_status_checks: {} }), json([{ type: 'pull_request' }]));
  assert.equal(await checksAndRule.gh.baseProtection(REPO, 'main'), true);
  const empty = setup(json({}), json([{ type: 'deletion' }]));
  assert.equal(await empty.gh.baseProtection(REPO, 'main'), false);
  const notList = setup(json({}), json({}));
  assert.equal(await notList.gh.baseProtection(REPO, 'main'), false);
});

test('baseProtection is false when neither exists and an error otherwise', async () => {
  const none = setup([1, '', 'HTTP 404'], [1, '', 'gh: Not Found (HTTP 404)']);
  assert.equal(await none.gh.baseProtection(REPO, 'main'), false);
  const forbidden = setup([1, '', 'gh: Resource not accessible by personal access token (HTTP 403)']);
  await assert.rejects(forbidden.gh.baseProtection(REPO, 'main'), /gh api repos.*failed: gh: Resource not accessible by personal access token \(HTTP 403\)/);
  const rulesForbidden = setup([1, '', 'HTTP 404'], [1, '', 'gh: Must have admin rights to Repository. (HTTP 403)']);
  await assert.rejects(rulesForbidden.gh.baseProtection(REPO, 'main'), /HTTP 403/);
  const down = [1, '', 'gh: Server Error (HTTP 500)'];
  const upgrade404 = setup(down, down, down);
  await assert.rejects(upgrade404.gh.baseProtection(REPO, 'main'), /HTTP 500/);
  const rulesFail = setup([1, '', 'HTTP 404'], down, down, down);
  await assert.rejects(rulesFail.gh.baseProtection(REPO, 'main'), /HTTP 500/);
  for (const bad of ['', '-x', 'a b', 'a\u0001b']) await assert.rejects(none.gh.baseProtection(REPO, bad), /Not a branch name/);
});

const PLAN_LIMIT = 'gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)';

test('baseProtection is null when GitHub says the plan has no protection for a private repository', async () => {
  const both = setup([1, '', PLAN_LIMIT], [1, '', PLAN_LIMIT]);
  assert.equal(await both.gh.baseProtection(REPO, 'main'), null);
  assert.equal(both.calls.length, 2);
  const onlyProtection = setup([1, '', PLAN_LIMIT], json([{ type: 'deletion' }]));
  assert.equal(await onlyProtection.gh.baseProtection(REPO, 'main'), null);
  const onlyRules = setup([1, '', 'HTTP 404'], [1, '', PLAN_LIMIT]);
  assert.equal(await onlyRules.gh.baseProtection(REPO, 'main'), null);
  const ruleStands = setup([1, '', PLAN_LIMIT], json([{ type: 'pull_request' }]));
  assert.equal(await ruleStands.gh.baseProtection(REPO, 'main'), true);
});

test('failingChecks names the check runs of the base that failed', async () => {
  const { gh, calls } = setup(
    json({
      check_runs: [
        { name: 'lint', conclusion: 'success' },
        { name: 'tests', conclusion: 'failure' },
        { name: 'slow', conclusion: null },
      ],
    }),
  );
  assert.deepEqual(await gh.failingChecks('git.example.com/acme/widgets', 'release/1.x'), ['tests']);
  assert.deepEqual(calls[0].args, ['api', 'repos/acme/widgets/commits/release/1.x/check-runs?per_page=100', '--hostname', 'git.example.com']);
  assert.deepEqual(await setup(json({})).gh.failingChecks(REPO, 'main'), []);
  await assert.rejects(setup([1, '', 'HTTP 404']).gh.failingChecks(REPO, 'main'), /gh api repos.*failed/);
});

test('repoMeta reads the repository and whether the viewer can write', async () => {
  for (const [viewerPermission, expected] of [
    ['ADMIN', true],
    ['MAINTAIN', true],
    ['WRITE', true],
    ['TRIAGE', false],
    ['READ', false],
  ]) {
    const { gh, calls } = setup(json({ nameWithOwner: 'acme/widgets', mergeCommitAllowed: true, viewerPermission }));
    assert.deepEqual(await gh.repoMeta(REPO), { nameWithOwner: 'acme/widgets', mergeCommitAllowed: true, canWrite: expected });
    assert.deepEqual(calls[0].args, ['repo', 'view', REPO, '--json', 'nameWithOwner,mergeCommitAllowed,viewerPermission']);
  }
});

test('a failing gh throws an Error with its stderr, or its stdout, or its exit code', async () => {
  const a = setup([1, '', '  gh: Could not resolve to a Repository \n']);
  await assert.rejects(a.gh.repoMeta(REPO), { message: 'gh repo view failed: gh: Could not resolve to a Repository' });
  const b = setup([1, 'stdout words', '']);
  await assert.rejects(b.gh.markReady(REPO, 1), { message: 'gh pr ready failed: stdout words' });
  const c = setup([2, '', ''], [null, '', '']);
  await assert.rejects(c.gh.markReady(REPO, 1), { message: 'gh pr ready failed: exit code 2' });
  await assert.rejects(c.gh.markReady(REPO, 1), { message: 'gh pr ready failed: exit code null' });
});

test('gh output that is not JSON is an error', async () => {
  const { gh } = setup([0, 'not json']);
  await assert.rejects(gh.prView(REPO, 1), /no valid JSON for the pull request/);
});

test('a bad repository or number is refused before gh is called', async () => {
  const { gh, calls } = setup();
  for (const repo of ['widgets', 'a/b/c/d', 'acme/wid gets', 'acme/', '../x/y']) {
    await assert.rejects(gh.repoMeta(repo), /Not a repository/, repo);
  }
  for (const n of [0, -1, 1.5, NaN]) await assert.rejects(gh.markReady(REPO, n), /Not an issue or pull request number/);
  assert.equal(calls.length, 0);
});

test('an answer that leaves out what was asked for is an error, not an empty answer', async () => {
  await assert.rejects(setup(json(null)).gh.prView(REPO, 1), /gh left out a part of its answer/);
  await assert.rejects(setup(json({})).gh.listLabeledIssues(REPO, 'factory'), /gh gave no list/);
});

test('issue does not trust a comment GitHub gave no edit time for', async () => {
  const comment = { id: 'c1', author: { login: 'ann' }, body: 'hi', createdAt: 'c', authorAssociation: 'MEMBER' };
  const view = json({ number: 7, title: 'T', body: 'B', url: 'u', author: { login: 'ann' }, state: 'OPEN', comments: [comment] });
  const page = { data: { repository: { issue: { lastEditedAt: null, comments: { nodes: [{ id: 'c1' }] } } } } };
  const { gh } = setup(view, json({ author_association: 'NONE' }), json([page]));
  assert.equal((await gh.issue(REPO, 7)).comments[0].editedAt, '9999-12-31T23:59:59Z');
});

test('mergeState reads what GitHub says of merging a pull request now, and nothing when it says nothing', async () => {
  const { gh, calls } = setup(json({ mergeStateStatus: 'CLEAN' }), json({}));
  assert.equal(await gh.mergeState(REPO, 7), 'CLEAN');
  assert.deepEqual(calls[0].args, ['pr', 'view', '7', '-R', REPO, '--json', 'mergeStateStatus']);
  assert.equal(await gh.mergeState(REPO, 7), '');
});
