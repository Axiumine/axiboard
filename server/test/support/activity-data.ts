// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of a made-up project.
import type { ActivityAction, ActivityOverview, ActivityPage, ActivitySettings } from '@axiboard/shared/activity-types';

export const SETTINGS: ActivitySettings = { index: true, cost: true, view: true, review: true, output: true, memory: true };

export const action = (over: Partial<ActivityAction> = {}): ActivityAction => ({
  id: 1,
  sessionId: 's1',
  agent: null,
  callId: 'c1',
  at: '2026-12-02T14:03:09Z',
  tool: 'Bash',
  target: 'npm test',
  state: 'ok',
  durationMs: 1200,
  ...over,
});

const usage = { model: 'claude-x', input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, responses: 2, costUsd: 1.5 };

export const overview = (over: Partial<ActivityOverview> = {}): ActivityOverview => ({
  settings: SETTINGS,
  progress: null,
  totals: { sessions: 2, actions: 40, errors: 3, agents: 1 },
  tools: [
    { tool: 'Bash', count: 4, errors: 3, outputChars: 1200 },
    { tool: 'Read', count: 10, errors: 0 },
    { tool: 'Edit', count: 9, errors: 1 },
  ],
  commands: [
    { target: 'npm test', count: 3, errors: 1, sessions: 2 },
    { target: 'ls', count: 2, errors: 0, sessions: 1 },
  ],
  usage: [usage],
  weeks: [{ week: '2026-11-30', input: 10, output: 10, cacheRead: 0, cacheWrite: 0, costUsd: 2, unpriced: 0 }],
  sessions: [{ sessionId: 's1', title: 'Fix the importer', cli: 'claude', startedAt: '2026-12-02T14:00:00Z', endedAt: '2026-12-02T15:00:00Z', actions: 40, errors: 3, agents: 1, usage: [usage] }],
  signals: [{ kind: 'repeated-command', subject: 'npm test', count: 5, sessions: 2, errors: 0, actions: [1] }],
  reviews: [
    {
      id: 'r1',
      sessionId: 's9',
      at: '2026-12-01T10:00:00Z',
      sessions: 4,
      todos: [
        { id: 't1', text: 'Write a script', done: false },
        { id: 't2', text: 'Done one', done: true },
      ],
    },
  ],
  ...over,
});

export const page = (over: Partial<ActivityPage> = {}): ActivityPage => ({
  actions: [action(), action({ id: 2, state: 'error', agent: 'a1', subagent: { type: 'reviewer', task: 'Read the diff', model: 'opus' }, outputChars: 5000, target: 'git diff' }), action({ id: 3, state: 'open', durationMs: null, target: '', at: 'never' }), action({ id: 4, state: 'stopped', agent: 'a2' })],
  more: false,
  agents: [{ type: 'reviewer', count: 2, errors: 1 }],
  titles: { s1: 'Fix the importer' },
  ...over,
});
