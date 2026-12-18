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
const { OUTPUTS } = require('../testing/factory-wiring-rig');

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

const SUMMARY = ['one'];
const INTAKE = { decision: 'ACCEPT', risk: 'low', surfaces: [], rescoped: false, summary: SUMMARY, scope: 's', why: 'w', questions: [], dependsOn: [] };
const REVIEW = { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] };
const ok = (structured) => ({ ok: true, structured, costUsd: 0.1, sessionId: 's', denials: [], durationMs: 1, error: null, timedOut: false, cancelled: false, provider: 'claude' });
const JOB = {
  id: '007-add-filter', projectId: 'p1', seq: 7, item: { key: 'todo:12', source: 'todo', id: '12', title: 'Add a filter', body: 'b', url: 'u', provenance: { trusted: true } },
  folder: '/repos/app', stage: 'intake', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: { code: 'sonnet' }, reviews: {},
  baseBranch: 'main', branch: 'job/007-add-filter', worktree: '/trees/007', dependsOn: [], costUsd: 0,
  createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:00.000Z',
};

/** The answer that fits the schema of the stage the spec is for. */
function answerFor(spec) {
  const fields = Object.keys(JSON.parse(spec.jsonSchema).properties);
  if (fields.includes('rescoped')) return INTAKE;
  if (fields.includes('touches')) return OUTPUTS.spec;
  if (fields.includes('blocked')) return OUTPUTS.build;
  return fields.includes('verdict') ? REVIEW : OUTPUTS.approve;
}

function setup(graph, settings = defaultFactorySettings()) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stages-graph-'));
  roots.push(root);
  const files = createJobFiles(root);
  const specs = [];
  const asked = [];
  const deps = {
    files,
    runAgent: async (spec) => { specs.push(spec); return ok(answerFor(spec)); },
    gitOps: { diff: async () => 'DIFF' },
    settings: () => settings,
    launchFor: async () => ({ launch: null, env: {} }),
    baseRef: async (job) => `origin/${job.baseBranch}`,
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
    ...(graph === undefined ? {} : { graph: { forJob: async (job, baseRef) => { asked.push([job.id, baseRef]); return graph; } } }),
  };
  return { stages: createStageRunner(deps), specs, asked };
}

/** The same job, from an issue: text written by anyone, which can end in a public pull request. */
const ISSUE = { ...JOB, item: { ...JOB.item, key: 'issue:12', source: 'issue', provenance: { trusted: true, author: 'someone' } } };
const WITHHELD = 'The code graph is not given to this run';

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

const AGREED = { providerConsents: { codex: '2026-12-18T08:00:00.000Z', opencode: '2026-12-18T08:00:00.000Z' } };
const OWN_TOOLS = 'There is no code graph for this run: find your way with your own file tools';

test('a stage on Codex or OpenCode is given no graph: no server, the graph is not even asked for, and the prompt says to use its own tools', async () => {
  const settings = { ...defaultFactorySettings(), ...AGREED, providers: { intake: 'codex', spec: 'opencode', review: 'codex', approve: 'opencode' } };
  const { stages, specs, asked } = setup(FOUND, settings);
  await stages.intake(JOB);
  await stages.spec(JOB);
  await stages.review(JOB);
  await stages.approve(JOB);
  assert.deepEqual(specs.map((spec) => [spec.provider, spec.graph]), [['codex', null], ['opencode', null], ['codex', null], ['opencode', null]]);
  assert.equal(specs.every((spec) => spec.prompt.includes(OWN_TOOLS) && !spec.prompt.includes('app-main')), true);
  assert.deepEqual(asked, []);
  assert.equal(specs.some((spec) => claudeArgs(spec).includes('--mcp-config')), false);
});

test('a builder on Codex is told to use its own tools too, and a build that stays on Claude Code keeps the graph', async () => {
  const { stages, specs } = setup(FOUND, { ...defaultFactorySettings(), ...AGREED, providers: { build: 'codex' } });
  await stages.build(JOB, { sessionId: 's', resume: false });
  assert.deepEqual([specs[0].provider, specs[0].graph], ['codex', null]);
  assert.ok(specs[0].prompt.includes(OWN_TOOLS));
  const claude = setup(FOUND);
  await claude.stages.build(JOB, { sessionId: 's', resume: false });
  assert.deepEqual(claude.specs[0].graph, FOUND);
});

test('the judges of a job from an issue get no graph at all: it is not asked for, no server starts, and the prompt says to use Read, Grep and Glob', async () => {
  const { stages, specs, asked } = setup(FOUND);
  await stages.intake(ISSUE);
  await stages.spec(ISSUE);
  await stages.review(ISSUE);
  await stages.approve(ISSUE);
  assert.deepEqual(specs.map((spec) => spec.graph), [null, null, null, null]);
  assert.deepEqual(asked, []);
  for (const spec of specs) {
    assert.ok(spec.prompt.includes(WITHHELD), spec.prompt);
    assert.ok(spec.prompt.includes('Read, Grep and Glob'));
    assert.ok(!spec.prompt.includes('app-main') && !spec.prompt.includes('mcp__codebase-memory-mcp'));
    const args = claudeArgs(spec);
    assert.ok(!args.includes('--mcp-config') && !args.join(' ').includes('codebase-memory'));
  }
});

test('the judges of a job from the plan or the todos, written by the user, keep the graph, and so does the builder of a job from an issue', async () => {
  const { stages, specs } = setup(FOUND);
  await stages.intake(JOB);
  assert.deepEqual(specs[0].graph, FOUND);
  assert.ok(!specs[0].prompt.includes(WITHHELD));
  const plan = { ...JOB, item: { ...JOB.item, key: 'plan:3', source: 'plan' } };
  await stages.spec(plan);
  assert.deepEqual(specs[1].graph, FOUND);
  const builder = setup(FOUND);
  await builder.stages.build(ISSUE, { sessionId: 's', resume: false });
  assert.deepEqual(builder.specs[0].graph, FOUND);
  assert.ok(builder.specs[0].prompt.includes('project "app-main"'));
});

test('a judge of an issue on another provider is told to use its own tools, as any other run of that provider', async () => {
  const settings = { ...defaultFactorySettings(), ...AGREED, providers: { intake: 'codex' } };
  const { stages, specs } = setup(FOUND, settings);
  await stages.intake(ISSUE);
  assert.ok(specs[0].prompt.includes(OWN_TOOLS));
});
