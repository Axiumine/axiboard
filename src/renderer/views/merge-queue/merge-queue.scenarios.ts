// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab's tests share: states, a project and a fake window.api with its events.
import { act } from '@testing-library/react';
import { vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import type { MergeQueueRepository, MergeQueueSetup, MergeQueueState, QueueItem } from '../../../common/ipc/merge-queue-api';
import type { PProject } from '../projects/types';

export const stateOf = (over: Partial<MergeQueueState> = {}): MergeQueueState => ({
  enabled: true,
  unsupported: null,
  repository: '/work/shop',
  landing: 'direct',
  target: 'main',
  paused: false,
  drain: 'idle',
  problem: null,
  mainFolder: null,
  check: null,
  items: [],
  autoFixer: false,
  sharedWith: [],
  ...over,
});

export const offState = (over: Partial<MergeQueueState> = {}): MergeQueueState => stateOf({ enabled: false, repository: null, target: null, ...over });

export const itemOf = (id: string, over: Partial<QueueItem> = {}): QueueItem => ({
  id,
  title: `feat: ${id}`,
  state: 'queued',
  sender: 'api',
  sessionId: null,
  since: null,
  blockedBy: null,
  failure: null,
  ...over,
});

export const repositoryOf = (over: Partial<MergeQueueRepository> = {}): MergeQueueRepository => ({
  root: '/work/shop',
  branch: 'main',
  check: 'npm test',
  gate: 'npm ci && npm test',
  ownConfig: null,
  noHooks: null,
  shared: null,
  ...over,
});

export const setupOf = (over: Partial<MergeQueueSetup> = {}): MergeQueueSetup => ({
  installed: true,
  installCommand: 'cargo install queue',
  integrationBranch: 'merge-queue',
  repositories: [repositoryOf()],
  ...over,
});

export const project = partly<PProject>({ id: 'p1', name: 'Shop', root: '/work', sessions: [{ sessionId: 's1', name: 'Fix login' }] });

type Listener = (...args: unknown[]) => void;

/** A window.api whose answers each test sets, and whose events it fires. */
export function installQueueApi(over: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<Listener>>();
  const on = (name: string) =>
    vi.fn((callback: Listener) => {
      const set = listeners.get(name) ?? new Set<Listener>();
      listeners.set(name, set.add(callback));
      return () => {
        set.delete(callback);
      };
    });
  const api = {
    getMergeQueue: vi.fn().mockResolvedValue(stateOf()),
    getMergeQueueSetup: vi.fn().mockResolvedValue(setupOf()),
    activateMergeQueue: vi.fn().mockResolvedValue({ ok: true, repository: '/work/shop', warnings: [] }),
    deactivateMergeQueue: vi.fn().mockResolvedValue({ ok: true }),
    mergeQueueAction: vi.fn<(projectId: string, action: unknown) => Promise<unknown>>().mockResolvedValue({ ok: true }),
    readMergeQueueLog: vi.fn().mockResolvedValue({ text: 'not ok 1 - adds' }),
    openMergeQueueDashboard: vi.fn().mockResolvedValue({ id: 'd1' }),
    sendMergeQueueDashboardInput: vi.fn(),
    resizeMergeQueueDashboard: vi.fn(),
    closeMergeQueueDashboard: vi.fn(),
    onMergeQueueChanged: on('changed'),
    onMergeQueueDashboardData: on('data'),
    onMergeQueueDashboardExit: on('exit'),
    ...over,
  };
  Object.assign(window, { api });
  const fire = (name: string, ...args: unknown[]): void => {
    act(() => {
      for (const listener of listeners.get(name) ?? []) listener(...args);
    });
  };
  return { api, fire, listening: (name: string): number => listeners.get(name)?.size ?? 0 };
}

export function removeQueueApi(): void {
  Reflect.deleteProperty(window, 'api');
}

/** Lets the answers of window.api arrive. */
export const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
