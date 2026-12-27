// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/claude-account-watch.test.js leaves out of src/main/app/claude-account-watch.ts: the sessions it ignores,
// the ways a look ends, and how long it waits between looks.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAccountWatch } = require(srcPaths.file('src/main/app/claude-account-watch.ts'));

function setup({ answers = [], platform = 'linux', sessions = new Map(), timerFactory = () => ({}) } = {}) {
  const events = [];
  const delays = [];
  const errors = [];
  const pending = [];
  const watch = createAccountWatch(() => ({
    accounts: {
      remember: (dir) => ({ id: dir, added: false }),
      fallback: () => 'own',
      label: (id) => id,
      noteUsed: () => {},
      folderKey: (id, encoded) => `${id}/${encoded}`,
    },
    DEFAULT_HARNESS: 'claude',
    activeSessions: sessions,
    claudeConfigDir: async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    encodeProjectPath: (p) => p,
    transcriptsIn: () => new Set(),
    emit: (...args) => events.push(args),
    accountAdded: () => {},
    setTimeout: (fn, ms) => {
      delays.push(ms);
      pending.push(fn);
      return timerFactory();
    },
    platform,
    log: { info() {}, error: (...args) => errors.push(args.join(' ')) },
  })).watch;
  const flush = async () => {
    while (pending.length) {
      pending.shift()();
      await new Promise(setImmediate);
    }
  };
  return { watch, events, delays, errors, pending, flush };
}

test('a plain terminal and a session of another CLI are not watched', () => {
  const s = setup();
  s.watch({ isPlainTerminal: true });
  s.watch({ runtime: 'codex' });
  assert.deepEqual(s.delays, []);
});

test('a session with no runtime is a Claude one, and its id comes from the active sessions', async () => {
  const session = { pty: { pid: 1 } };
  const s = setup({
    answers: ['/acc'],
    sessions: new Map([
      ['other', {}],
      ['s9', session],
    ]),
  });
  s.watch(session);
  await s.flush();
  assert.equal(session.claudeAccount, '/acc');
  assert.deepEqual(s.events, [['claude-accounts-changed', 's9']]);
});

test('a session that has a real id says that one, and one nobody knows says nothing', async () => {
  const known = { runtime: 'claude', realSessionId: 'real-1' };
  const a = setup({ answers: ['/a'] });
  a.watch(known);
  await a.flush();
  assert.deepEqual(a.events, [['claude-accounts-changed', 'real-1']]);

  const stranger = { runtime: 'claude' };
  const b = setup({ answers: ['/b'] });
  b.watch(stranger);
  await b.flush();
  assert.deepEqual(b.events, []);
  assert.equal(stranger.claudeAccount, '/b');
});

test('a transcript folder that is already the right one is left alone', async () => {
  const known = new Set(['kept.jsonl']);
  const session = { runtime: 'claude', projectPath: 'p', projectFolder: '/acc/p', knownJsonlFiles: known };
  const s = setup({ answers: ['/acc'] });
  s.watch(session);
  await s.flush();
  assert.equal(session.knownJsonlFiles, known);
  assert.equal(session.projectFolder, '/acc/p');
});

test('a session that has exited is not looked at, before or after the answer', async () => {
  const early = { runtime: 'claude', exited: true };
  const a = setup({ answers: ['/a'] });
  a.watch(early);
  await a.flush();
  assert.equal(early.claudeAccount, undefined);

  const late = { runtime: 'claude' };
  const b = setup({ answers: ['/b'] });
  b.watch(late);
  late.exited = true;
  await b.flush();
  assert.equal(late.claudeAccount, undefined);

  const during = { runtime: 'claude' };
  const c = createAccountWatch(() => ({
    accounts: { remember: () => assert.fail('no account for an exited session') },
    DEFAULT_HARNESS: 'claude',
    activeSessions: new Map(),
    platform: 'linux',
    log: { info() {}, error() {} },
    claudeConfigDir: async () => {
      during.exited = true;
      return '/x';
    },
    setTimeout: (fn) => {
      setImmediate(fn);
      return null;
    },
  })).watch;
  c(during);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(during.claudeAccount, undefined, 'it exited while the folder was being read');
});

test('a failed read is logged and ends the watch', async () => {
  const s = setup({ answers: [new Error('no such process')] });
  s.watch({ runtime: 'claude' });
  await s.flush();
  assert.deepEqual(s.errors, ['[claude-account] no such process']);
  assert.equal(s.delays.length, 1, 'no second look');
});

test('on Windows, an environment that cannot be read is the account the session was started for, else the app one', async () => {
  const own = { runtime: 'claude', launchAccount: '/launched' };
  const a = setup({ answers: [undefined], platform: 'win32' });
  a.watch(own);
  await a.flush();
  assert.equal(own.claudeAccount, '/launched');
  assert.equal(a.delays.length, 1);

  const plain = { runtime: 'claude' };
  const b = setup({ answers: [undefined], platform: 'win32' });
  b.watch(plain);
  await b.flush();
  assert.equal(plain.claudeAccount, 'own');
});

test('looks are spaced by the delays, then every 30 seconds; a timer that cannot be unref-ed is fine', async () => {
  const unref = [];
  const session = { runtime: 'claude' };
  const s = setup({ answers: [...Array(10).fill(undefined), '/x'], timerFactory: () => ({ unref: () => unref.push(1) }) });
  s.watch(session);
  await s.flush();
  assert.deepEqual(s.delays, [1500, 1500, 2000, 3000, 5000, 8000, 10000, 30000, 30000, 30000, 30000]);
  assert.equal(unref.length, 11);

  const bare = setup({ answers: [undefined, '/x'], timerFactory: () => null });
  bare.watch({ runtime: 'claude' });
  await bare.flush();
  assert.deepEqual(bare.delays, [1500, 1500]);
  const noUnref = setup({ answers: ['/x'], timerFactory: () => ({}) });
  noUnref.watch({ runtime: 'claude' });
  await noUnref.flush();
  assert.deepEqual(noUnref.delays, [1500]);
});
