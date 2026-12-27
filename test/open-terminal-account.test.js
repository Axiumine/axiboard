// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude account a session starts with (app/open-terminal.ts): the command
// the app makes is run by a real shell, with a `claude` that says which
// CLAUDE_CONFIG_DIR it got.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createClaudeAccounts } = require(srcPaths.file('claude-accounts'));
const { register } = require(srcPaths.file('app/open-terminal'));
const { withSetup } = require(srcPaths.file('worktree-setup'));
const shells = require(srcPaths.file('shell-profiles'));
const shellEnv = require(srcPaths.file('shell-env'));
const { encodeProjectPath } = require(srcPaths.file('encode-project-path'));

const posix = { skip: process.platform === 'win32' && 'needs a POSIX shell' };
let home, work, other, folder, accounts, rows, project, localSh, launch, sessions, given;

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "launch account's ")));
  const settings = {};
  folder = path.join(home, 'app');
  fs.mkdirSync(folder);
  fs.mkdirSync(path.join(home, 'bin'));
  fs.writeFileSync(path.join(home, 'bin', 'claude'), '#!/bin/sh\necho "${CLAUDE_CONFIG_DIR-unset}"\n', { mode: 0o755 });
  accounts = createClaudeAccounts({
    home,
    env: {},
    getSetting: (k) => settings[k] ?? null,
    setSetting: (k, v) => {
      settings[k] = v;
    },
  });
  work = accounts.add("~/.claude-work's").id;
  other = accounts.add('~/.claude-other').id;
  localSh = path.join(home, 'local.sh');
  rows = {};
  project = null;
  given = null;
  sessions = new Map();
  let handler;
  let spawned;
  const nothing = () => {};
  register(
    {
      handle: (channel, fn) => {
        handler = fn;
      },
    },
    () => ({
      ...shells,
      fs,
      os,
      path,
      process,
      encodeProjectPath,
      accounts,
      accountWatch: { watch: nothing },
      withoutWindowLaunch: (e, o) => o,
      withForkProject: (o) => o,
      mainWindow: {},
      sessionsReady: null,
      sessionControlReady: null,
      shouldBlockArchivedSession: () => false,
      shouldStartFresh: ({ isNew }) => isNew,
      findOpenSession: () => null,
      getMeta: () => null,
      getCachedSession: (id) => rows[id] || null,
      activeSessions: sessions,
      projects: { launchContext: () => null, envFilesFor: async () => (fs.existsSync(localSh) ? [localSh] : []), claudeAccountOf: () => project, recordLaunchAssignment: () => null },
      DEFAULT_HARNESS: 'claude',
      getHarness: () => ({ id: 'claude', label: 'Claude', binary: 'claude', buildLaunchArgs: () => [] }),
      BrowserWindow: {},
      confirmFolderTrust: async () => {},
      effectiveShellProfileId: () => 'bash',
      resolveShell: () => ({ id: 'bash', path: '/bin/bash', args: [] }),
      isWslShell: () => false,
      PROJECTS_DIR: path.join(home, '.claude', 'projects'),
      readHead: () => '',
      endTools: nothing,
      closeMcpServer: nothing,
      cleanPtyEnv: { HOME: home, PATH: `${path.join(home, 'bin')}:/usr/bin:/bin` },
      shellEnv,
      shellEnvWrapperDir: () => path.join(home, 'wrappers'),
      CLIS_WITH_TOOLS: new Set(['claude']),
      launchedSessionError: () => null,
      giveTools: () => given,
      launchedSessionSettings: () => null,
      guardAgain: () => '',
      isTokenVar: () => false,
      withoutToken: (t) => t,
      loopbackProxyPrefix: () => '',
      bypassLoopbackProxy: nothing,
      createTerminalActivity: () => null,
      claimKnownClaudeId: nothing,
      sessionWindows: { takeOwnership: nothing },
      wireSessionPty: nothing,
      recordLaunchLink: nothing,
      knowledge: { sessionLaunch: () => ({}) },
      log: {
        info: nothing,
        warn: nothing,
        error: (...a) => {
          throw new Error(a.join(' '));
        },
      },
      spawnSessionPty: (file, args, options) => {
        spawned = { file, args, env: options.env };
        return { pid: 1 };
      },
    }),
  );
  // What Claude got, once the shell ran the command.
  launch = async (id, isNew, options = {}) => {
    const result = await handler(null, id, folder, isNew, { projectId: 'p', mcpEmulation: false, ...options });
    if (!result.ok) return result;
    return execFileSync('/bin/bash', ['-c', spawned.args.at(-1)], { env: spawned.env, encoding: 'utf8' }).trim();
  };
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

test('the account: the command, then the session, then the project, then local.sh', posix, async () => {
  assert.equal(await launch('a', true), 'unset');
  fs.writeFileSync(localSh, `CLAUDE_CONFIG_DIR="${other}"\n`);
  assert.equal(await launch('b', true), other, 'local.sh');
  project = work;
  assert.equal(await launch('c', true), work, 'the project over local.sh');
  assert.equal(await launch('d', true, { claudeConfigDir: 'default' }), 'unset', 'the session over the project, with the variable unset');
  assert.equal(await launch('e', true, { claudeConfigDir: work, preLaunchCmd: 'CLAUDE_CONFIG_DIR=/mine' }), '/mine', 'the command itself');
  assert.equal(sessions.get('c').launchAccount, work);
  assert.equal(sessions.get('c').projectFolder, accounts.folderKey(work, encodeProjectPath(folder)));
});

test("a worktree's post-create command runs after local.sh and before the CLI, which gets the account all the same", posix, async () => {
  fs.writeFileSync(localSh, 'FROM_LOCAL=yes\n');
  project = work;
  const setup = { command: 'echo "setup $FROM_LOCAL ${CLAUDE_CONFIG_DIR-unset}"', mainPath: folder, worktreePath: folder, branch: 'x' };
  assert.equal(await withSetup('w', setup, () => launch('w', true)), `setup yes unset\n${work}`);
});

test("the post-create command does not get the session's token, which the CLI gets", posix, async () => {
  given = { tools: {}, options: {}, token: 'secret', env: { AXIBOARD_MCP_TOKEN_abc: 'secret' } };
  fs.writeFileSync(path.join(home, 'bin', 'claude'), '#!/bin/sh\necho "cli ${AXIBOARD_MCP_TOKEN_abc-none}"\n', { mode: 0o755 });
  const setup = { command: 'echo "setup ${AXIBOARD_MCP_TOKEN_abc-none}"', mainPath: folder, worktreePath: folder, branch: 'x' };
  assert.equal(await withSetup('t', setup, () => launch('t', true)), 'setup none\ncli secret');
});

test('a folder that is not known starts nothing', posix, async () => {
  const result = await launch('a', true, { claudeConfigDir: '/nowhere' });
  assert.equal(result.ok, false);
  assert.match(result.error, /nowhere/);
  assert.equal(sessions.size, 0);
});

test('a conversation goes on in the account that keeps it', posix, async () => {
  const encoded = encodeProjectPath(folder);
  const keep = (id, account) => {
    const key = accounts.folderKey(account, encoded);
    const dir = path.isAbsolute(key) ? key : path.join(home, '.claude', 'projects', key);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.jsonl`), '');
    rows[id] = { runtime: 'claude', folder: key };
  };
  keep('mine', 'default');
  keep('theirs', work);
  project = other;
  assert.equal(await launch('mine', false), 'unset');
  assert.equal(await launch('theirs', false), work);
  assert.equal(await launch('fork', true, { forkFrom: 'theirs' }), work);
  // Accounts that share their conversations: the chosen one has it, and is kept.
  fs.symlinkSync(path.join(work, 'projects'), path.join(other, 'projects'));
  sessions.clear();
  assert.equal(await launch('theirs', false), other);
});

test("a terminal of the project gets the project's account", posix, async () => {
  project = work;
  await launch('t', true, { type: 'terminal' }).catch(() => {}); // a terminal has no command to run here
  const file = fs.readdirSync(path.join(home, 'wrappers')).find((name) => name.startsWith('claude-account-'));
  assert.equal(execFileSync('/bin/bash', ['-c', `. "$1"; echo "$CLAUDE_CONFIG_DIR"`, 'x', path.join(home, 'wrappers', file)], { encoding: 'utf8' }).trim(), work);
});
