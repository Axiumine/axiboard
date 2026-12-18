// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graph in the stage runner (src/main/factory/stage-run.ts): every stage asks for the graph of its job, tells its prompt
// and hands the server to the claude arguments; without one the run starts no MCP server and the prompt says to read the files.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { defaultFactorySettings } = require(srcPaths.file('src/common/factory/settings'));
const { claudeArgs } = require(srcPaths.file('src/main/factory/claude-args'));

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

const SUMMARY = ['one'];
const INTAKE = { decision: 'ACCEPT', risk: 'low', surfaces: [], rescoped: false, summary: SUMMARY, scope: 's', why: 'w', questions: [], dependsOn: [] };
const REVIEW = { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] };
const ok = (structured) => ({ ok: true, structured, costUsd: 0.1, sessionId: 's', denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false });
const JOB = {
  id: '007-add-filter', projectId: 'p1', seq: 7, item: { key: 'issue:12', source: 'issue', id: '12', title: 'Add a filter', body: 'b', url: 'u', provenance: { trusted: true } },
  folder: '/repos/app', stage: 'intake', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: { code: 'sonnet' }, reviews: {},
  baseBranch: 'main', branch: 'job/007-add-filter', worktree: '/trees/007', dependsOn: [], costUsd: 0,
  createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:00.000Z',
};

function setup(graph) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-graph-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const asked = [];
  const deps = {
    files,
    runClaude: async (spec) => { specs.push(spec); return ok(spec.mode === 'judge' && spec.prompt.includes('code reviewer') ? REVIEW : INTAKE); },
    gitOps: { diff: async () => 'DIFF' },
    settings: () => defaultFactorySettings(),
    launchFor: async () => ({ launch: null, env: {} }),
    baseRef: async (job) => `origin/${job.baseBranch}`,
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
    ...(graph === undefined ? {} : { graph: { forJob: async (job, baseRef) => { asked.push([job.id, baseRef]); return graph; } } }),
  };
  return { stages: createStageRunner(deps), specs, asked };
}

const FOUND = { name: 'app-main', indexedAt: '2026-12-18T09:30:00Z', stale: false, scope: 'folder', binary: '/bin/cbm', folder: '/repos/app' };

test('a stage with a graph tells its prompt the graph and gives its server to the claude arguments', async () => {
  const { stages, specs, asked } = setup(FOUND);
  await stages.intake(JOB);
  assert.deepEqual(specs[0].graph, FOUND);
  assert.ok(specs[0].prompt.includes('project "app-main"'));
  assert.ok(specs[0].prompt.includes('the code before this job\'s change'));
  assert.deepEqual(asked, [['007-add-filter', 'origin/main'], ['007-add-filter', 'origin/main']], 'once for the prompt, once for the run');
  const args = claudeArgs(specs[0]);
  assert.ok(args.includes('--mcp-config'));
});

test('a stage with no graph says so in its prompt and starts no server', async () => {
  const { stages, specs } = setup(null);
  await stages.intake(JOB);
  assert.equal(specs[0].graph, null);
  assert.ok(specs[0].prompt.includes('There is no code graph of this repository'));
  const args = claudeArgs(specs[0]);
  assert.ok(args.includes('--strict-mcp-config'));
  assert.ok(!args.includes('--mcp-config'));
});

test('a runner given no way to look at graphs runs as before: no word of a graph in the prompt, no server', async () => {
  const { stages, specs } = setup(undefined);
  await stages.intake(JOB);
  assert.equal(specs[0].graph, null);
  assert.ok(!specs[0].prompt.includes('Code graph'));
  assert.ok(!claudeArgs(specs[0]).includes('--mcp-config'));
});

test('every reviewer of a round reads the graph too', async () => {
  const { stages, specs } = setup(FOUND);
  await stages.review(JOB);
  assert.equal(specs.length, 1);
  assert.deepEqual(specs[0].graph, FOUND);
  assert.ok(specs[0].prompt.includes('## Code graph'));
});
