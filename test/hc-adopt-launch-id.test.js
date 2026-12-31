// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session picked up from herdr-core keeps of its launch (src/main/app/hc-adopt.ts): the id its process was
// started on and the tag of its conversations, by which a later /clear or /new is told.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const paths = require('../testing/paths');
const { createHcAdopt } = require(paths.file('src/main/app/hc-adopt.ts'));

async function adopt(labels) {
  const activeSessions = new Map();
  const context = {
    path,
    fs: require('node:fs'),
    process: { platform: 'darwin' },
    PROJECTS_DIR: '/nonexistent',
    DEFAULT_HARNESS: 'claude',
    readHead: () => '',
    encodeProjectPath: (p) => p.replace(/\//g, '-'),
    getHarness: (id) => ({ id }),
    getMeta: () => null,
    getCachedSession: () => null,
    createTerminalActivity: () => null,
    startTerminalActivitySweep: () => {},
    activeSessions,
    claimSessionId: () => {},
    wireSessionPty: () => {},
    adoptMcpServer: () => null,
    log: { info() {}, error() {} },
    hcEngine: { list: async () => [{ address: 'a', cwd: '/p/app', labels: { kind: 'cli', projectPath: '/p/app', sid: 'N', ...labels } }], adopt: async () => ({}), removeEnded: async () => {} },
  };
  await createHcAdopt(() => context).adoptHcSessions();
  return activeSessions.get('N');
}

test('the launch id and the tag of a session come back with it', async () => {
  const session = await adopt({ launchedAs: 'S', originTag: 'tag-S' });
  assert.deepEqual([session.launchedAs, session.originTag], ['S', 'tag-S']);
});

test('a session started by a build that kept neither has no tag, and goes by the id it has', async () => {
  const session = await adopt({});
  assert.equal(session.originTag, undefined);
  assert.notEqual(session.launchedAs, 'S');
});
