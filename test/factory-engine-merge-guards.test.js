// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What guards a merge the engine makes alone (src/main/factory/engine-finish.ts): one merge at a time into a base branch,
// what no longer holds a merge back at that level, and what the user is told when GitHub or git refuses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const url = (n) => `https://example.test/pull/${n}`;
const merging = (seq, over = {}) => ({
  seq,
  stage: 'merging',
  level: 'merge',
  round: 1,
  worktree: `/wt/job${seq}`,
  branch: `job/00${seq}-job`,
  pr: { number: 6 + seq, url: url(6 + seq) },
  ...over,
});
const view = (number, state, over = {}) => ({ number, url: url(number), state, isDraft: false, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null, ...over });

function rig(over = {}) {
  const h = createRig();
  h.enable({ level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', ...over });
  return h;
}

/** A GitHub that shows each pull request open until `mergePr` is called for it. */
function github(h) {
  const merged = new Set();
  h.deps.github.prView = async (repo, number) => view(number, merged.has(number) ? 'MERGED' : 'OPEN');
  h.deps.github.mergePr = async (repo, number) => {
    h.calls.push(['mergePr', repo, number]);
    merged.add(number);
  };
  return merged;
}

/** A gate that takes a moment, and counts how many run together: `seen.peak`, and `seen.order` for the names of the jobs it ran for. */
function slowGate(h) {
  const seen = { active: 0, peak: 0, order: [] };
  h.state.gate = async ({ job }) => {
    seen.active += 1;
    seen.peak = Math.max(seen.peak, seen.active);
    seen.order.push(`gate ${job.id}`);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    seen.active -= 1;
    return { report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: '' }, log: 'ok\n' };
  };
  return seen;
}

test('two jobs that merge into the same base branch merge one after the other, the second on top of the first', async () => {
  const h = rig({ concurrency: 2 });
  github(h);
  const seen = slowGate(h);
  const mergePr = h.deps.github.mergePr;
  h.deps.github.mergePr = async (repo, number, head) => {
    seen.order.push(`merge ${number}`);
    return mergePr(repo, number, head);
  };
  h.job(merging(1));
  h.job(merging(2));
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.stage('002-job'), 'merged');
  assert.equal(seen.peak, 1, 'the checks of the two jobs never ran together');
  assert.deepEqual(seen.order, ['gate 001-job', 'merge 7', 'gate 002-job', 'merge 8']);
  h.cleanup();
});

test('two jobs that merge into different base branches do not wait for each other', async () => {
  const h = rig({ concurrency: 2 });
  const seen = slowGate(h);
  h.job(merging(1));
  h.job(merging(2, { baseBranch: 'release' }));
  const merged = new Set();
  h.deps.github.mergePr = async (repo, number) => {
    merged.add(number);
  };
  h.deps.github.prView = async (repo, number) => view(number, merged.has(number) ? 'MERGED' : 'OPEN', number === 8 ? { baseRefName: 'release' } : {});
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.equal(h.stage('002-job'), 'merged');
  assert.equal(seen.peak, 2);
  h.cleanup();
});

const APPROVING = { stage: 'approve', level: 'merge', round: 1, worktree: '/wt/job', branch: 'job/001-job', pr: { number: 7, url: url(7) } };

test('a job approved at merging alone that a guard caps at a pull request says why, in the job and in its notice', async () => {
  const cases = [
    ['no remote', { repo: null }, /no GitHub remote, so there is no pull request to merge/],
    ['no consent', { consent: false }, /consent to merge alone is not in place/],
  ];
  for (const [name, { repo, consent = true }, expected] of cases) {
    const h = createRig();
    if (repo === null) h.state.repo = null;
    h.enable({ level: 'merge', ...(consent ? { mergeConsentAt: '2026-12-01T00:00:00.000Z' } : {}) });
    h.job({ ...APPROVING, item: h.item('todo:t1') });
    await h.settle();
    const job = h.get('001-job');
    assert.equal(job.stage, 'pr-ready', name);
    assert.match(job.question, expected, name);
    assert.match(h.notices().at(-1), /^pr-ready\|(Pull request|Branch) ready: Item t1\. /, name);
    assert.ok(h.notices().at(-1).endsWith(job.question), name);
    assert.deepEqual(h.names('mergePr'), [], name);
    h.cleanup();
  }
});

test('at the level that merges, a base with no protection, one GitHub did not answer for and an answer nobody gave do not hold a merge back', async () => {
  const assumed = { assumed: { text: 'Blue\nSmall', at: '2026-12-18T00:00:00.000Z' } };
  const cases = [
    ['protection gone while the checks ran', { maxLevel: null, ok: false }, {}, /into main: Item t1\. Pull request #7\. Nobody read it before it was merged\. No test/],
    ['an assumed answer', { maxLevel: 'merge', ok: true }, { recovery: assumed }, /Nobody answered its question, so it went on with: Blue; Small\. No test/],
    ['an assumed answer that is a sentence', { maxLevel: 'merge', ok: true }, { recovery: { assumed: { ...assumed.assumed, text: 'Use blue.' } } }, /went on with: Use blue\. No test/],
  ];
  for (const [name, preflight, over, told] of cases) {
    const h = rig();
    github(h);
    const gate = h.state.gate;
    h.state.gate = (input) => {
      h.state.preflight = () => ({ local: false, repo: h.state.repo, items: [], ...preflight });
      return gate(input);
    };
    h.job({ ...APPROVING, item: h.item('todo:t1'), ...over });
    await h.settle();
    assert.equal(h.stage('001-job'), 'merged', name);
    assert.equal(h.names('mergePr').length, 1, name);
    assert.match(h.notices().at(-1), told, name);
    h.cleanup();
  }
});

test('at the level that merges, a change to delicate files is merged, and the notice names them', async () => {
  const h = rig();
  github(h);
  h.deps.gitOps.changes = async () => [
    { status: 'M', path: 'db/migrations/1.sql' },
    { status: 'M', path: 'src/auth.ts' },
    { status: 'D', path: 'test/a.test.js' },
  ];
  h.deps.gitOps.packageChanges = async () => ({ dependencies: true, scripts: false });
  h.job({ ...APPROVING, item: h.item('todo:t1') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.match(h.deps.files.read(h.P, '001-job', 'round-1/delicate.md'), /^Dependencies changed\.\nA database migration changed\.\n/);
  assert.match(h.notices().at(-1), /Worth a look: Dependencies changed; A database migration changed; A security-sensitive path changed \(.+\); Test files were removed \(test\/a\.test\.js\)\. /);
  h.cleanup();
});

test('at the level that merges, a no of the approver is work for the builder: it gets the reason, and the job goes on to the merge', async () => {
  const unmet = [{ criterion: 'It says so', met: false, how: 'No test.' }];
  const cases = [
    [{ forHuman: ' Look at src/a.ts:3. ', why: 'A bug.', acceptance: unmet }, [/Not met: No test\./, /Look at src\/a\.ts:3\./]],
    [{ forHuman: ' ', why: 'A bug.', acceptance: [] }, [/A bug\./]],
    [{ forHuman: '', why: '', acceptance: [] }, [/The approver gave no reason\./]],
  ];
  for (const [output, told] of cases) {
    const h = rig();
    github(h);
    const { approve } = h.deps.stages.impl;
    let asked = 0;
    h.deps.stages.impl.approve = async (job, opts) => {
      asked += 1;
      return asked > 1 ? approve(job, opts) : { outcome: { stage: 'approve', decision: 'ESCALATE' }, output: { decision: 'ESCALATE', ...output }, costUsd: 0 };
    };
    h.job({ ...APPROVING, item: h.item('todo:t1') });
    await h.settle();
    const job = h.get('001-job');
    assert.deepEqual([job.stage, job.round, asked], ['merged', 2, 2]);
    const sent = h.deps.files
      .list(h.P, job.id)
      .map((name) => h.deps.files.read(h.P, job.id, name))
      .join('\n');
    for (const text of told) assert.match(sent, text);
    assert.ok(!h.notices().some((notice) => notice.startsWith('needs-human')));
    h.cleanup();
  }
});

test('a merge held back because the level of the job was lowered says so', async () => {
  const lowered = rig();
  github(lowered);
  lowered.job(merging(1, { level: 'pr' }));
  await lowered.settle();
  assert.match(lowered.get('001-job').question, /Merging alone was turned off for this job/);
  lowered.cleanup();
});

test('a level lowered, or a consent taken back, while the checks of GitHub are read stops the merge at the last moment', async () => {
  const changes = [
    [(h) => h.deps.store.saveJob({ ...h.get('001-job'), level: 'pr' }), /Merging alone was turned off for this job/],
    [(h) => h.enable({ level: 'merge' }), /./],
  ];
  for (const [change, reason] of changes) {
    const h = rig();
    github(h);
    const read = h.deps.github.prChecks;
    h.deps.github.prChecks = async (...args) => {
      change(h);
      return read(...args);
    };
    h.job(merging(1));
    await h.settle();
    assert.equal(h.stage('001-job'), 'pr-ready');
    assert.match(h.get('001-job').question, reason);
    assert.ok(!h.calls.some(([name]) => name === 'mergePr'), 'nothing was merged');
    h.cleanup();
  }
});

/** A GitHub that shows the pull request open until `mergePr` was called, then `lag` more looks, then merged (or `last` when it never is). */
function slowMerge(h, lag, last = 'MERGED') {
  let called = false;
  let looks = 0;
  h.deps.github.mergePr = async (repo, number) => {
    h.calls.push(['mergePr', repo, number]);
    called = true;
  };
  h.deps.github.prView = async (repo, number) => {
    if (!called) return view(number, 'OPEN');
    looks += 1;
    return view(number, looks > lag ? last : 'OPEN', looks > lag && last === 'MERGED' ? { mergeCommit: 'f'.repeat(40) } : {});
  };
}

test('a merge that GitHub shows late is waited for, and then told as a merge made alone', async () => {
  const h = rig();
  slowMerge(h, 2);
  h.job({ ...merging(1), item: h.item('todo:t1') });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  assert.deepEqual(h.names('sleep'), [
    ['sleep', 2000],
    ['sleep', 2000],
  ]);
  assert.match(h.notices().at(-1), /^merged-alone\|Merged by itself into main: Item t1\. Pull request #7\..*git revert -m 1 fffffff\.$/);
  h.cleanup();
});

test('a merge that GitHub never shows is a problem for the person, and one that it shows closed does not wait', async () => {
  const never = rig();
  slowMerge(never, 99, 'OPEN');
  never.job({ ...merging(1), item: never.item('todo:t1') });
  await never.settle();
  assert.equal(never.get('001-job').humanReason, 'merge');
  assert.equal(never.get('001-job').question, 'GitHub did not merge the pull request.');
  assert.equal(never.names('sleep').length, 4);
  never.cleanup();

  const closed = rig();
  slowMerge(closed, 0, 'CLOSED');
  closed.job(merging(1));
  await closed.settle();
  assert.equal(closed.get('001-job').humanReason, 'merge');
  assert.equal(closed.names('sleep').length, 0);
  closed.cleanup();
});

test('a refusal of GitHub or git is a merge that needs the person, in words with no path of this computer', async () => {
  const refusals = [
    ['a protection with required reviews', 'mergePr', 'gh pr merge failed: GraphQL: Pull request is not mergeable: the base branch policy prohibits the merge. (mergePullRequest) HTTP 405', /base branch policy prohibits the merge/],
    ['a head that moved', 'mergePr', 'gh pr merge failed: Head branch was modified. Review and try the merge again. HTTP 409', /Head branch was modified/],
    ['a timeout', 'markReady', 'gh pr ready failed: timed out after 30 s', /timed out/],
    ['a push that git refuses', 'push', 'fatal: unable to access /Users/someone/repo/.git: permission denied', /^fatal: unable to access \[path]: permission denied$/],
    ['a text that names no cause', 'push', 'The output is AI-generated.', /^Git or GitHub refused the merge\.$/],
  ];
  for (const [name, where, message, expected] of refusals) {
    const h = rig();
    github(h);
    if (where === 'push')
      h.deps.gitOps.push = async () => {
        throw new Error(message);
      };
    else
      h.deps.github[where] = async () => {
        throw new Error(message);
      };
    h.job({ ...merging(1), item: h.item('todo:t1') });
    if (where === 'markReady') h.deps.github.prView = async (repo, number) => view(number, 'OPEN', { isDraft: true });
    await h.settle();
    // A policy that prohibits the merge may be a check that did not start yet: it is asked again for ten minutes.
    if (name === 'a protection with required reviews') {
      assert.equal(h.stage('001-job'), 'merging', name);
      h.clock.t += 11 * 60_000;
      await h.settle();
    }
    const job = h.get('001-job');
    assert.equal(job.stage, 'needs-human', name);
    assert.equal(job.humanReason, 'merge', name);
    assert.match(job.question, expected, name);
    assert.ok(!job.question.includes('/Users'), name);
    assert.equal(h.notices().at(-1), `needs-human|The merge needs you: Item t1. ${job.question} Merge it yourself, or open the job and send it back.`, name);
    h.cleanup();
  }
});
