// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask Reviewer (src/main/agents/quality/reviews.ts and review-text.ts): who judges what, what is sent with its secrets
// masked, what a verdict holds for, and when a pass says nothing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { agent, qualityWorld, runGit, git, branchRepo, commit, ownGitConfig, head, write } = require('./helpers/agent-quality-world');
const paths = require('../testing/paths');

const reviews = require(paths.file('src/main/agents/quality/reviews.ts'));
const text = require(paths.file('src/main/agents/quality/review-text.ts'));

ownGitConfig();

const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const PASS = JSON.stringify({ verdict: 'pass', summary: 'Fine.', findings: [] });

function world({ profiles, enabled = ['claude', 'codex', 'opencode'], answer = PASS, repositories, worked = 'claude', changes = { 'a.txt': 'two\n' } } = {}) {
  const base = qualityWorld(profiles);
  const repo = branchRepo();
  write(repo.root, changes);
  const asked = [];
  const state = { answer, request: `Do it with ${TOKEN}`, plan: 'Phase one', landing: null, enabled, used: [] };
  const session = () => ({ projectId: 'p1', folder: repo.root, cli: worked, repositories: repositories ?? [repo.root] });
  const deps = {
    store: base.store,
    git: runGit,
    profile: base.profile,
    memory: (profileId, projectId) => {
      asked.memoryOf = [profileId, projectId];
      return [{ text: 'Check the tests.' }];
    },
    session: (id) => (id === 's1' ? session() : null),
    requestOf: async () => state.request,
    planOf: () => state.plan,
    isCliEnabled: (cli) => state.enabled.includes(cli),
    landingRefusal: async () => state.landing,
    used: ({ id }) => state.used.push(id),
    ask: async (question, signal) => {
      asked.push({ question, signal });
      return state.answer;
    },
    now: base.now,
    newId: base.newId,
  };
  return { ...base, repo, deps, asked, state };
}

const ask = (w, more = {}) => reviews.askReview(w.deps, { sessionId: 's1', profileId: 'a', ...more });
const preview = (w, more = {}) => reviews.previewReview(w.deps, { sessionId: 's1', profileId: 'a', ...more });

test('the reviewer gets the request, the plan and the diff with secrets masked, and its own memory', async () => {
  const w = world({ changes: { 'a.txt': `token = ${TOKEN}\n` } });
  w.state.plan = `use ${TOKEN}`;
  w.byId.set('a', agent('a', { instructions: ' Be strict. ' }));
  const review = await ask(w);
  const [{ question, signal }] = w.asked;
  assert.ok(!question.user.includes(TOKEN));
  assert.match(question.user, /## What was asked[\s\S]*## The plan[\s\S]*## Files changed\nM a\.txt[\s\S]*## Diff\n/);
  assert.match(question.system, /You are "Agent a"[\s\S]*## Your instructions\nBe strict\.\n\n## What you remember\n- Check the tests\./);
  assert.deepEqual(w.asked.memoryOf, ['a', 'p1']);
  assert.equal(question.askedFor, 's1');
  assert.equal(question.systemInFile, true);
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual([review.verdict, review.commit, review.branch, review.stale, review.profileName], ['pass', head(w.repo.root), 'work', false, 'Agent a']);
  assert.match(review.dirty, /^[0-9a-f]{64}$/);
  assert.deepEqual(w.state.used, ['a'], 'to judge is to work: the agent is a used one');
});

test('another CLI than the one that did the work reviews it, with the model of the agent only on its own', async () => {
  const w = world();
  assert.equal((await ask(w)).cli, 'codex');
  assert.deepEqual([w.asked[0].question.model, w.asked[0].question.effort], ['', '']);
  assert.equal((await ask(w, { cli: 'claude' })).cli, 'claude');
  assert.deepEqual([w.asked[1].question.model, w.asked[1].question.effort], ['opus', 'high']);
  // An agent of another CLI keeps it.
  assert.equal((await ask(w, { profileId: 'b', cli: 'nonsense' })).cli, 'codex');
  // With one CLI on there is no other.
  w.state.enabled = ['claude'];
  const seen = await preview(w);
  assert.deepEqual([seen.cli, seen.sameCli, seen.clis.map((one) => one.id)], ['claude', true, ['claude']]);
  await assert.rejects(ask(w, { cli: 'codex' }), /turned off in Settings/);
  assert.equal(w.asked.length, 3);
});

test('nothing is asked for a session, an agent or a folder that cannot be reviewed', async () => {
  const w = world({ profiles: [agent('a'), agent('old', { status: 'archived' }), agent('new', { approved: false })] });
  await assert.rejects(reviews.askReview(w.deps, { sessionId: 1, profileId: 'a' }), /Choose a session/);
  await assert.rejects(reviews.askReview(w.deps, { sessionId: 's1' }), /Choose a session/);
  await assert.rejects(ask(w, { sessionId: 'x' }), /not in a project/);
  for (const profileId of ['old', 'new', 'gone']) await assert.rejects(ask(w, { profileId }), /cannot review/);
  const none = world({ repositories: [] });
  await assert.rejects(ask(none), /does not work in a git repository/);
  const clean = world({ changes: {} });
  await assert.rejects(ask(clean), /nothing to review/);
  assert.equal(w.asked.length + none.asked.length + clean.asked.length, 0);
});

test('of several repositories the one asked for is reviewed, else the first with work of its own', async () => {
  const idle = branchRepo();
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-nocommit-'));
  git(empty, 'init', '--quiet');
  const busy = branchRepo();
  write(busy.root, { 'b.txt': 'new\n' });
  const w = world({ repositories: [empty, idle.root, busy.root], changes: {} });
  assert.equal((await preview(w)).folder, busy.root);
  assert.deepEqual((await preview(w)).folders, [empty, idle.root, busy.root]);
  write(idle.root, { 'c.txt': 'c\n' });
  assert.equal((await preview(w)).folder, idle.root);
  assert.equal((await preview(w, { folder: busy.root })).folder, busy.root);
  assert.equal((await preview(w, { folder: '/etc' })).folder, idle.root);
  const nothing = world({ repositories: [empty, branchRepo().root] });
  await assert.rejects(preview(nothing), /no commit/);
});

test('the preview counts what would be sent and says what a rule still asks', async () => {
  const w = world({ changes: { 'a.txt': `${TOKEN}\n` } });
  const seen = await preview(w);
  assert.deepEqual([seen.files, seen.masked, seen.cut, seen.landing], [1, 1, false, null]);
  assert.ok(seen.chars > 100);
  assert.equal(w.asked.length, 0);
  w.state.landing = 'No pass yet.';
  assert.deepEqual((await preview(w)).landing, { projectId: 'p1', folderPath: w.repo.root, commit: head(w.repo.root), reason: 'No pass yet.' });
});

test('a pass on a change with files of secrets or a diff too long to read is no pass', async () => {
  const secret = world({ changes: { '.env': 'PASSWORD=hunter2hunter2\n', 'a.txt': 'two\n' } });
  const said = await ask(secret);
  assert.equal(said.verdict, 'cannot-check');
  assert.match(said.summary, /Not read whole: these files may hold secrets and are not sent: \.env\. The reviewer said of the rest: Fine\./);
  assert.doesNotMatch(secret.asked[0].question.user, /hunter2/);
  const long = world({ changes: { 'a.txt': 'x'.repeat(text.DIFF_MAX) }, answer: JSON.stringify({ verdict: 'pass', summary: '', findings: [] }) });
  const cut = await ask(long);
  assert.equal(cut.verdict, 'cannot-check');
  assert.match(cut.summary, /the diff is too long \(\d+ characters, 200000 are read\)\. The reviewer said of the rest: no problem/);
  assert.match(long.asked[0].question.user, /## Diff \(cut: say cannot-check/);
  assert.ok(long.asked[0].question.user.length < text.DIFF_MAX + 1000);
});

test('a file renamed from a file of secrets is not sent, and issues stay issues', async () => {
  const w = world({ changes: {}, answer: JSON.stringify({ verdict: 'issues', summary: 'Bad.', findings: [{ severity: 'high', file: 'a', line: 2, text: `leaks ${TOKEN}` }] }) });
  git(w.repo.root, 'switch', '--quiet', 'main');
  commit(w.repo.root, { '.env': 'API_KEY=hunter2hunter2\nA=1\nB=2\nC=3\n' });
  git(w.repo.root, 'push', '--quiet', 'origin', 'main');
  git(w.repo.root, 'switch', '--quiet', '-c', 'move');
  git(w.repo.root, 'mv', '.env', 'config.txt');
  const review = await ask(w);
  assert.equal(review.verdict, 'issues');
  assert.doesNotMatch(w.asked[0].question.user, /hunter2/);
  assert.ok(!JSON.stringify(w.store.reviewsOfCommit('p1', review.commit)).includes(TOKEN));
});

test('a change git cannot show is not reviewed', async () => {
  const w = world();
  w.deps.git = (args, folder) => (args.includes('-M') && args.includes('--') && !args.includes('--name-status') ? Promise.resolve({ code: -1, stdout: '', stderr: 'too long' }) : runGit(args, folder));
  await assert.rejects(ask(w), /could not read/);
  assert.equal(w.asked.length, 0);
  assert.deepEqual(w.store.reviewsOfFolder(w.repo.root), []);
});

test('a verdict is outdated when the commit or the uncommitted changes differ, an override only with the commit', async () => {
  const w = world();
  assert.deepEqual(await reviews.reviewsOf(w.deps, 's1'), []);
  assert.deepEqual(await reviews.reviewsOf(w.deps, 'none'), []);
  assert.deepEqual(await reviews.reviewsOf(w.deps, 7), []);
  await ask(w);
  const over = { id: 'o', projectId: 'p1', folder: w.repo.root, branch: '', commit: head(w.repo.root), dirty: '', profileId: '', profileName: 'You', cli: '', verdict: 'override', summary: '', findings: [], at: '2027-01-01' };
  w.store.addReview(over);
  const stale = async () => (await reviews.reviewsOf(w.deps, 's1')).map((one) => [one.verdict, one.stale]);
  assert.deepEqual(await stale(), [
    ['override', false],
    ['pass', false],
  ]);
  write(w.repo.root, { 'a.txt': 'three\n' });
  assert.deepEqual(await stale(), [
    ['override', false],
    ['pass', true],
  ]);
  git(w.repo.root, 'commit', '--quiet', '-am', 'more');
  assert.deepEqual(await stale(), [
    ['override', true],
    ['pass', true],
  ]);
});

test('an answer that cannot be read is no pass', () => {
  assert.deepEqual(text.readVerdict('I think it is fine {not json}'), { verdict: 'cannot-check', summary: 'I think it is fine {not json}', findings: [] });
  assert.equal(text.readVerdict('').summary, 'The reviewer gave no answer.');
  assert.equal(text.readVerdict('{"verdict":"maybe","summary":"unsure"}').summary, 'unsure');
  assert.deepEqual(text.readVerdict('Here: {"verdict":"pass"} done'), { verdict: 'pass', summary: '', findings: [] });
});

test('findings make issues whatever the verdict says, and are cut to their shape', () => {
  const findings = [{ severity: 'high', file: 'f'.repeat(3000), line: 3.7, text: 't'.repeat(3000) }, { severity: 'low', file: 9, line: -1, text: 'b' }, { severity: 'huge', line: '4', text: 'c' }, { text: '   ' }, { text: 5 }, null];
  const read = text.readVerdict(JSON.stringify({ verdict: 'pass', summary: 's'.repeat(3000), findings }));
  assert.equal(read.verdict, 'issues');
  assert.equal(read.summary.length, 2000);
  assert.deepEqual(
    read.findings.map(({ severity, file, line, text: said }) => [severity, file.length, line, said.length]),
    [
      ['high', 2000, 3, 2000],
      ['low', 0, null, 1],
      ['medium', 0, null, 1],
    ],
  );
  assert.equal(text.readVerdict(JSON.stringify({ verdict: 'pass', findings: Array.from({ length: 50 }, () => ({ text: 'x' })) })).findings.length, 40);
  assert.deepEqual(text.readVerdict('{"verdict":"issues"}'), { verdict: 'issues', summary: '', findings: [] });
});

test('a reviewer with no instructions and no memory is told neither, and a missing request and plan are said', () => {
  const system = text.reviewSystem(agent('a', { instructions: '  ' }), []);
  assert.doesNotMatch(system, /## Your instructions|## What you remember/);
  const question = text.reviewQuestion({ request: '', plan: '', files: ['M a'], diff: 'd', cut: false });
  assert.match(question, /## What was asked\nNot known\.[\s\S]*## The plan\nThere is none\./);
});
