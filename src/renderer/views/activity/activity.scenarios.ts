// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Synthetic activity and a fake window.api for the Activity tab's tests.
import { cleanup } from '@testing-library/react';
import { vi } from 'vitest';
import { fieldsOf } from '../../../common/unknown-values';
import type { ActivityAction, ActivityOverview, ActivityPage, ActivityReview, ActivitySession, ActivitySettings, ActivitySignal, ActivityUsage, ActivityWeek } from '../../../../shared/src/activity-types';
import type { PProject } from '../projects/types';

export const ALL_ON: ActivitySettings = { index: true, cost: true, output: true, view: true, review: true };

export function makeAction(patch: Partial<ActivityAction> = {}): ActivityAction {
  return { id: 1, sessionId: 's1', agent: null, callId: 'c1', at: '2026-12-18T10:15:30.000Z', tool: 'Bash', target: 'npm test', state: 'ok', durationMs: 2500, ...patch };
}

export function makeUsage(patch: Partial<ActivityUsage> = {}): ActivityUsage {
  return { model: 'model-a', input: 1200, output: 3400, cacheRead: 560000, cacheWrite: 7800, responses: 42, costUsd: 1.5, ...patch };
}

export function makeSession(patch: Partial<ActivitySession> = {}): ActivitySession {
  return {
    sessionId: 's1',
    title: 'Fix the export',
    cli: 'claude',
    startedAt: '2026-12-18T10:00:00.000Z',
    endedAt: '2026-12-18T11:00:00.000Z',
    actions: 12,
    errors: 2,
    agents: 0,
    usage: [makeUsage()],
    ...patch,
  };
}

export function makeWeek(patch: Partial<ActivityWeek> = {}): ActivityWeek {
  return { week: '2026-12-14', input: 100, output: 200, cacheRead: 300, cacheWrite: 400, costUsd: 2, unpriced: 0, ...patch };
}

export function makeSignal(patch: Partial<ActivitySignal> = {}): ActivitySignal {
  return { kind: 'repeated-command', subject: 'npm run build', count: 9, sessions: 4, errors: 0, actions: [3, 2, 1], ...patch };
}

export function makeReview(patch: Partial<ActivityReview> = {}): ActivityReview {
  return {
    id: 'r1',
    sessionId: 'rs1',
    at: '2026-12-17T09:00:00.000Z',
    sessions: 5,
    todos: [
      { id: 't1', text: 'Add a script for the build', done: false },
      { id: 't2', text: 'Note the test command in AGENTS.md', done: true },
    ],
    ...patch,
  };
}

export function makeOverview(patch: Partial<ActivityOverview> = {}): ActivityOverview {
  return {
    settings: ALL_ON,
    progress: null,
    totals: { sessions: 2, actions: 20, errors: 3, agents: 1 },
    tools: [
      { tool: 'Bash', count: 12, errors: 3 },
      { tool: 'Read', count: 8, errors: 0 },
    ],
    commands: [{ target: 'npm test', count: 5, errors: 1, sessions: 2 }],
    usage: [makeUsage()],
    weeks: [makeWeek(), makeWeek({ week: '2026-12-21', costUsd: 4 })],
    sessions: [makeSession(), makeSession({ sessionId: 's2', title: 'Plan the release', cli: 'codex', errors: 0, usage: [] })],
    signals: [makeSignal()],
    reviews: [makeReview()],
    ...patch,
  };
}

export function makePage(actions: ActivityAction[], more = false): ActivityPage {
  return { actions, more };
}

export function makeProject(patch: Partial<PProject> = {}): PProject {
  return { id: 'p1', name: 'Alpha', root: '/demo/alpha', sessions: [], ...patch };
}

/** The listeners `onActivityChanged` was given, so a test can say that something changed. */
export function changeListeners(): { api: (callback: (projectId: string | null) => void) => () => void; fire: (projectId: string | null) => void; count: () => number } {
  const listeners = new Set<(projectId: string | null) => void>();
  return {
    api: (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    fire: (projectId) => {
      for (const listener of [...listeners]) listener(projectId);
    },
    count: () => listeners.size,
  };
}

/**
 * Puts a fake window.api in place with `api`'s functions; the returned function takes away what was drawn, which may
 * still have an effect to run that calls it, and puts the old one back.
 */
export function installApi(api: Record<string, unknown>): () => void {
  const before = window.api;
  Object.assign(window, { api: { writeClipboard: vi.fn(), revealFile: vi.fn().mockResolvedValue({}), getInvalidReferences: vi.fn().mockResolvedValue([]), ...api } });
  // jsdom has no scrollIntoView, which the tab calls when a press takes the user to a part of it.
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    cleanup();
    Object.assign(window, { api: before });
  };
}

/** A promise a test settles by hand, to see what the view does while an answer is on its way. */
export function deferred<T = unknown>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The `since` a call of getActivity was given. */
export function sinceArg(call: readonly unknown[] | undefined): string | undefined {
  const { since } = fieldsOf(call?.[1]);
  return typeof since === 'string' ? since : undefined;
}
