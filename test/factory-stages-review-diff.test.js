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
const { git, initRepo, isolateGit, put, tempDir } = require('../testing/gate-fixtures');

const { createStageRunner } = require(srcPaths.file('src/main/factory/stages'));
const { createJobFiles } = require(srcPaths.file('src/main/factory/job-files'));
const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops'));
const { defaultFactorySettings, defaultFolderSettings } = require(srcPaths.file('src/common/factory/settings'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const PASS = { verdict: 'PASS', summary: ['one', 'two', 'three'], findings: [], notes: [] };
const ANSWER = {
  ok: true,
  structured: PASS,
  costUsd: 0,
  sessionId: null,
  denials: [],
  durationMs: 1,
  error: null,
  timedOut: false,
  cancelled: false,
  provider: 'claude',
};
const JOB = {
  id: '007-add-filter',
  projectId: 'p1',
  seq: 7,
  item: { key: 'todo:1', source: 'todo', id: '1', title: 'Add a filter', body: '' },
  folder: '/repos/app',
  stage: 'review',
  level: 'pr',
  round: 1,
  roundLimit: 3,
  surfaces: [],
  reviewers: { code: 'opus' },
  reviews: {},
  baseBranch: 'main',
  branch: 'job/007-add-filter',
  worktree: '/trees/007',
  dependsOn: [],
  costUsd: 0,
};

/** One review of JOB over `gitOps`: the diff.patch it wrote and the prompt of its reviewer. */
async function review(gitOps, folder = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-review-diff-'));
  roots.push(root);
  const files = createJobFiles(root);
  const prompts = [];
  const stages = createStageRunner({
    files,
    gitOps: { head: async () => 'a'.repeat(40), ...gitOps },
    runAgent: async (spec) => {
      prompts.push(spec.prompt);
      return ANSWER;
    },
    settings: () => ({ ...defaultFactorySettings(), folders: { [JOB.folder]: { ...defaultFolderSettings(), ...folder } } }),
    launchFor: async () => ({ launch: { shell: '/bin/sh' }, env: {} }),
    baseRef: async () => 'origin/main',
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: () => [],
  });
  await stages.review(JOB);
  return { patch: files.read('p1', JOB.id, 'round-1/diff.patch'), prompt: prompts[0] };
}

const CHANGED = [
  { status: 'M', path: 'package-lock.json' },
  { status: 'R', path: 'src/b.ts', from: 'src/a.ts' },
  { status: 'A', path: 'src/odd\nname.ts' },
];

test('the reviewers of a cut diff are told of the cut and of every changed file, in other words than the approver', async () => {
  const asked = [];
  const { prompt } = await review({
    diff: async () => 'diff --git a b\n[diff cut at 409600 bytes]\n',
    changes: async (...args) => {
      asked.push(args);
      return CHANGED;
    },
  });
  assert.deepEqual(asked, [['/trees/007', 'origin/main']]);
  assert.match(prompt, /## The diff was cut/);
  assert.ok(prompt.includes('that you do not see in full in the diff, except those marked “no content”: do not open these.'));
  assert.ok(prompt.includes('Every changed file:\n- M package-lock.json (no content: lock file)\n- R src/a.ts -> src/b.ts\n- A "src/odd\\nname.ts"\n'));
  assert.ok(!prompt.includes('A cut diff never merges'));
});

test('the reviewers of a whole diff are told of no cut', async () => {
  const { prompt } = await review({ diff: async () => 'diff --git a b\n', changes: async () => CHANGED });
  assert.ok(!prompt.includes('The diff was cut'));
});

/** A repository whose job branch changes `files` and renames `moves`, with git ops on it. */
function branched(t, files, moves = []) {
  isolateGit(t);
  const repo = tempDir(t, 'axiboard-review-repo-');
  initRepo(repo);
  for (const [name] of moves) put(repo, name, `before ${name}\n`);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'base');
  git(repo, 'branch', 'start');
  for (const [from, to] of moves) {
    fs.mkdirSync(path.dirname(path.join(repo, to)), { recursive: true });
    git(repo, 'mv', from, to);
  }
  for (const [name, text] of Object.entries(files)) put(repo, name, text);
  git(repo, 'add', '-A', '-f');
  git(repo, 'commit', '-q', '-m', 'work');
  const ops = createGitOps(async (args) => ({ code: 0, stdout: git(repo, ...args), stderr: '' }));
  return { diff: (_dir, _base, options) => ops.diff(repo, 'start', options), changes: () => ops.changes(repo, 'start') };
}

const FILES = {
  'app/package-lock.json': 'LOCK-CONTENT\n',
  '.env': 'TOKEN=SECRET-CONTENT\n',
  'deploy [1]/server.pem': 'PEM-CONTENT\n',
  '.env.example': 'TEMPLATE-CONTENT\n',
  'src/__snapshots__/a.snap': 'SNAPSHOT-CONTENT\n',
  'dist/a.min.js': 'MINIFIED-CONTENT\n',
};

test('diff.patch lists every changed file, then the diff without lock files and secrets only', async (t) => {
  const { patch } = await review(branched(t, FILES, [['config/prod.env', 'config/prod.txt']]));
  const [head] = patch.split('\n\ndiff --git ');
  assert.equal(
    head,
    [
      'Changed files:',
      'A .env (no content: secret file, do not open it)',
      'A .env.example',
      'A app/package-lock.json (no content: lock file)',
      'R config/prod.env -> config/prod.txt (no content: secret file, do not open it)',
      'A deploy [1]/server.pem (no content: secret file, do not open it)',
      'A dist/a.min.js',
      'A src/__snapshots__/a.snap',
      '4 files listed without content',
    ].join('\n'),
  );
  for (const left of ['LOCK-CONTENT', 'SECRET-CONTENT', 'PEM-CONTENT', 'before config/prod.env']) assert.ok(!patch.includes(left), left);
  for (const kept of ['TEMPLATE-CONTENT', 'SNAPSHOT-CONTENT', 'MINIFIED-CONTENT']) assert.ok(patch.includes(kept), kept);
});

test('with the folder keeping lock files, their content is in the diff and secrets still are not', async (t) => {
  const { patch } = await review(branched(t, { 'package-lock.json': 'LOCK-CONTENT\n', '.env': 'SECRET-CONTENT\n' }), { leaveLockFilesOut: false });
  assert.match(patch, /\nA package-lock\.json\n1 file listed without content\n/);
  assert.ok(patch.includes('+LOCK-CONTENT'));
  assert.ok(!patch.includes('SECRET-CONTENT'));
});

test('a file renamed into a lock file keeps its content, and a list with nothing left out counts nothing', async (t) => {
  const { patch } = await review(branched(t, {}, [['src/a.js', 'yarn.lock']]));
  assert.match(patch, /^Changed files:\nR src\/a\.js -> yarn\.lock\n\n/);
});

test('the list is whole and the cap holds only for the diff after it', async (t) => {
  const { patch, prompt } = await review(branched(t, { 'a.txt': 'x'.repeat(500 * 1024), 'z.txt': 'z\n' }));
  assert.match(patch, /^Changed files:\nA a\.txt\nA z\.txt\n\n/);
  assert.match(patch, /\n\[diff cut at 409600 bytes]\n$/);
  assert.ok(prompt.includes('- A z.txt'));
});
