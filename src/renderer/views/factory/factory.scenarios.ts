// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Jobs and a fake window.api for the Factory tab's tests.
import { vi } from 'vitest';
import type { FactoryJobView, WorkItem } from '../../../common/factory/types';

export const NOW = Date.parse('2026-12-18T12:00:00.000Z');

export function makeItem(patch: Partial<WorkItem> = {}): WorkItem {
  return { key: 'todo:1', source: 'todo', id: '1', title: 'Export CSV', body: '', provenance: { trusted: true }, ...patch };
}

export function makeJob(patch: Partial<FactoryJobView> = {}): FactoryJobView {
  return {
    id: '001-export-csv',
    projectId: 'p1',
    seq: 1,
    item: makeItem(),
    folder: '/work/app',
    stage: 'build',
    level: 'pr',
    round: 0,
    roundLimit: 3,
    surfaces: [],
    reviewers: {},
    reviews: {},
    baseBranch: 'main',
    dependsOn: [],
    costUsd: 0,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T11:00:00.000Z',
    active: false,
    ...patch,
  };
}

/** Puts a fake window.api in place with `api`'s functions; the returned function puts the old one back. */
export function installApi(api: Record<string, unknown>): () => void {
  const before: unknown = Reflect.get(window, 'api');
  Object.assign(window, { api: { openExternal: vi.fn(), ...api } });
  // jsdom has no scrollIntoView, which a composer calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    Object.assign(window, { api: before });
  };
}
