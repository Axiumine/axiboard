// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/stage-review.ts: the diff the reviewers get and what they are told about it, over a scripted runner and
// git and the real job files in a temporary folder.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { defaultFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

const PASS = { verdict: 'PASS', summary: ['one', 'two', 'three'], findings: [], notes: [] };
const ANSWER = {
  ok: true, structured: PASS, costUsd: 0, sessionId: null, denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false, provider: 'claude',
};
const JOB = {
  id: '007-add-filter', projectId: 'p1', seq: 7, item: { key: 'todo:1', source: 'todo', id: '1', title: 'Add a filter', body: '' },
  folder: '/repos/app', stage: 'review', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: { code: 'opus' }, reviews: {},
  baseBranch: 'main', branch: 'job/007-add-filter', worktree: '/trees/007', dependsOn: [], costUsd: 0,
};

/** One review of JOB over `gitOps`: the diff.patch it wrote and the prompt of its reviewer. */
async function review(gitOps) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-review-diff-'));
  roots.push(root);
  const files = createJobFiles(root);
  const prompts = [];
  const stages = createStageRunner({
    files,
    gitOps,
    runAgent: async (spec) => { prompts.push(spec.prompt); return ANSWER; },
    settings: () => defaultFactorySettings(),
    launchFor: async () => ({ launch: { shell: '/bin/sh' }, env: {} }),
    baseRef: async () => 'origin/main',
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
  });
  await stages.review(JOB);
  return { patch: files.read('p1', JOB.id, 'round-1/diff.patch'), prompt: prompts[0] };
}

const CHANGED = [
  { status: 'M', path: 'package-lock.json' }, { status: 'R', path: 'src/b.ts', from: 'src/a.ts' }, { status: 'A', path: 'src/odd\nname.ts' },
];

test('the reviewers of a cut diff are told of the cut and of every changed file, in other words than the approver', async () => {
  const asked = [];
  const { prompt } = await review({
    diff: async () => 'diff --git a b\n[diff cut at 409600 bytes]\n',
    changes: async (...args) => { asked.push(args); return CHANGED; },
  });
  assert.deepEqual(asked, [['/trees/007', 'origin/main']]);
  assert.match(prompt, /## The diff was cut/);
  assert.ok(prompt.includes('Every changed file:\n- M package-lock.json\n- R src/a.ts -> src/b.ts\n- A "src/odd\\nname.ts"\n'));
  assert.ok(!prompt.includes('A cut diff never merges'));
});

test('the reviewers of a whole diff are told of no cut', async () => {
  const { prompt } = await review({ diff: async () => 'diff --git a b\n', changes: async () => CHANGED });
  assert.ok(!prompt.includes('The diff was cut'));
});
