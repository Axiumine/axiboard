// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-run.ts: the stdout of a run goes to onStdout as text, besides being collected.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { runThroughShell } = require(srcPaths.file('shell-run'));

function fakeChild() {
  const child = new EventEmitter();
  Object.assign(child, {
    pid: 4242,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end() {} }),
  });
  return child;
}

test('onStdout gets every stdout chunk as text and the result still holds all of it', async () => {
  const child = fakeChild();
  const chunks = [];
  const running = runThroughShell({ binary: 'claude', args: ['-p'], stdin: '', cwd: '/tmp', env: {}, launch: { shell: '/bin/zsh' }, onStdout: (c) => chunks.push(c) }, { spawn: () => child, platform: 'linux' });
  child.stdout.emit('data', Buffer.from('one\n'));
  child.stdout.emit('data', 'two\n');
  child.emit('close', 0);
  const result = await running;
  assert.deepEqual(chunks, ['one\n', 'two\n']);
  assert.equal(result.stdout, 'one\ntwo\n');
  assert.equal(result.code, 0);
});

test('`started` hears of the process as soon as there is one, and not of a spawn that gave none', async () => {
  const heard = [];
  for (const pid of [4242, undefined]) {
    const child = Object.assign(fakeChild(), { pid });
    const running = runThroughShell({ binary: 'claude', args: [], launch: { shell: '/bin/zsh' } }, { spawn: () => child, platform: 'linux', started: (id) => heard.push(id) });
    child.emit('close', 0);
    await running;
  }
  assert.deepEqual(heard, [4242]);
});

test('a run that gets no pipes, with too many files open, ends as one that could not start', async () => {
  const child = Object.assign(new EventEmitter(), { pid: undefined, stdin: undefined, stdout: undefined, stderr: undefined });
  const running = runThroughShell({ binary: 'claude', args: [], launch: { shell: '/bin/zsh' } }, { spawn: () => child, platform: 'linux' });
  child.emit('error', new Error('spawn /bin/zsh EMFILE'));
  assert.deepEqual(await running, { code: -1, stdout: '', stderr: 'spawn /bin/zsh EMFILE', timedOut: false, cancelled: false });
});

/** What the shell of a run is given. */
async function argsIn(shell, spec) {
  const child = fakeChild();
  let given;
  const running = runThroughShell(
    { binary: 'claude', args: ['--version'], launch: { shell }, ...spec },
    {
      spawn: (file, args) => {
        given = [file, ...args];
        return child;
      },
      platform: 'linux',
    },
  );
  child.emit('close', 0);
  await running;
  return given;
}

test('a command as typed reaches each shell without quotes round the program, which PowerShell and cmd would not run', async () => {
  const typed = { typed: 'claude --version' };
  assert.deepEqual(await argsIn('/bin/zsh', typed), ['/bin/zsh', '-l', '-i', '-c', 'claude --version']);
  assert.deepEqual(await argsIn('C:\\Program Files\\Git\\bin\\bash.exe', typed), ['C:\\Program Files\\Git\\bin\\bash.exe', '-l', '-i', '-c', 'claude --version']);
  assert.deepEqual(await argsIn('pwsh.exe', typed), ['pwsh.exe', '-NoLogo', '-Command', 'claude --version']);
  assert.deepEqual(await argsIn('powershell.exe', typed), ['powershell.exe', '-NoLogo', '-Command', 'claude --version']);
  assert.deepEqual(await argsIn('cmd.exe', typed), ['cmd.exe', '/C', 'claude --version']);
  assert.deepEqual(await argsIn('nu', typed), ['nu', '-l', '-c', 'claude --version']);
  assert.deepEqual(await argsIn('/bin/zsh', {}), ['/bin/zsh', '-l', '-i', '-c', "exec 'claude' '--version'"], 'any other run is as before');
  assert.deepEqual(await argsIn('cmd.exe', {}), ['cmd.exe', '/C', '"claude" "--version"'], 'and has no exec where a shell knows none');
  assert.deepEqual(await argsIn('/bin/bash', { ...typed, launch: { shell: '/bin/bash', envFiles: ['/p/a.sh'], accountPrefix: 'export A=1; ' } }), ['/bin/bash', '-l', '-i', '-c', "set -a; . '/p/a.sh'; set +a; export A=1; claude --version"]);
});

/** A home whose shell knows `claude` only as an alias or as a function. */
const KNOWN_AS = { alias: 'alias claude="$HOME/own/claude"', function: 'claude() { "$HOME/own/claude" "$@"; }' };
for (const [shell, file] of [
  ['/bin/zsh', '.zshrc'],
  ['/bin/bash', '.bash_profile'],
]) {
  for (const [kind, line] of Object.entries(KNOWN_AS)) {
    test(`a command as typed finds ${kind === 'alias' ? 'an alias' : 'a function'} of ${shell}, as a session does`, { skip: !fs.existsSync(shell) }, async (t) => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-shell-'));
      t.after(() => fs.rmSync(home, { recursive: true, force: true }));
      fs.mkdirSync(path.join(home, 'own'));
      fs.writeFileSync(path.join(home, 'own', 'claude'), '#!/bin/sh\necho "2.1.4 $1"\n', { mode: 0o755 });
      fs.writeFileSync(path.join(home, file), `${line}\n`);
      const { code, stdout } = await runThroughShell({ binary: 'claude', args: [], typed: 'claude --version', cwd: home, env: { HOME: home, PATH: '/usr/bin:/bin' }, launch: { shell }, timeoutMs: 60_000 });
      assert.deepEqual([code, stdout.trim()], [0, '2.1.4 --version']);
    });
  }
}
