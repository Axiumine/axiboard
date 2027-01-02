// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/usage-source.ts: the shell the CLIs are asked for their usage in is the one of the settings. And nobody else is
// asked for it: the usage comes from the CLIs of the user alone.
const paths = require('../testing/paths');
const { mock, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shells = require(paths.file('src/main/shell-profiles'));
const named = [];
Object.assign(require.cache[paths.file('src/main/shell-profiles')], {
  exports: {
    ...shells,
    resolveShell: (profile) => {
      named.push(profile);
      if (profile === 'wsl') return { path: 'C:\\Windows\\System32\\wsl.exe', args: ['-d', 'Debian'] };
      return profile === 'auto' ? { path: '/bin/zsh' } : { path: `/usr/bin/${profile}`, args: ['-f'] };
    },
    isWslShell: (file) => file.endsWith('wsl.exe'),
  },
});
const { connectUsageSource, logUsage, stopUsage, usageSource } = require(paths.file('src/main/usage-source'));
const claude = require(paths.file('src/main/claude-usage'));
const asked = [];
Object.assign(require.cache[paths.file('src/main/claude-usage')], {
  exports: {
    ...claude,
    readClaudeUsage: async (configDir, { version }) => {
      asked.push([configDir, version]);
      return { limits: [{ kind: 'session', percent: 1 }] };
    },
  },
});
const { claudeUsage } = require(paths.file('src/main/usage-cache'));

test('the CLIs are asked in the shell of the settings, and never in one inside WSL, which has others', () => {
  logUsage('nobody to tell yet');
  assert.throws(() => usageSource(), /still starting/);
  let settings = null;
  const lines = [];
  connectUsageSource({ getSetting: () => settings, env: { PATH: '/bin' }, version: '1.2.3', log: { info: (line) => lines.push(line) } });
  const { launch, env, version } = usageSource();
  assert.deepEqual([env, version], [{ PATH: '/bin' }, '1.2.3']);
  assert.deepEqual(launch(), { shell: '/bin/zsh', extraArgs: [] });
  settings = { shellProfile: 'fish' };
  assert.deepEqual(launch(), { shell: '/usr/bin/fish', extraArgs: ['-f'] }, 'as it is set now');
  settings = { shellProfile: 'wsl' };
  assert.deepEqual(launch(), { shell: '/bin/zsh', extraArgs: [] });
  assert.deepEqual(named, ['auto', 'fish', 'wsl', 'auto']);
  logUsage('[usage] Codex: read in 0.3 s');
  assert.deepEqual(lines, ['[usage] Codex: read in 0.3 s']);
});

test('an account with no folder named is the one the app was started for', async (t) => {
  const was = process.env.CLAUDE_CONFIG_DIR;
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  t.after(() => {
    mock.timers.reset();
    if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = was;
  });
  process.env.CLAUDE_CONFIG_DIR = '/home/me/.claude-work';
  await claudeUsage.raw();
  await claudeUsage.raw('/home/me/.claude-b');
  delete process.env.CLAUDE_CONFIG_DIR;
  mock.timers.tick(5 * 60_000);
  await claudeUsage.raw();
  assert.deepEqual(asked, [
    ['/home/me/.claude-work', '1.2.3'],
    ['/home/me/.claude-b', '1.2.3'],
    [null, '1.2.3'],
  ]);
});

test('as the app quits, the reading that runs is ended and no other begins', () => {
  const ended = [];
  usageSource().onKill(() => ended.push('one before'));
  usageSource().onKill(() => ended.push('the one that runs'));
  stopUsage();
  assert.deepEqual(ended, ['the one that runs']);
  assert.throws(() => usageSource(), /still starting/);
  stopUsage();
  assert.equal(ended.length, 1);
});

/** What a part of the apps that read the usage by itself would have in it, and who has it for another reason. */
const BANNED = {
  'api/oauth/usage': [],
  'wham/usage': [],
  'claude-code/': [],
  "originator: 'codex_cli_rs'": [],
  'Claude Code-credentials': [],
  "'-credentials'": [],
  claudeAiOauth: [],
  // The key of the app itself.
  'find-generic-password': ['src/main/keychain-tool.ts'],
  // How the folder of an account is known, and what the software factory lets no stage read.
  '.credentials.json': ['src/main/claude-accounts.ts', 'src/main/factory/claude-args.ts', 'src/main/factory/claude-sandbox.ts'],
};
const bannedIn = (text, file) => Object.keys(BANNED).filter((one) => text.includes(one) && !BANNED[one].includes(file));

test('no part of the apps asks for the usage in another way, under the name of a CLI or with its sign-in', () => {
  const found = [];
  let read = 0;
  for (const folder of ['src', 'shared/src', 'server/src', 'companion/src'])
    for (const entry of fs.readdirSync(paths.file(folder), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:[cm]?[jt]sx?|json)$/.test(entry.name)) continue;
      const full = path.join(entry.parentPath, entry.name);
      const file = path.relative(paths.file('.'), full).split(path.sep).join('/');
      read += 1;
      found.push(...bannedIn(fs.readFileSync(full, 'utf8'), file).map((one) => `${file}: ${one}`));
    }
  assert.ok(read > 1000, `${read} files read`);
  assert.deepEqual(found, []);
});

test('the sign-in of a CLI is known in each way it was read before', () => {
  const before = ["const suffix = '-credentials'; return `Claude Code${suffix}-${hash}`;", "childProcess.execFile(SECURITY, ['find-generic-password', '-a', user, '-w', '-s', service]);", "const credPath = path.join(getConfigDir(configDir), '.credentials.json');", 'return creds?.claudeAiOauth ?? null;'];
  for (const text of before) assert.equal(bannedIn(text, 'src/main/claude-auth.ts').length, 1, text);
});
