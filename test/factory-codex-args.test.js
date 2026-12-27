// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-args.ts: the arguments of a Codex run: a judge that only reads, a builder that commits in its worktree, and a later
// round that resumes the builder's thread. Pinned against the argv of the factory's Codex study (codex 0.177.4).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { codexArgs, JOB_BRANCH_PREFIX } = require(srcPaths.file('factory/codex-args'));

const SPEC = {
  provider: 'codex',
  mode: 'judge',
  cwd: '/work/app',
  prompt: 'the prompt',
  model: 'gpt-x',
  effort: 'high',
  jsonSchema: '{}',
  maxBudgetUsd: 2,
  addDirs: ['/jobs/p1/001'],
  env: {},
  launch: null,
  timeoutMs: 60000,
};
const LAYOUT = { commonDir: '/repos/app/.git', gitDir: '/repos/app/.git/worktrees/001', signingKey: '/home/me/.ssh/signing' };
const CTX = {
  schemaFile: '/jobs/p1/001/schemas/intake.json',
  lastFile: '/jobs/p1/001/intake.last.txt',
  binaryDirs: ['/opt/bin', '/opt/real/bin'],
  home: '/home/me',
  codexHome: '/home/me/.codex',
  dataDir: null,
  commandEnv: {},
  layout: null,
};

/** The `-c` values of an argv, by key. */
function overrides(args) {
  const found = {};
  args.forEach((arg, at) => {
    if (arg === '-c') {
      const [key, ...value] = args[at + 1].split('=');
      found[key] = value.join('=');
    }
  });
  return found;
}

test('a judge: no user configuration, no approvals, no web, no skills, the environment cut to the core, a profile that only reads', () => {
  const args = codexArgs(SPEC, CTX);
  assert.deepEqual(args, [
    'exec',
    '--json',
    '--ignore-user-config',
    '-m',
    'gpt-x',
    '-c',
    'model_reasoning_effort="high"',
    '-c',
    'approval_policy="never"',
    '-c',
    'web_search="disabled"',
    '-c',
    'skills.include_instructions=false',
    '-c',
    'shell_environment_policy.inherit="core"',
    '--output-schema',
    '/jobs/p1/001/schemas/intake.json',
    '-o',
    '/jobs/p1/001/intake.last.txt',
    '--ephemeral',
    '--skip-git-repo-check',
    '-C',
    '/work/app',
    '-c',
    'default_permissions="judge"',
    '-c',
    'permissions.judge.filesystem={":minimal"="read", ":workspace_roots"={"."="read", "**/.env"="none", "**/.env.*"="none"}, "/jobs/p1/001"="read", "/opt/bin"="read", "/opt/real/bin"="read"}',
    '-c',
    'permissions.judge.network.enabled=false',
    '-',
  ]);
  assert.ok(!args.includes('the prompt'), 'the prompt goes to stdin');
});

test('a judge reads each folder it was given once, and nothing is writable', () => {
  const args = codexArgs({ ...SPEC, addDirs: ['/jobs/a', '/jobs/b', '/jobs/a'] }, { ...CTX, binaryDirs: ['/jobs/b', '/opt/bin'] });
  assert.equal(overrides(args)['permissions.judge.filesystem'], '{":minimal"="read", ":workspace_roots"={"."="read", "**/.env"="none", "**/.env.*"="none"}, "/jobs/a"="read", "/jobs/b"="read", "/opt/bin"="read"}');
  assert.ok(!JSON.stringify(overrides(args)).includes('"write"'));
});

test("no model and no effort leave the provider's own choice; an effort Codex does not know is dropped", () => {
  const plain = codexArgs({ ...SPEC, model: '', effort: undefined }, CTX);
  assert.ok(!plain.includes('-m'));
  assert.ok(!('model_reasoning_effort' in overrides(plain)));
  const odd = codexArgs({ ...SPEC, effort: 'extreme' }, CTX);
  assert.ok(!('model_reasoning_effort' in overrides(odd)));
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
    assert.equal(overrides(codexArgs({ ...SPEC, effort }, CTX)).model_reasoning_effort, `"${effort}"`);
  }
});

test('the variables of the project are given to the commands, quoted, and a name that is not a variable name is left out', () => {
  const env = { DATABASE_URL: 'postgres://x/y "z"', 'BAD-NAME': '1', '1X': '2', _OK: 'a=b' };
  const set = overrides(codexArgs(SPEC, { ...CTX, commandEnv: env }))['shell_environment_policy.set'];
  assert.equal(set, '{"DATABASE_URL"="postgres://x/y \\"z\\"", "_OK"="a=b"}');
  assert.ok(!('shell_environment_policy.set' in overrides(codexArgs(SPEC, { ...CTX, commandEnv: { 'BAD-NAME': '1' } }))));
});

test("a builder's first round: its worktree is the folder, a profile writes there and in what a commit of a linked worktree needs", () => {
  const args = codexArgs({ ...SPEC, mode: 'builder', cwd: '/trees/001', addDirs: ['/jobs/p1/001'] }, { ...CTX, layout: LAYOUT });
  assert.deepEqual(args.slice(0, 2), ['exec', '--json']);
  assert.ok(!args.includes('--ephemeral') && !args.includes('--skip-git-repo-check') && !args.includes('resume'));
  assert.deepEqual(args.slice(args.indexOf('-C'), args.indexOf('-C') + 2), ['-C', '/trees/001']);
  assert.equal(args.at(-1), '-');
  const found = overrides(args);
  assert.equal(found.default_permissions, '"builder"');
  assert.equal(found['permissions.builder.network.enabled'], 'false');
  assert.equal(
    found['permissions.builder.filesystem'],
    '{":root"="read", ":workspace_roots"="write", ":tmpdir"="write", ' +
      '"/repos/app/.git/worktrees/001"="write", "/repos/app/.git/objects"="write", "/repos/app/.git/refs/heads/job"="write", ' +
      '"/repos/app/.git/logs/refs/heads/job"="write", "/repos/app/.git/packed-refs"="write", "/repos/app/.git/packed-refs.lock"="write", ' +
      '"/home/me/.ssh"="none", "/home/me/.ssh/signing"="read", "/home/me/.aws"="none", "/home/me/.config/gh"="none", ' +
      '"/home/me/.netrc"="none", "/home/me/.gnupg"="none", "/home/me/.npmrc"="none", ' +
      '"/home/me/.claude"="none", "/home/me/.claude.json"="none", "/home/me/.git-credentials"="none", "/home/me/.docker"="none", "/home/me/.kube"="none", ' +
      '"/home/me/.config/gcloud"="none", "/home/me/.local/share/opencode"="none", "/home/me/.config/opencode"="none", "/home/me/.codex"="none"}',
  );
  assert.equal(JOB_BRANCH_PREFIX, 'job');
});

test('a builder cannot read the places where the other agents and tools keep their logins, as a judge on Claude Code cannot either', () => {
  const found = overrides(codexArgs({ ...SPEC, mode: 'builder', cwd: '/trees/001' }, { ...CTX, layout: LAYOUT }))['permissions.builder.filesystem'];
  for (const name of ['.claude', '.claude.json', '.git-credentials', '.docker', '.kube', '.config/gcloud', '.local/share/opencode', '.config/opencode', '.ssh', '.aws', '.codex']) {
    assert.ok(found.includes(`"/home/me/${name}"="none"`), name);
  }
});

test('a builder with no signing key file reads no key, and one with no git folders writes none', () => {
  const noKey = overrides(codexArgs({ ...SPEC, mode: 'builder' }, { ...CTX, layout: { ...LAYOUT, signingKey: '' } }))['permissions.builder.filesystem'];
  assert.ok(!noKey.includes('"read", "/home/me/.aws"'));
  assert.ok(noKey.includes('"/repos/app/.git/objects"="write"'));
  const noGit = overrides(codexArgs({ ...SPEC, mode: 'builder' }, CTX))['permissions.builder.filesystem'];
  assert.ok(!noGit.includes('objects'));
  assert.ok(noGit.startsWith('{":root"="read", ":workspace_roots"="write", ":tmpdir"="write", "/home/me/.ssh"="none"'));
});

test('a later round resumes the thread with the same profile, and without a folder or a sandbox flag', () => {
  const first = codexArgs({ ...SPEC, mode: 'builder', cwd: '/trees/001' }, { ...CTX, layout: LAYOUT });
  const later = codexArgs({ ...SPEC, mode: 'builder', cwd: '/trees/001', resume: 'thread-9' }, { ...CTX, layout: LAYOUT });
  assert.deepEqual(later.slice(0, 3), ['exec', 'resume', '--json']);
  assert.deepEqual(later.slice(-2), ['thread-9', '-']);
  for (const flag of ['-C', '-s', '--sandbox', '--add-dir', '--ephemeral', '--skip-git-repo-check']) assert.ok(!later.includes(flag), flag);
  assert.deepEqual(overrides(later), overrides(first));
  assert.ok(later.includes('--output-schema') && later.includes('-o'));
});

test('a session id the engine chose is not a Codex argument', () => {
  const args = codexArgs({ ...SPEC, mode: 'builder', sessionId: 'uuid-1' }, { ...CTX, layout: LAYOUT });
  assert.ok(!args.includes('uuid-1'));
});

test("a builder cannot read the app's own data folder (its database, settings, remote access and tunnels), only factory/, where its worktree is", () => {
  const found = overrides(codexArgs({ ...SPEC, mode: 'builder', cwd: '/home/me/.axiboard/factory/worktrees/p1/001' }, { ...CTX, layout: LAYOUT, dataDir: '/home/me/.axiboard' }))['permissions.builder.filesystem'];
  assert.ok(found.endsWith('"/home/me/.codex"="none", "/home/me/.axiboard"="none", "/home/me/.axiboard/factory"="read"}'), found);
  assert.ok(found.startsWith('{":root"="read", ":workspace_roots"="write", ":tmpdir"="write"'), 'the worktree stays writable');
  const none = overrides(codexArgs({ ...SPEC, mode: 'builder' }, CTX))['permissions.builder.filesystem'];
  assert.ok(!none.includes('axiboard'));
});

test("a judge's profile says nothing of the data folder: it reads only its own folders", () => {
  const found = overrides(codexArgs(SPEC, { ...CTX, dataDir: '/home/me/.axiboard' }))['permissions.judge.filesystem'];
  assert.ok(!found.includes('.axiboard'));
});
