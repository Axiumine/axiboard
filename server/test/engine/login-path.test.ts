// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of the user's login shell join the program's PATH, and the shell that is asked runs apart from the terminal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ShellRunner } from '../../src/engine/desktop.cjs';
import { followLoginPath } from '../../src/engine/login-path';

const failed = (error: Error): string => `failed ${'code' in error ? String(error.code) : ''}`;

/** Asks `script` of a shell as the engine's lookup does, and gives what it said, or the error's code. */
const asked = (run: ShellRunner, shell: string, script: string): Promise<string> =>
  new Promise((resolve) => {
    run(shell, ['-c', script], { env: process.env, timeout: 10_000, killSignal: 'SIGKILL' }, (error, stdout) => resolve(error ? failed(error) : stdout));
  });

test('the folders of the login shell come behind those there are, each once', async () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin' };
  await followLoginPath(env, () => Promise.resolve('/home/u/.local/bin:/usr/bin'));
  assert.equal(env['PATH'], '/usr/bin:/bin:/home/u/.local/bin');
  const bare: NodeJS.ProcessEnv = {};
  await followLoginPath(bare, () => Promise.resolve('/opt/bin'));
  assert.equal(bare['PATH'], '/opt/bin');
});

test('a shell that says nothing, or cannot be asked, changes nothing', async () => {
  const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' };
  await followLoginPath(env, () => Promise.resolve(null));
  await followLoginPath(env, () => Promise.reject(new Error('no shell')));
  assert.deepEqual(env, { PATH: '/usr/bin' });
});

test('the shell runs in a session of its own, so that it finds no terminal to take', async () => {
  let run: ShellRunner | undefined;
  await followLoginPath({}, (options) => {
    run = options.run;
    return Promise.resolve(null);
  });
  assert.ok(run);
  // The fields of /proc: pid, (name), state, parent, group, session.
  const fields = (await asked(run, '/bin/sh', 'read -r line < /proc/$$/stat; echo "$line"')).split(' ');
  assert.deepEqual([fields[4], fields[5]], [fields[0], fields[0]]);
  assert.equal(await asked(run, '/no/such/shell', 'true'), 'failed ENOENT');
});
