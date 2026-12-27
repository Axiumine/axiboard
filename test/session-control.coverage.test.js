// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/session-control.ts where test/session-control.test.js does not go: a squad whose story cannot be written. The
// change a session asked for is made all the same and only the log says that the story is behind, and the window that asks
// for the story is told it could not be written.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSessionControl } = require(srcPaths.file('session-control'));

const APP = '/Users/demo/app';

function makeControl() {
  const errors = [];
  const status = [];
  const rows = new Map([['lead', { squadId: 'squad', squadName: 'lead', launchedBy: null }]]);
  const live = new Map([['lead', { sessionId: 'lead', type: 'cli', runtime: 'claude', projectPath: APP, exited: false, busy: false, attention: false, starting: false }]]);
  const control = createSessionControl({
    launcher: { launch: async () => ({ sessionId: 'x' }) },
    db: {
      getMeta: (id) => rows.get(id) ?? null,
      getCachedSessionInfo: () => null,
      setSessionLaunch() {},
      countLaunchedBy: () => 0,
      squadMembers: (squadId) => (squadId === 'squad' ? [{ sessionId: 'lead', squadName: 'lead' }] : []),
    },
    projects: {
      listProjects: () => [],
      listProjectFolders: () => [],
      listTracks: () => [],
      resolveScheduleContext: () => ({ target: { projectPath: APP } }),
      isInside: () => false,
      listProjectSessions: () => [],
      hasSessions: () => false,
    },
    liveState: (id) => live.get(id) ?? null,
    liveStates: () => [...live.values()],
    readTail: async () => ({ messages: [] }),
    stopSession: async () => ({ ok: true }),
    settingsFor: () => ({ agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10 }),
    isCliEnabled: () => true,
    newId: () => 'squad-new',
    log: { error: (...args) => errors.push(args.map(String).join(' ')) },
    setTimer: () => ({}),
    clearTimer() {},
    squads: {
      post: () => ({ number: 1, file: '/x' }),
      unread: () => [],
      writeStory: () => {
        throw new Error('ENOSPC: no space left on device');
      },
      setStatus: (squadId, name, fields) => ({ ...fields, at: 't' }),
      statusOf: () => null,
      claim: () => ({ conflicts: [] }),
      release: () => 0,
      claims: () => [],
    },
    wake() {},
    hasTools: () => true,
    emit: (...args) => status.push(args),
    createWorktree: async () => ({ worktree: { path: '/x' } }),
  });
  return { control, errors, status };
}

test("a status that is set is kept even when the squad's story cannot be written: the log says so", async () => {
  const { control, errors } = makeControl();
  const answer = await control.call('lead', 'set_status', { issue: 'The parser' });
  assert.deepEqual(answer, { ok: true, value: { issue: 'The parser', at: 't' } });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /could not write a squad's story.*ENOSPC/);
});

test('the story of a squad that cannot be written is an error for the window, and a session in no squad has none', () => {
  const { control, errors } = makeControl();
  assert.deepEqual(control.squadStory('lead'), { error: "Axiboard could not write the squad's messages." });
  assert.match(errors[0], /could not write a squad's story/);
  assert.deepEqual(control.squadStory('stranger'), { error: 'This session is not in a squad.' });
});
