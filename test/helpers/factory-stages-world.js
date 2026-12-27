// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What factory-stages.test.js and factory-stages-review.test.js share.

const srcPaths = require('../../testing/paths');
const { after } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { defaultFactorySettings, defaultFolderSettings } = require(srcPaths.file('src/common/factory/settings'));
const { INTAKE_SCHEMA, REVIEW_SCHEMA } = require(srcPaths.file('src/main/factory/schemas'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const SUMMARY = ['one', 'two', 'three'];
const SPEC = {
  title: 'Filter bar',
  summary: SUMMARY,
  context: 'src/filter.ts',
  requirements: ['It filters'],
  acceptance: [{ criterion: 'Filters rows', verify: 'npm test' }],
  outOfScope: [],
  assumptions: [],
  touches: ['src/filter.ts'],
};
const BUILD = {
  status: 'READY',
  summary: SUMMARY,
  changes: ['src/filter.ts: new'],
  acceptance: [{ criterion: 'Filters rows', met: true, evidence: 'npm test passed' }],
  validation: ['npm test: passed'],
  log: 'Built the filter.',
  blocked: '',
};
const REVIEW = { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] };
const APPROVE = {
  decision: 'APPROVE',
  summary: SUMMARY,
  why: 'Fine.',
  acceptance: [{ criterion: 'Filters rows', met: true, how: 'ran it' }],
  forHuman: '',
  kind: 'none',
};

const ok = (structured, extra = {}) => ({
  ok: true,
  structured,
  costUsd: 0.5,
  sessionId: 'claude-sess',
  denials: [],
  durationMs: 10,
  error: null,
  timedOut: false,
  cancelled: false,
  provider: 'claude',
  ...extra,
});
const failed = (error, costUsd = 0.25) => ({
  ok: false,
  structured: null,
  costUsd,
  sessionId: null,
  denials: [],
  durationMs: 0,
  error,
  timedOut: false,
  cancelled: false,
  provider: 'claude',
});

function makeJob(extra = {}) {
  return {
    id: '007-add-filter',
    projectId: 'p1',
    seq: 7,
    item: {
      key: 'issue:12',
      source: 'issue',
      id: '12',
      title: 'Add a filter',
      body: 'Line one\n\nLine three',
      url: 'https://example.invalid/12',
      provenance: { author: 'ann', authorAssociation: 'MEMBER', labeledBy: 'bob', trusted: true },
    },
    folder: '/repos/app',
    stage: 'intake',
    level: 'pr',
    round: 1,
    roundLimit: 3,
    surfaces: [],
    reviewers: {},
    reviews: {},
    baseBranch: 'main',
    branch: 'job/007-add-filter',
    worktree: '/trees/007',
    dependsOn: [],
    costUsd: 0,
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
    ...extra,
  };
}

/** A runner over scripted answers: `answers` is a list (or a function of the spec) of claude results. */
function setup({ answers = [], settings, diff = 'DIFF TEXT' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const diffs = [];
  const launches = [];
  const queue = typeof answers === 'function' ? [] : [...answers];
  const deps = {
    files,
    runAgent: async (spec) => {
      specs.push(spec);
      const next = typeof answers === 'function' ? answers(spec) : queue.shift();
      if (next instanceof Error || typeof next === 'string') throw next;
      return next;
    },
    gitOps: {
      diff: async (...args) => {
        diffs.push(args);
        return diff;
      },
      changes: async () => [],
      head: async () => 'a'.repeat(40),
    },
    settings: () => settings ?? defaultFactorySettings(),
    launchFor: async (projectId, cwd) => {
      launches.push([projectId, cwd]);
      return { launch: { shell: '/bin/zsh' }, env: { CLAUDE_CONFIG_DIR: '/cfg' } };
    },
    baseRef: async (job) => `origin/${job.baseBranch}`,
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [{ key: 'plan:3', title: 'Another thing' }],
  };
  return { stages: createStageRunner(deps), files, specs, diffs, launches, deps, dir: files.dir('p1', '007-add-filter') };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('it did not reject');
}

module.exports = { defaultFactorySettings, defaultFolderSettings, INTAKE_SCHEMA, REVIEW_SCHEMA, roots, SUMMARY, SPEC, BUILD, REVIEW, APPROVE, ok, failed, makeJob, setup, rejection };
