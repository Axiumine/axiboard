// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which account a running session has (app/claude-account-watch.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAccountWatch } = require(srcPaths.file('app/claude-account-watch'));

function setup(answers, platform = 'darwin') {
  const events = [];
  const timers = [];
  const used = {};
  const session = { pty: { pid: 7 }, runtime: 'claude', projectPath: '/p', projectFolder: '-p', knownJsonlFiles: new Set(['old.jsonl']) };
  const watch = createAccountWatch(() => ({
    accounts: {
      remember: (dir) => ({ id: dir || 'default', added: !!dir }),
      fallback: () => 'default',
      label: (id) => id,
      noteUsed: (cwd, id) => {
        used[cwd] = id;
      },
      folderKey: (id, encoded) => (id === 'default' ? encoded : `${id}/projects/${encoded}`),
    },
    DEFAULT_HARNESS: 'claude',
    activeSessions: new Map([['s1', session]]),
    claudeConfigDir: async (pid) => {
      assert.equal(pid, 7);
      return answers.shift();
    },
    encodeProjectPath: (p) => p.replaceAll('/', '-'),
    transcriptsIn: (folder) => new Set([`in ${folder}`]),
    emit: (...args) => events.push(args),
    accountAdded: (id) => events.push(['added', id]),
    setTimeout: (fn) => timers.push(fn),
    platform,
    log: {
      info() {},
      error(...args) {
        throw new Error(args.join(' '));
      },
    },
  })).watch;
  const run = async () => {
    while (timers.length) {
      timers.shift()();
      await new Promise(setImmediate);
    }
  };
  return { session, events, used, watch, run };
}

test('a session is looked at until Claude runs, then follows its account', async () => {
  const s = setup([undefined, undefined, '/work']);
  s.watch(s.session);
  await s.run();
  assert.equal(s.session.claudeAccount, '/work');
  assert.equal(s.session.projectFolder, '/work/projects/-p');
  assert.deepEqual([...s.session.knownJsonlFiles], ['in /work/projects/-p']);
  assert.deepEqual(s.used, { '/p': '/work' });
  assert.deepEqual(s.events, [
    ['added', '/work'],
    ['claude-accounts-changed', 's1'],
  ]);
});

test('on Windows it cannot be read: the account it was started for counts', async () => {
  const s = setup([], 'win32');
  s.session.launchAccount = '/chosen';
  s.watch(s.session);
  await s.run();
  assert.equal(s.session.claudeAccount, '/chosen');
});

test('a terminal and another CLI have no Claude account', async () => {
  for (const other of [{ isPlainTerminal: true }, { runtime: 'codex' }]) {
    const s = setup([null]);
    Object.assign(s.session, other);
    s.watch(s.session);
    await s.run();
    assert.equal(s.session.claudeAccount, undefined);
  }
});

test('a session whose command is slow to reach Claude is looked at until it does, and never given another account', async () => {
  const s = setup([...Array(20).fill(undefined), '/work']);
  s.watch(s.session);
  await s.run();
  assert.equal(s.session.claudeAccount, '/work');
  assert.equal(s.events.length, 2);
});
