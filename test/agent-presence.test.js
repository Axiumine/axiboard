// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session of an agent could start its CLI (installation/agents.ts, agentPresence), and the account the usage is
// read on for it (launch-quota.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { agentPresence } = require(paths.file('src/main/installation/agents'));
const { createLaunchQuota } = require(paths.file('src/main/launch-quota'));

const computer = { platform: 'linux', arch: 'x64', home: '/home/demo' };

function presence({ file = null, shell = { path: '/bin/bash', args: ['-l'], isWsl: false }, code = 0, timedOut = false } = {}) {
  const ran = [];
  const answer = agentPresence('codex', {
    find: () => file,
    shell: () => shell,
    computer,
    env: {},
    run: async (run) => {
      ran.push(run);
      return { code, timedOut, stdout: '' };
    },
  });
  return { answer, ran };
}

test('a program in a usual folder is found without asking the shell', async () => {
  const { answer, ran } = presence({ file: '/usr/local/bin/codex' });
  assert.equal(await answer, 'found');
  assert.deepEqual(ran, []);
});

test('else the shell of the session is asked its version, and its answer decides', async () => {
  const asked = presence({ shell: { path: '/bin/zsh', isWsl: false } });
  assert.equal(await asked.answer, 'found');
  assert.deepEqual([asked.ran[0].args, asked.ran[0].cwd, asked.ran[0].launch], [['--version'], '/home/demo', { shell: '/bin/zsh', extraArgs: [] }]);
  assert.equal(await presence({ code: 127 }).answer, 'missing');
  assert.equal(await presence({ code: 1 }).answer, 'broken');
  assert.equal(await presence({ code: 1, shell: { path: 'C:\\x\\pwsh.exe', isWsl: false } }).answer, 'missing', 'it cannot tell the two apart');
});

test('what cannot be told is unknown: WSL, a shell that stops or does not answer in time', async () => {
  const wsl = presence({ shell: { path: 'wsl.exe', isWsl: true } });
  assert.equal(await wsl.answer, 'unknown');
  assert.deepEqual(wsl.ran, []);
  assert.equal(await presence({ code: -1 }).answer, 'unknown');
  assert.equal(await presence({ code: 0, timedOut: true }).answer, 'unknown');
});

test("the usage is read on the account a start names, and on the project's only when it names none", async () => {
  const dirs = [];
  const read = createLaunchQuota({
    claudeUsage: async (dir) => {
      dirs.push(dir);
      return { seven_day: { utilization: 5 } };
    },
    codexUsage: async () => null,
    codexAuthMode: () => null,
    claudeAccountOf: () => 'project',
    accounts: { has: () => true, configDir: (id) => `/config/${id}` },
    now: () => 1000,
  });
  await read('claude', 'p', 'agent');
  await read('claude', 'p', null);
  await read('claude', 'p');
  assert.deepEqual(dirs, ['/config/agent', undefined, '/config/project'], "null is the app's own account, which no folder names");
});
