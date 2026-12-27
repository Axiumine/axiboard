// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git of the factory (src/main/factory/git-run.ts): it always resolves, with the exit code of the command.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createGitRunner, runGit } = require(paths.file('src/main/factory/git-run'));

/** An execGit that answers as scripted and records its calls. */
function exec(answer) {
  const calls = [];
  const run = (args, cwd, done, options) => {
    calls.push({ args, cwd, options });
    done(...answer);
  };
  return { run, calls };
}

test('a command that ends well answers code 0 with both outputs', async () => {
  const { run, calls } = exec([null, 'out\n', 'warning\n']);
  assert.deepEqual(await createGitRunner(run)(['status'], '/repo'), { code: 0, stdout: 'out\n', stderr: 'warning\n' });
  assert.equal(calls[0].cwd, '/repo');
  assert.deepEqual(calls[0].args, ['-c', 'color.ui=never', 'status']);
  assert.ok(calls[0].options.maxBuffer >= 16 * 1024 * 1024);
});

test('a command that fails answers its exit code and its error output', async () => {
  const { run } = exec([Object.assign(new Error('Command failed'), { code: 128 }), '', 'fatal: bad ref\n']);
  assert.deepEqual(await createGitRunner(run)(['diff'], '/repo'), { code: 128, stdout: '', stderr: 'fatal: bad ref\n' });
});

test('a failure with no exit code (git missing, out of room, out of time) is -1 and says why', async () => {
  const { run } = exec([Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }), '', '']);
  assert.deepEqual(await createGitRunner(run)(['log'], '/repo'), { code: -1, stdout: '', stderr: 'spawn git ENOENT' });
});

test('runGit runs the real git: it resolves for a command that fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-run-'));
  try {
    const result = await runGit(['rev-parse', '--verify', 'no-such-ref'], dir);
    assert.notEqual(result.code, 0);
    assert.equal(typeof result.stderr, 'string');
    assert.equal((await runGit(['--version'], dir)).code, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('every command runs with colour off, whatever the global git config says', async () => {
  const { run, calls } = exec([null, '', '']);
  await createGitRunner(run)(['diff', '--name-status'], '/repo');
  assert.deepEqual(calls[0].args.slice(0, 2), ['-c', 'color.ui=never']);
  assert.deepEqual(calls[0].args.slice(2), ['diff', '--name-status']);
});

test('runGit prints no escape code even when the config of the user asks for colour always', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-run-'));
  const env = { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'color.ui', GIT_CONFIG_VALUE_0: 'always' };
  const before = { ...process.env };
  Object.assign(process.env, env);
  try {
    await runGit(['init', '-q'], dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    await runGit(['add', 'a.txt'], dir);
    await runGit(['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'one'], dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    const { stdout } = await runGit(['diff'], dir);
    assert.match(stdout, /\+two/);
    assert.equal(stdout.includes('\u001b'), false);
  } finally {
    for (const key of Object.keys(env)) if (!(key in before)) delete process.env[key];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
