// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/worktree-setup.ts: the text put in front of a session's command to run the post-create command of its worktree. A
// real shell runs it, followed by what stands for the CLI.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { withSetup, postCreatePrefix, awaitsPostCreate } = require(srcPaths.file('worktree-setup'));

const posix = { skip: process.platform === 'win32' && 'needs a POSIX shell' };
const SETUP = { command: 'true', mainPath: '/repo', worktreePath: '/repo.worktrees/x', branch: 'x' };
const TOKEN = 'AXIBOARD_MCP_TOKEN_abc';
const ENV = { PATH: '/usr/bin:/bin', TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3', [TOKEN]: 'secret' };

/** The prefix a launch of `setup` gets, taken while it is held. */
const prefixOf = (setup, shell = '/bin/sh', platform = 'linux') => withSetup('s', setup, async () => postCreatePrefix('s', shell, { [TOKEN]: 'secret', NO_PROXY: 'x' }, platform));

/** What a shell prints running the prefix and then `after`, with `input` typed. */
async function run(command, after, { before = '', input = '', ...setup } = {}) {
  const prefix = await prefixOf({ ...SETUP, ...setup, command });
  return execFileSync('/bin/sh', ['-c', before + prefix + after], { env: ENV, input, encoding: 'utf8' });
}

test('there is nothing to run without a command held, on Windows, or in a shell that is not bash, zsh or sh', async () => {
  assert.equal(postCreatePrefix('nobody', '/bin/sh', undefined, 'linux'), '');
  assert.equal(await prefixOf(undefined), '');
  assert.equal(await prefixOf(SETUP, '/bin/sh', 'win32'), '');
  for (const shell of ['/usr/bin/fish', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'wsl.exe']) assert.equal(await prefixOf(SETUP, shell), '', shell);
  assert.notEqual(await prefixOf(SETUP, '/bin/zsh', 'darwin'), '');
});

test('what is held is taken once, and let go when its launch ends, also one that fails', async () => {
  await withSetup('s', SETUP, async () => {
    assert.notEqual(postCreatePrefix('s', '/bin/sh', undefined, 'linux'), '');
    assert.equal(postCreatePrefix('s', '/bin/sh', undefined, 'linux'), '');
  });
  await assert.rejects(
    withSetup('s', SETUP, async () => {
      throw new Error('no PTY');
    }),
    /no PTY/,
  );
  assert.equal(postCreatePrefix('s', '/bin/sh', undefined, 'linux'), '');
  await withSetup('s', SETUP, async () => {});
  assert.equal(postCreatePrefix('s', '/bin/sh', undefined, 'linux'), '', 'a launch that never asked for it');
});

test("the command gets the worktree's variables, without the session's token and TERM_PROGRAM; what follows keeps them", posix, async () => {
  const show = 'echo "$AXIBOARD_WORKTREE|$AXIBOARD_MAIN_WORKTREE|$AXIBOARD_BRANCH|${AXIBOARD_MCP_TOKEN_abc-none}|${TERM_PROGRAM-none}|${TERM_PROGRAM_VERSION-none}"';
  const out = await run(show, `echo "cli $AXIBOARD_POST_CREATE_EXIT $${TOKEN} $TERM_PROGRAM"`);
  assert.equal(out, '/repo.worktrees/x|/repo|x|none|none|none\ncli 0 secret iTerm.app\n');
});

test('quotes and shell characters in the paths, the branch and the command are only text', posix, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup's "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const odd = `${dir}/a 'b' "c" $(touch ${dir}/no) \`id\`;& !x`;
  const out = await run(`printf '%s\\n' "$AXIBOARD_WORKTREE" "$AXIBOARD_MAIN_WORKTREE" "$AXIBOARD_BRANCH" 'q"u'\\''o'\nexit 0`, 'echo cli', {
    worktreePath: odd,
    mainPath: `${odd}\\`,
    branch: "it's-$(x)!",
  });
  assert.equal(out, `${odd}\n${odd}\\\nit's-$(x)!\nq"u'o\ncli\n`);
  assert.equal(fs.existsSync(`${dir}/no`), false);
});

test('the command reads nothing of what is typed, which the CLI gets', posix, async () => {
  const out = await run('read typed || echo nothing', 'read line; echo "cli $line"', { input: 'wake line\n' });
  assert.equal(out, 'nothing\ncli wake line\n');
});

test('what follows runs after a command that fails, with its status, even under a set -e', posix, async () => {
  assert.equal(await run('exit 7', 'echo "cli $AXIBOARD_POST_CREATE_EXIT"'), 'cli 7\n');
  assert.equal(await run('false', 'echo "cli $AXIBOARD_POST_CREATE_EXIT"', { before: 'set -e; ' }), 'cli 1\n');
});

test('a Ctrl+C stops the command and not the shell, which goes on to the CLI', posix, async () => {
  const prefix = await prefixOf({ ...SETUP, command: 'echo ready; sleep 30' });
  // Its own process group, as a terminal gives it: the signal reaches the shell and the command together.
  const child = spawn('/bin/sh', ['-c', `${prefix}echo "cli $AXIBOARD_POST_CREATE_EXIT"`], { env: ENV, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', (chunk) => {
    out += chunk;
    if (out === 'ready\n') process.kill(-child.pid, 'SIGINT');
  });
  await new Promise((resolve) => {
    child.on('close', resolve);
  });
  assert.equal(out, 'ready\ncli 130\n');
});

test('a session with a command in front of its CLI awaits it until it is seen at work, or is launched again without one', async () => {
  const launch = (setup) => withSetup('w', setup, async () => postCreatePrefix('w', '/bin/sh', undefined, 'linux'));
  assert.equal(awaitsPostCreate('w', false), false);
  await launch(SETUP);
  assert.equal(awaitsPostCreate('w', false), true);
  assert.equal(awaitsPostCreate('w', true), false);
  assert.equal(awaitsPostCreate('w', false), false);
  await launch(SETUP);
  await launch(undefined);
  assert.equal(awaitsPostCreate('w', false), false);
});

/** What a terminal shows of an interactive shell that runs the prefix, after `key` is typed while the command runs. */
async function typedWhileRunning(shell, key) {
  const pty = require('node-pty');
  const command = 'echo ready; sleep 1; echo done';
  const prefix = await prefixOf({ ...SETUP, command }, shell);
  const after = 'echo "cli $AXIBOARD_POST_CREATE_EXIT"; stty -a | tr ";" "\\n" | grep " susp"';
  const terminal = pty.spawn(shell, ['-i', '-c', prefix + after], { env: { PATH: ENV.PATH, HOME: os.tmpdir(), ZDOTDIR: '/nowhere' }, cwd: os.tmpdir() });
  let out = '';
  let isTyped = false;
  terminal.onData((data) => {
    out += data;
    if (isTyped || !out.includes('ready')) return;
    isTyped = true;
    terminal.write(key);
  });
  const limit = setTimeout(() => terminal.kill(), 10_000);
  await new Promise((resolve) => {
    terminal.onExit(resolve);
  });
  clearTimeout(limit);
  return out;
}

test('a Ctrl+Z does nothing while the command runs, and the suspend key is back for the CLI', posix, async () => {
  for (const shell of ['/bin/sh', '/bin/bash', '/bin/zsh'].filter((file) => fs.existsSync(file))) {
    const out = await typedWhileRunning(shell, '\x1a');
    for (const shown of [/done\r\n/, /cli 0\r\n/, /susp = \^Z/]) assert.match(out, shown, `${shell}: ${JSON.stringify(out)}`);
  }
});
