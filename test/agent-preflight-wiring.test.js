// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check before an agent's start put together from the app's parts (app/agent-preflight-wiring.ts). The shell, the
// locators of the CLIs, the logins and the usage are stand-ins put in the module cache: nothing of this computer is run
// or read but a temporary folder.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const world = { binaries: {}, shellCode: 127, ran: [], authMode: null, usage: null, resolved: [], dirs: [] };

function standIn(file, exports) {
  const id = paths.file(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

standIn('src/main/find-binary', { findBinary: () => null });
standIn('src/main/app/factory-launch', { createClaudeFinder: () => () => world.binaries.claude ?? null, createCodexFinder: () => () => world.binaries.codex ?? null });
standIn('src/main/app/factory-opencode', { findOpenCode: () => world.binaries.opencode ?? null });
standIn('src/main/shell-run', {
  runThroughShell: async (run) => {
    world.ran.push([run.cli, run.launch.shell, run.args]);
    return { code: world.shellCode, stdout: '', timedOut: false };
  },
});
standIn('src/main/codex-auth', { getAuthMode: () => world.authMode });
standIn('src/main/usage-cache', {
  // A start takes what was read last: it does not wait for a CLI (`raw`).
  claudeUsage: {
    latest: async (dir) => {
      world.dirs.push(dir);
      return world.usage;
    },
  },
  codexUsage: { latest: async () => null },
});
standIn('src/main/pty-env', { buildPtyEnv: () => ({}) });
standIn('src/main/shell-profiles', {
  ...require(paths.file('src/main/shell-profiles')),
  resolveShell: (profile) => {
    world.resolved.push(profile);
    return profile === 'wsl' ? { path: 'C:\\Windows\\System32\\wsl.exe' } : { path: profile === 'auto' ? '/bin/zsh' : `/usr/bin/${profile}`, args: ['-l'] };
  },
  isWslShell: (file) => file.endsWith('wsl.exe'),
});

const { createAgentPreflight } = require(paths.file('src/main/app/agent-preflight-wiring'));

const profile = { id: 'a1', name: 'Reviewer', status: 'active', approved: true, cli: 'claude', model: '', effort: '', claudeConfigDir: '' };

function wire(t, { settings = {}, agent = profile, projects = {}, codexHarness = () => null, signedIn = true } = {}) {
  Object.assign(world, { binaries: { claude: '/bin/claude', codex: '/bin/codex' }, shellCode: 127, ran: [], authMode: 'chatgpt', usage: null, resolved: [], dirs: [] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-wiring-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const handlers = {};
  const preflight = createAgentPreflight({
    ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) },
    profile: () => agent,
    claudeAccounts: {
      has: () => true,
      label: (id) => id,
      list: () => ['work', 'team'].map((id) => ({ id, signedIn })),
      lastUsedIn: () => 'work',
      configDir: (id) => path.join(root, id),
      configFile: () => path.join(root, 'none.json'),
      settingsFile: () => path.join(root, 'none-settings.json'),
    },
    projects: { claudeAccountOf: () => null, envFilesFor: async () => [], ...projects },
    effectiveSettings: () => settings,
    isCliEnabled: () => true,
    codexHarness,
  });
  const ask = (more = {}) => preflight.check({ profileId: 'a1', projectId: 'p1', projectPath: root, ...more });
  return { ask, root, handlers };
}

const codes = (answer) => answer.problems.map((one) => one.code);

test('a window asks through check-agent-start, and a folder that is gone is seen', async (t) => {
  const { ask, root, handlers } = wire(t);
  assert.deepEqual(codes(await ask()), []);
  const answer = await handlers['check-agent-start']({}, { profileId: 'a1', projectId: null, projectPath: path.join(root, 'gone') });
  assert.deepEqual(codes(answer), ['folder-missing']);
});

test('the sign-in of the account is read from the list of accounts, and the usage from its folder', async (t) => {
  const { ask, root } = wire(t, { signedIn: false });
  world.usage = { seven_day: { utilization: 100 } };
  assert.deepEqual(codes(await ask()), ['login-not-seen', 'quota-full']);
  assert.deepEqual(world.dirs, [path.join(root, 'work')]);
});

test('a CLI in no usual folder is asked of the shell of that folder, and a command before it makes the answer a warning', async (t) => {
  const bare = wire(t, { settings: { shellProfile: 'bash' } });
  world.binaries = {};
  assert.deepEqual(codes(await bare.ask()), ['cli-missing']);
  assert.deepEqual(world.ran, [['claude', '/usr/bin/bash', ['--version']]]);

  const prepared = wire(t, { settings: { preLaunchCmd: ' nvm use ' } });
  world.binaries = {};
  assert.deepEqual(codes(await prepared.ask()), ['cli-not-seen']);
  const blank = wire(t, { settings: { preLaunchCmd: '   ', shellProfile: 7 } });
  world.binaries = {};
  assert.deepEqual(codes(await blank.ask()), ['cli-missing']);
  assert.equal(world.resolved.at(-1), 'auto');
});

test('each CLI is looked for with its own locator', async (t) => {
  const { ask } = wire(t);
  world.binaries = { opencode: '/bin/opencode' };
  assert.deepEqual(codes(await ask({ cli: 'opencode' })), []);
  world.binaries = { codex: '/bin/codex' };
  assert.deepEqual(codes(await ask({ cli: 'codex' })), []);
  assert.deepEqual(world.ran, []);
});

test('a shell inside WSL is not the one of an agent: the usual one is taken', async (t) => {
  const { ask } = wire(t, { settings: { shellProfile: 'wsl' } });
  world.binaries = {};
  await ask();
  assert.equal(world.ran[0][1], '/bin/zsh');
});

test("the project's account and local.sh files are the folder's, and files that cannot be listed set nothing", async (t) => {
  const seen = [];
  const { ask } = wire(t, {
    projects: {
      claudeAccountOf: () => 'team',
      envFilesFor: async (id, folder) => {
        seen.push([id, folder]);
        throw new Error('gone');
      },
    },
  });
  world.binaries = {};
  const answer = await ask();
  assert.equal(answer.account, 'team');
  assert.deepEqual(codes(answer), ['cli-missing']);
  assert.equal(seen.length, 1);
  assert.equal((await ask({ projectId: null })).account, 'work');
  assert.equal(seen.length, 1, 'a session of no project has none');
});

test('a local.sh with nothing to run, as a project is made with, does not make a missing CLI a warning', async (t) => {
  const files = [];
  const { ask, root } = wire(t, { projects: { envFilesFor: async () => files } });
  const file = path.join(root, 'local.sh');
  files.push(file);
  world.binaries = {};
  const cases = [
    ['#!/bin/bash\n\n\n', 'cli-missing'],
    ['  # tools\r\n \r\n', 'cli-missing'],
    ['#!/bin/bash\nPATH="$HOME/tools:$PATH"\n', 'cli-not-seen'],
  ];
  for (const [text, code] of cases) {
    fs.writeFileSync(file, text);
    assert.deepEqual(codes(await ask()), [code], text);
  }
  fs.rmSync(file);
  assert.deepEqual(codes(await ask()), ['cli-not-seen'], 'a file that cannot be read may hold anything');
});

test('the efforts of a model are the ones the Codex harness lists for it', async (t) => {
  const agent = { ...profile, cli: 'codex', model: 'gpt-x', effort: 'high' };
  const of = async (harness) => codes(await wire(t, { agent, codexHarness: () => harness }).ask());
  const listing = (models) => ({ readModelCatalog: () => models });
  assert.deepEqual(await of(listing([{ slug: 'gpt-x', efforts: ['low', 5] }])), ['effort-not-listed']);
  assert.deepEqual(await of(listing([{ slug: 'gpt-x', efforts: ['high'] }])), []);
  for (const harness of [null, {}, listing('none'), listing([{ slug: 'other', efforts: ['low'] }]), listing([{ slug: 'gpt-x' }])]) assert.deepEqual(await of(harness), []);
});
