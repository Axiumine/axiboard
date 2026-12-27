// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session cancelled while the account's usage is read: nothing is started (src/main/session-control.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSessionControl } = require(srcPaths.file('session-control'));

const APP = '/Users/demo/app';

test('a start cancelled while the usage is read launches nothing and makes no worktree', async () => {
  const launches = [];
  const worktrees = [];
  const cancelled = new AbortController();
  const lead = { sessionId: 'lead', type: 'cli', runtime: 'claude', projectPath: APP, projectId: 'p1', exited: false, busy: false, attention: false, starting: false };
  const project = { id: 'p1', name: 'App', status: 'active' };
  const control = createSessionControl({
    launcher: {
      launch: async (spec) => {
        launches.push(spec);
        return { sessionId: 'new' };
      },
    },
    db: { getMeta: () => null, getCachedSessionInfo: () => null, setSessionLaunch() {}, countLaunchedBy: () => 0, squadMembers: () => [] },
    projects: {
      listProjects: () => [project],
      listProjectFolders: () => [{ path: APP }],
      listTracks: () => [],
      resolveScheduleContext: () => ({ target: { projectPath: APP } }),
      isInside: () => false,
      listProjectSessions: () => [],
      hasSessions: () => false,
    },
    liveState: (id) => (id === 'lead' ? lead : null),
    liveStates: () => [lead],
    readTail: async () => ({ messages: [] }),
    stopSession: async () => ({ ok: true }),
    settingsFor: () => ({ agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10, agentSessionsQuotaPercent: 80 }),
    usage: async () => {
      cancelled.abort();
      return { sessionPercent: 1, weekPercent: 1, resetsAt: null };
    },
    isCliEnabled: () => true,
    newId: () => 'squad-new',
    log: { error() {} },
    squads: {},
    wake() {},
    hasTools: () => true,
    createWorktree: async (...args) => {
      worktrees.push(args);
      return { ok: false };
    },
  });
  const result = await control.call('lead', 'start_session', { prompt: 'Do the work', worktree: 'feat' }, { signal: cancelled.signal });
  assert.deepEqual(result, { ok: false, error: 'The call was cancelled.' });
  assert.deepEqual([launches, worktrees], [[], []]);
});
