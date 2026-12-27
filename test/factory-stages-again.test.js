// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a stage does when a run of it failed (stage-run.ts, stage-review.ts): the reviewers that answered are not asked again, a
// builder goes on with the conversation it had started, and a person's stop ends the tries.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { defaultFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const REVIEW = { verdict: 'PASS', summary: ['fine'], findings: [], notes: [] };
const BUILD = { status: 'READY', summary: ['done'], changes: [], acceptance: [], validation: [], log: 'did it', blocked: '' };
const result = (extra) => ({ ok: true, structured: null, costUsd: 0.5, sessionId: null, denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false, provider: 'claude', ...extra });
const ok = (structured) => result({ structured });
const rejection = (promise) =>
  promise.then(
    () => assert.fail('it did not fail'),
    (err) => err,
  );
const makeJob = (extra = {}) => ({
  id: '001-x',
  projectId: 'p',
  seq: 1,
  item: { key: 'todo:1', source: 'todo', id: '1', title: 'T', body: 'B', provenance: { trusted: true } },
  folder: '/repo',
  worktree: '/wt',
  branch: 'job/001-x',
  stage: 'build',
  level: 'pr',
  round: 1,
  roundLimit: 3,
  surfaces: [],
  reviewers: {},
  reviews: {},
  baseBranch: 'main',
  dependsOn: [],
  costUsd: 0,
  createdAt: 'a',
  updatedAt: 'a',
  ...extra,
});

function setup({ answers }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-again-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const queue = typeof answers === 'function' ? [] : [...answers];
  const stages = createStageRunner({
    files,
    runAgent: async (spec) => {
      specs.push(spec);
      return typeof answers === 'function' ? answers(spec) : queue.shift();
    },
    gitOps: { diff: async () => 'DIFF', changes: async () => [], head: async () => 'a'.repeat(40) },
    settings: () => defaultFactorySettings(),
    launchFor: async () => ({ launch: { shell: '/bin/zsh' }, env: {} }),
    baseRef: async () => 'main',
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
    sleep: async () => {},
  });
  return { stages, specs };
}

test('a review that failed for one reviewer asks only that one again, while the commit and the round are the same', async () => {
  const failing = { ok: false, structured: null, costUsd: 0.3, sessionId: null, denials: [], durationMs: 1, error: 'boom', timedOut: false, cancelled: false, provider: 'claude' };
  const asked = [];
  let down = true;
  const { stages } = setup({
    answers: (spec) => {
      const role = /You are the (\w+)/.exec(spec.prompt)[1];
      asked.push(role);
      return down && asked.length === 2 ? failing : ok(REVIEW);
    },
  });
  const job = makeJob({ round: 1, reviewers: { code: 'sonnet', security: 'opus' } });
  await rejection(stages.review(job));
  down = false;
  const second = await stages.review(job);
  assert.equal(asked.length, 3, 'the first reviewer is not asked again');
  assert.deepEqual(Object.keys(second.outputs).sort(), ['code', 'security']);
  assert.equal(second.costUsd, 0.5, 'the review that was kept costs nothing now');
  assert.equal(second.runs.length, 1);
  await stages.review(job);
  assert.equal(asked.length, 5, 'a review that ended well is not kept');
});

test('a builder whose run hit a passing fault goes on with the conversation it had started', async () => {
  const failing = { ok: false, structured: null, costUsd: 0.3, sessionId: 's1', denials: [], durationMs: 1, error: 'overloaded', timedOut: false, cancelled: false, provider: 'claude', errorKind: 'transient' };
  const { stages, specs } = setup({ answers: [failing, ok(BUILD)] });
  await stages.build(makeJob(), { sessionId: 's1', resume: false });
  assert.deepEqual(
    specs.map(({ sessionId, resume }) => [sessionId, resume]),
    [
      ['s1', undefined],
      [undefined, 's1'],
    ],
  );
});

test('a job that is stopped while it waits for another try does not run again', async () => {
  const failing = result({ ok: false, error: 'overloaded', errorKind: 'transient', costUsd: 0.1 });
  let stop = () => {};
  const { stages, specs } = setup({
    answers: (spec) => {
      spec.onKill?.(() => {});
      stop();
      return failing;
    },
  });
  const err = await rejection(
    stages.build(
      makeJob(),
      { sessionId: 's1', resume: false },
      {
        onKill: (kill) => {
          stop = kill;
        },
      },
    ),
  );
  assert.match(err.message, /overloaded/);
  assert.equal(specs.length, 1);
});
