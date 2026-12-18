// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-args.ts: the flags of a judge and of a builder, never the prompt.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { claudeArgs } = require(srcPaths.file('factory/claude-args'));

const BASE = {
  cwd: '/work', prompt: 'the prompt', model: 'opus', jsonSchema: '{"type":"object"}', maxBudgetUsd: 2,
  addDirs: [], env: {}, launch: null, timeoutMs: 1000,
};

test('a judge reads only its working folder and the job folders (never a credential file), answers a schema and keeps no session', () => {
  assert.deepEqual(claudeArgs({ ...BASE, mode: 'judge', addDirs: ['/jobs/a', '/jobs/b'] }), [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', 'opus',
    '--permission-mode', 'dontAsk', '--tools', 'Read', 'Grep', 'Glob',
    '--allowedTools', 'Read(//work/**)', 'Read(//jobs/a/**)', 'Read(//jobs/b/**)',
    '--disallowedTools', 'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.config/gh/**)', 'Read(~/.netrc)', 'Read(~/.gnupg/**)',
    'Read(~/.claude/.credentials.json)', 'Read(**/.env)', 'Read(**/.env.*)',
    '--permission-prompts', 'none',
    '--json-schema', '{"type":"object"}', '--max-budget-usd', '2', '--no-session-persistence',
    '--add-dir', '/jobs/a', '--add-dir', '/jobs/b',
  ]);
});

test('a judge ignores the session of a builder, and takes an effort', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', effort: 'high', sessionId: 'abc', resume: 'def' });
  assert.deepEqual(args.slice(6, 8), ['--effort', 'high']);
  assert.ok(!args.includes('--session-id'));
  assert.ok(!args.includes('--resume'));
});

test('a builder edits, cannot push or call gh, and starts its conversation with an id', () => {
  assert.deepEqual(claudeArgs({ ...BASE, mode: 'builder', maxBudgetUsd: 10, sessionId: 'id-1', addDirs: ['/jobs/a'] }), [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', 'opus',
    '--permission-mode', 'bypassPermissions', '--disallowedTools', 'Bash(git push:*)', 'Bash(gh:*)', 'Bash(git remote:*)',
    '--json-schema', '{"type":"object"}', '--max-budget-usd', '10', '--session-id', 'id-1', '--add-dir', '/jobs/a',
  ]);
});

test('a builder resumes an earlier conversation, never both flags, and takes an effort', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder', effort: 'max', sessionId: 'id-1', resume: 'id-0' });
  assert.deepEqual(args.slice(6, 8), ['--effort', 'max']);
  assert.deepEqual(args.slice(-2), ['--resume', 'id-0']);
  assert.ok(!args.includes('--session-id'));
});

test('a builder with neither a session id nor a resume leaves the conversation to the CLI', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder' });
  assert.ok(!args.includes('--session-id') && !args.includes('--resume'));
  assert.ok(!args.includes('--no-session-persistence'));
  assert.ok(!args.includes('the prompt'));
});

test('a judge is never given a bare Read, Grep or Glob: every allowed tool names a folder', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', addDirs: ['/jobs/a'] });
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.ok(allowed.length > 0);
  for (const rule of allowed) assert.match(rule, /^Read\(\/\/[^)]+\/\*\*\)$/);
});

test('the folders of a judge are written from the root of the file system, once each, with no trailing slash', () => {
  const args = claudeArgs({ ...BASE, mode: 'judge', cwd: '/Users/me/repo/', addDirs: ['/Users/me/repo', 'C:\\jobs\\a\\', '/Users/me/jobs/a'] });
  const allowed = args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));
  assert.deepEqual(allowed, ['Read(//Users/me/repo/**)', 'Read(//C:/jobs/a/**)', 'Read(//Users/me/jobs/a/**)']);
});

test('a builder is not limited to the three reading tools', () => {
  const args = claudeArgs({ ...BASE, mode: 'builder' });
  assert.ok(!args.includes('--tools') && !args.includes('--allowedTools'));
});
