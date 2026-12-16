// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two values of opencode-caller that its callers share with OpenCode: where the calling session's id sits in a
// call's _meta, and what an id looks like.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeCaller, META_KEY, OPENCODE_ID } = require(srcPaths.file('opencode-caller'));

test('the id is read from the key OpenCode puts it under, and only a session id shape is accepted', () => {
  assert.equal(META_KEY, 'ai.opencode/sessionID');
  for (const ok of ['ses_a', 'ses_0123456789abcdefABCDEF', 'ses_' + 'x'.repeat(64)]) assert.equal(OPENCODE_ID.test(ok), true, ok);
  for (const bad of ['', 'ses_', 'ses_' + 'x'.repeat(65), 'ses_a b', 'abc', 'xses_a']) assert.equal(OPENCODE_ID.test(bad), false, bad);

  const caller = createOpencodeCaller({
    parentOf: () => null,
    folderOf: () => ['/work/app'],
    liveSession: () => ({ callerId: 'caller-1', projectPath: '/work/app' }),
    enabledFor: () => true,
  });
  caller.track('ses_a', 'launch-1');
  assert.deepEqual(caller.callerOf({ [META_KEY]: 'ses_a' }, '/work/app'), { ok: true, callerId: 'caller-1' });
});
