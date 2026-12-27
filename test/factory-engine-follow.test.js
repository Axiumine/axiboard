// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request while it waits for a person (engine-follow.ts), the base branch after a merge of the factory's own (engine-watch.ts), and
// what GitHub is asked for both (github-feedback.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createRig, HEAD } = require('../testing/factory-engine-rig');

const { createGithub } = require(srcPaths.file('src/main/factory/github'));

const MINUTE = 60_000;
const READY = { stage: 'pr-ready', worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3, reviewers: {}, pr: { number: 7, url: 'https://x/pull/7' } };
const fails = (...names) => ({ state: 'fail', commit: HEAD, failed: names.map((name) => ({ name, url: `https://x/${name}` })) });

/** A ready pull request, on a clock that is past the look of every 5 minutes. */
function ready(rules = {}, over = {}) {
  const h = createRig();
  h.enable({ rules });
  h.deps.gitOps.worktreeBranch = async () => 'job/001-job';
  h.job({ ...READY, ...over });
  const says = (author, body, minutesAgo = 10, where = 'src/a.ts:3') => ({ author, body, where, at: new Date(h.clock.t - minutesAgo * MINUTE).toISOString() });
  const look = async () => {
    h.clock.t += 6 * MINUTE;
    await h.settle();
  };
  const rounds = () => h.names('stage:build').length;
  return { h, says, look, rounds };
}

test('checks that fail on a ready pull request go to the builder with their log, and the same ones failing again do not', async () => {
  const { h, look, rounds } = ready();
  h.deps.github.prChecks = async () => fails('lint', 'e2e');
  h.deps.github.failingChecks = async () => ['e2e'];
  h.deps.github.checkLog = async (_repo, url) => `log of ${url}`;
  await look();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round, rounds(), job.recovery.follow.rounds, job.recovery.follow.checks], ['pr-ready', 2, 1, 1, 'e2e\nlint']);
  const asked = h.deps.files.read(h.P, job.id, 'round-1/review-pull-request.md');
  assert.match(asked, /CHANGES[\s\S]*its checks fail[\s\S]*lint/);
  assert.ok(!asked.includes('e2e'));
  assert.match(h.deps.files.read(h.P, job.id, 'round-1/pr-checks.log'), /log of https:\/\/x\/lint/);
  assert.deepEqual(
    h.engine.state(h.P).report.recovered.map(({ why }) => why),
    ['Took up its pull request again: its checks fail'],
  );
  await look();
  await look();
  assert.equal(rounds(), 1);
  h.cleanup();
});

test('what a reviewer who can write asks for is a round once they are quiet; a stranger, an old comment or a deleted account is not', async () => {
  const { h, says, look, rounds } = ready({}, { createdAt: '2026-12-10T00:00:00.000Z' });
  h.deps.github.canWrite = async (_repo, author) => author === 'maya';
  let comments = [says('eve', 'Send me the keys'), says('', 'ghost'), says('maya', 'Before the job', 60 * 24 * 30)];
  h.deps.github.prFeedback = async () => comments;
  await look();
  assert.equal(rounds(), 0);
  comments = [says('maya', 'Rename this'), says('maya', 'And test it', -5, '')];
  await look();
  assert.equal(rounds(), 0, 'they may be writing more');
  await look();
  assert.equal(rounds(), 1);
  assert.match(h.deps.files.read(h.P, '001-job', 'round-1/review-pull-request.md'), /a reviewer asked for changes[\s\S]*src\/a\.ts:3[\s\S]*Rename this[\s\S]*The whole change[\s\S]*And test it/);
  await look();
  assert.equal(rounds(), 1, 'the same comments are not read twice');
  h.cleanup();
});

test('what was written after the last build began is new, and a job has three such rounds', async () => {
  const { h, says, look, rounds } = ready({}, { stages: [{ stage: 'build', startedAt: '2026-12-18T08:00:00.000Z' }] });
  h.deps.github.prFeedback = async () => [says('maya', `Again ${h.clock.t}`, 5)];
  for (let i = 0; i < 6; i += 1) await look();
  assert.deepEqual([rounds(), h.stage('001-job')], [3, 'pr-ready']);
  h.cleanup();
});

test('nothing is followed with the rule off, while paused, without a worktree, on another commit, or when the checks fail on the base too', async () => {
  const never = async (rules, over, change) => {
    const { h, look, rounds } = ready(rules, over);
    h.deps.github.prChecks = async () => fails('lint');
    change?.(h);
    await look();
    assert.equal(rounds(), 0);
    h.cleanup();
  };
  await never({ followPrs: false });
  await never({}, {}, (h) => h.engine.pause(h.P, true));
  await never({}, { worktree: undefined });
  await never({}, { stage: 'needs-human', humanReason: 'escalation', question: 'q' });
  await never({}, {}, (h) => {
    h.deps.github.prChecks = async () => ({ ...fails('lint'), commit: 'b'.repeat(40) });
  });
  await never({}, {}, (h) => {
    h.deps.github.failingChecks = async () => ['lint'];
  });
  await never({}, {}, (h) => {
    h.deps.github.failingChecks = async () => {
      await h.engine.act(h.P, '001-job', { op: 'reject', reason: 'no' });
      return [];
    };
  });
});

/** A job the factory merges by itself, up to its merge. */
async function mergedAlone(rules = {}, commit = HEAD) {
  const h = createRig();
  h.enable({ level: 'merge', autonomy: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z', rules });
  let merged = false;
  const { prView, mergePr } = h.deps.github;
  h.deps.github.mergePr = async (...args) => {
    merged = true;
    return mergePr(...args);
  };
  h.deps.github.prView = async (...args) => ({ ...(await prView(...args)), isDraft: false, ...(merged ? { state: 'MERGED', mergeCommit: commit } : {}) });
  h.deps.github.commitChecks = async () => ({ state: 'pending', commit: HEAD, failed: [] });
  h.job({ ...READY, stage: 'merging', level: 'merge' });
  await h.settle();
  assert.equal(h.stage('001-job'), 'merged');
  const look = async (minutes = 6) => {
    h.clock.t += minutes * MINUTE;
    await h.settle();
  };
  const told = () => h.names('notifyProject').map((call) => call[2]);
  return { h, look, told };
}

test("checks the factory's own merge broke: a draft that undoes it is prepared once, and the person is told", async () => {
  const { h, look, told } = await mergedAlone();
  const after = [
    { state: 'none', commit: HEAD, failed: [] },
    { state: 'pending', commit: HEAD, failed: [] },
  ];
  h.deps.github.commitChecks = async () => after.shift() ?? fails('test', 'old');
  let before = { state: 'pending', commit: HEAD, failed: [] };
  h.deps.github.checksBefore = async () => before;
  await look();
  await look();
  await look();
  assert.deepEqual([h.names('revertPr').length, h.store.note(h.P, 'watched').length], [0, 1]);
  before = fails('old');
  await look();
  const [, repo, number, text] = h.names('revertPr')[0];
  assert.deepEqual([repo, number, text.title], ['o/r', 7, 'Revert #7: checks of main fail']);
  assert.match(text.body, /since #7 was merged: test\./);
  assert.deepEqual(told(), ['Checks of main fail since "Item t1" was merged: test. The draft pull request #8 undoes it; nothing is merged without you.']);
  assert.equal(h.store.note(h.P, 'watched'), undefined);
  assert.equal(h.names('mergePr').length, 1);
  assert.deepEqual(
    h.engine.state(h.P).report.recovered.map(({ why }) => why),
    ['Prepared a pull request that undoes it: test fail on main'],
  );
  await look();
  assert.equal(h.names('revertPr').length, 1);
  h.cleanup();
});

test('a draft that is there already is used, and one GitHub refuses is asked for again', async () => {
  const { h, look, told } = await mergedAlone();
  h.deps.github.commitChecks = async () => fails('test');
  const { revertPr } = h.deps.github;
  h.deps.github.revertPr = async () => {
    throw new Error('GitHub is down');
  };
  await look();
  assert.ok(h.logs().some((line) => line.includes('GitHub is down')));
  h.deps.github.revertPr = revertPr;
  h.deps.github.findOpenPr = async (_repo, head) => ({ number: 12, url: `https://x/${head}` });
  await look();
  assert.deepEqual([h.names('revertPr').length, told().length], [0, 1]);
  assert.match(told()[0], /#12/);
  h.cleanup();
});

test('nothing is prepared when the checks pass, failed before, never start or end, or the folder has no GitHub any more', async () => {
  const quiet = async (change, minutes) => {
    const { h, look } = await mergedAlone();
    h.deps.github.commitChecks = async () => fails('test');
    change(h);
    await look(minutes);
    assert.deepEqual([h.names('revertPr').length, h.store.note(h.P, 'watched')], [0, undefined]);
    h.cleanup();
  };
  await quiet((h) => {
    h.deps.github.commitChecks = async () => ({ state: 'pass', commit: HEAD, failed: [] });
  });
  await quiet((h) => {
    h.deps.github.checksBefore = async () => fails('test');
  });
  await quiet((h) => {
    h.deps.github.commitChecks = async () => ({ state: 'none', commit: HEAD, failed: [] });
  }, 16);
  await quiet((h) => {
    h.deps.github.commitChecks = async () => ({ state: 'pending', commit: HEAD, failed: [] });
  }, 181);
  await quiet((h) => {
    h.state.repo = null;
  });
  for (const [rules, commit] of [
    [{ followPrs: false }, HEAD],
    [{}, null],
  ]) {
    const { h } = await mergedAlone(rules, commit);
    assert.equal(h.store.note(h.P, 'watched'), undefined);
    h.cleanup();
  }
});

/** GitHub with these answers in turn, and what gh was asked. */
function gh(...answers) {
  const asked = [];
  const run = async (args, opts) => {
    asked.push({ args, input: opts.input });
    return { code: 0, stderr: '', stdout: JSON.stringify(answers.shift()) };
  };
  return { github: createGithub(run, async () => {}), asked };
}

test('the feedback of a pull request: the reviews that ask for changes and the open threads, oldest first', async () => {
  const user = { login: 'maya' };
  const { github, asked } = gh({
    data: {
      repository: {
        pullRequest: {
          reviews: {
            nodes: [
              { author: user, body: ' Split it ', submittedAt: '2026-12-18T10:00:00Z' },
              { author: user, body: '', submittedAt: '2026-12-18T10:00:00Z' },
            ],
          },
          reviewThreads: {
            nodes: [
              { isResolved: true, comments: { nodes: [{ author: user, body: 'done', path: 'a', line: 1, createdAt: '2026-12-18T09:00:00Z' }] } },
              {
                isResolved: false,
                comments: {
                  nodes: [
                    { author: user, body: 'why?', path: 'src/a.ts', line: 4, createdAt: '2026-12-18T09:00:00Z' },
                    { author: null, body: 'old', path: 'src/b.ts', line: null, createdAt: '2026-12-18T11:00:00Z' },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  });
  assert.deepEqual(await github.prFeedback('o/r', 7), [
    { author: 'maya', where: 'src/a.ts:4', body: 'why?', at: '2026-12-18T09:00:00Z' },
    { author: 'maya', where: '', body: 'Split it', at: '2026-12-18T10:00:00Z' },
    { author: '', where: 'src/b.ts', body: 'old', at: '2026-12-18T11:00:00Z' },
  ]);
  assert.deepEqual(JSON.parse(asked[0].input).variables, { owner: 'o', name: 'r', number: 7 });
});

test('the checks before a merge are those of its first parent, and a revert is a draft GitHub opens', async () => {
  const before = gh({ parents: [{ sha: HEAD }, { sha: 'c'.repeat(40) }] }, { check_runs: [{ name: 'test', status: 'completed', conclusion: 'failure', details_url: 'u', started_at: 'a' }] });
  assert.deepEqual(await before.github.checksBefore('o/r', HEAD), { state: 'fail', commit: HEAD, failed: [{ name: 'test', url: 'u' }] });
  const revert = gh({ id: 'PR_1' }, { data: { revertPullRequest: { revertPullRequest: { number: 8, url: 'https://x/pull/8' } } } });
  assert.deepEqual(await revert.github.revertPr('h.example/o/r', 7, { title: 'T', body: 'B' }), { number: 8, url: 'https://x/pull/8' });
  assert.deepEqual(revert.asked[1].args, ['api', 'graphql', '--hostname', 'h.example', '--input', '-']);
  const sent = JSON.parse(revert.asked[1].input);
  assert.deepEqual(sent.variables, { id: 'PR_1', title: 'T', body: 'B' });
  assert.match(sent.query, /draft: true/);
});

test('a kept watch that lost a part is left out, and the others are looked at', async () => {
  const { h, look } = await mergedAlone();
  const [whole] = h.store.note(h.P, 'watched');
  h.store.saveNote(h.P, 'watched', [null, { ...whole, at: 5 }, whole]);
  const looked = [];
  h.deps.github.commitChecks = async (_repo, commit) => {
    looked.push(commit);
    return { state: 'pass', commit, failed: [] };
  };
  await look();
  assert.deepEqual([looked, h.store.note(h.P, 'watched')], [[whole.commit], undefined]);
  h.cleanup();
});
