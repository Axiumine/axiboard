// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Knowledge tab's scenarios (knowledge.fixtures.ts) reach a view.

import type { ProjectVariant } from './knowledge-status';
import type { Driver } from './knowledge-driver';
import { fullStatus } from './knowledge-status';

// --- The driver ---

export interface Scenario {
  variant?: ProjectVariant;
  run(d: Driver): Promise<void>;
}

export const flush = async (d: Driver) => {
  await d.settle();
  await d.settle();
};

/** The tab open on the full project, all folders indexed. */
export async function ready(d: Driver, view?: string, status: unknown = fullStatus()): Promise<void> {
  d.status(status);
  await d.open();
  await flush(d);
  if (view) {
    await d.click(`[data-kn-view="${view}"]`);
    await flush(d);
  }
}

export const VIEW_IDS = ['overview', 'search', 'trace', 'impact', 'query', 'adr', 'coverage', 'compare', 'lens', 'settings'];

export const searchFor = async (d: Driver, query: string) => {
  await d.input('[data-kn-field="query"]', query);
  await d.submit('[data-kn-form]');
  await flush(d);
};
