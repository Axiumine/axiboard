// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-launch.ts that test/remote-launch.test.js leaves out: a folder with no settings, a
// terminal that fails with no reason, and a schedule that has no CLI or no options of its own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const sessionConfig = require(srcPaths.file('public/session-config'));
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));

function build({ openResult = { ok: true }, effective = () => null, resolveScheduleLaunch, missingCli } = {}) {
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => {
      opened.push(args);
      return openResult;
    },
    effectiveSettings: effective,
    sessionConfig,
    getCachedSession: () => null,
    activeSessions: new Map(),
    resolveScheduleLaunch,
    missingCli,
  });
  return { launcher, opened };
}

test('a folder that has no settings has no default options', () => {
  assert.deepEqual(build().launcher.defaultOptions('/p/app'), {});
});

test('a terminal that fails with no reason, or that answers nothing, is a start that did not work', async () => {
  for (const openResult of [{ ok: false }, null]) {
    const { launcher } = build({ openResult });
    assert.deepEqual(await launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'claude' }), { error: 'Could not start the session' });
  }
  const failing = build({ openResult: { ok: false, error: 'No such folder' } });
  assert.deepEqual(await failing.launcher.launch({ mode: 'new', projectPath: '/p/app', runtime: 'claude' }), { error: 'No such folder' });
});

test('a schedule that does not resolve, or resolves to an error, is not run', async () => {
  const answers = { none: null, refused: { error: 'The folder is gone' } };
  const { launcher, opened } = build({ resolveScheduleLaunch: (id) => answers[id] });
  assert.deepEqual(await launcher.runSchedule('none'), { error: 'Schedule not found' });
  assert.deepEqual(await launcher.runSchedule('refused'), { error: 'The folder is gone' });
  assert.deepEqual(opened, []);
});

test('a task run where nobody sees it is not started when its CLI is not found, and one seen in a window is', async () => {
  const asked = [];
  const resolveScheduleLaunch = () => ({ schedule: { id: 'nightly', prompt: 'Check' }, target: { projectPath: '/p/app', projectId: 'proj' }, runtime: 'codex' });
  const missingCli = async (...args) => {
    asked.push(args);
    return 'Codex is not installed.';
  };
  const { launcher, opened } = build({ resolveScheduleLaunch, missingCli });
  assert.deepEqual(await launcher.runSchedule('nightly', { unseen: true }), { error: 'Codex is not installed.' });
  assert.deepEqual([asked, opened.length], [[['codex', 'proj', '/p/app']], 0]);
  assert.match((await launcher.runSchedule('nightly')).sessionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual([asked.length, opened.length], [1, 1]);
});

test('a task run where nobody sees it starts when its CLI is found, in a folder of no project too', async () => {
  const asked = [];
  const resolveScheduleLaunch = () => ({ schedule: { id: 'nightly', prompt: 'Check' }, target: { projectPath: '/p/app' } });
  const missingCli = async (...args) => {
    asked.push(args);
    return null;
  };
  const found = build({ resolveScheduleLaunch, missingCli });
  assert.match((await found.launcher.runSchedule('nightly', { unseen: true })).sessionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(asked, [['claude', null, '/p/app']]);
  const unchecked = build({ resolveScheduleLaunch });
  assert.match((await unchecked.launcher.runSchedule('nightly', { unseen: true })).sessionId, /^[0-9a-f-]{36}$/);
});

test('a schedule with no CLI named runs in Claude, with the defaults of its folder when it has no options of its own', async () => {
  const schedule = { id: 'nightly', prompt: 'Check the build' };
  const target = { projectPath: '/p/app', projectId: 'proj', trackId: 't1' };
  const { launcher, opened } = build({ resolveScheduleLaunch: () => ({ schedule, target }) });
  const result = await launcher.runSchedule('nightly');
  assert.match(result.sessionId, /^[0-9a-f-]{36}$/);
  const options = opened[0][3];
  assert.equal(options.runtime, 'claude');
  assert.deepEqual([options.initialPrompt, options.scheduleId], ['Check the build', 'nightly']);
  assert.equal(options.permissionMode, sessionConfig.resolveOptions('claude', {}, {}).permissionMode, "the CLI's own default");
});
