// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Project } from '@/projects/model';
import type { ActivityAction, ActivityOverview, ActivitySession, ActivitySettings, ActivityUsage } from '@axiboard/shared/activity-types';

// An overview, its sessions and actions, and a project, made up, for the tests of the Activity tab.

export const settings = (over: Partial<ActivitySettings> = {}): ActivitySettings => ({ index: true, cost: true, output: true, view: true, review: true, ...over });

export const usage = (over: Partial<ActivityUsage> = {}): ActivityUsage => ({ model: 'model-a', input: 1200, output: 800, cacheRead: 50_000, cacheWrite: 2000, responses: 12, costUsd: 1.5, ...over });

export const session = (over: Partial<ActivitySession> = {}): ActivitySession => ({
  sessionId: 's1',
  title: 'Fix the importer',
  cli: 'claude',
  startedAt: '2026-03-02T09:05:00.000Z',
  endedAt: '2026-03-02T10:00:00.000Z',
  actions: 3,
  errors: 1,
  agents: 0,
  usage: [usage()],
  ...over,
});

export const action = (over: Partial<ActivityAction> = {}): ActivityAction => ({
  id: 1,
  sessionId: 's1',
  agent: null,
  callId: 'c1',
  at: '2026-03-02T09:06:00.000Z',
  tool: 'Bash',
  target: 'npm test',
  state: 'ok',
  durationMs: 1500,
  ...over,
});

export function overview(over: Partial<ActivityOverview> = {}): ActivityOverview {
  return {
    settings: settings(),
    progress: null,
    totals: { sessions: 2, actions: 40, errors: 3, agents: 1 },
    tools: [
      { tool: 'Bash', count: 25, errors: 3 },
      { tool: 'Read', count: 15, errors: 0 },
    ],
    commands: [{ target: 'npm test', count: 6, errors: 1, sessions: 2 }],
    usage: [usage()],
    weeks: [{ week: '2026-03-02', input: 1200, output: 800, cacheRead: 50_000, cacheWrite: 2000, costUsd: 1.5, unpriced: 0 }],
    sessions: [session(), session({ sessionId: 's2', title: 'Write the docs', errors: 0, actions: 12 })],
    signals: [{ kind: 'repeated-command', subject: 'npm test', count: 6, sessions: 2, errors: 1, actions: [1] }],
    reviews: [{ id: 'r1', sessionId: 's9', at: '2026-03-03T08:00:00.000Z', sessions: 20, todos: [{ id: 't1', text: 'Add a test script', done: false }] }],
    ...over,
  };
}

export const project = (over: Partial<Project> = {}): Project =>
  ({
    id: 'p1',
    name: 'Demo',
    root: '/work/demo',
    folders: [],
    tracks: [],
    sessions: [{ sessionId: 's1' }, { sessionId: 's9' }],
    ...over,
  }) as unknown as Project;
