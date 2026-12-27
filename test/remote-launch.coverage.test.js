// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-launch.ts that test/remote-launch.test.js leaves out: a folder with no settings, a
// terminal that fails with no reason, and a schedule that has no CLI or no options of its own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const sessionConfig = require(srcPaths.file('public/session-config'));
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));

function build({ openResult = { ok: true }, effective = () => null, resolveScheduleLaunch } = {}) {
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
