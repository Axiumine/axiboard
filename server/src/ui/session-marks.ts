// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the lists of sessions read beyond the sessions themselves: the links of those that continue another one, the
// files two running sessions changed, and the settings of the lists. The side bar and the Sessions list share it.
import type { FileConflict } from '@axiboard/shared/remote/dto-agents-checks';
import type { Handoffs } from '../../../src/common/ipc/handoff-answers';
import type { Link } from '../link/link';
import { useLoaded } from './hooks';

export type Conflicts = Readonly<Partial<Record<string, readonly FileConflict[]>>>;

async function readHandoffs(link: Link): Promise<Handoffs> {
  const answer = await link.computer('get-handoffs');
  return 'error' in answer ? {} : answer;
}

const NO_HANDOFFS: Handoffs = {};

/** What each session that continues another one is linked to, by its id. */
export function useHandoffs(): Handoffs {
  return useLoaded('handoffs', readHandoffs, ['handoffs-changed']).data ?? NO_HANDOFFS;
}

async function readConflicts(link: Link): Promise<Conflicts> {
  if (!link.has('get-file-conflicts')) return {};
  const answer = await link.request('get-file-conflicts');
  return 'error' in answer ? {} : answer;
}

const NO_CONFLICTS: Conflicts = {};

/** "orders.ts also changed by Refactor", by session: read when something may have changed it. */
export function useFileConflicts(): Conflicts {
  return useLoaded('file-conflicts', readConflicts, ['projects-changed', 'process-exited']).data ?? NO_CONFLICTS;
}

export interface ListSettings {
  /** "Max Visible Sessions" and "Session Max Age (days)". */
  readonly visibleCount: number;
  readonly maxAgeDays: number;
  /** "Message Count in Sidebar". */
  readonly messages: boolean;
}

/** As the desktop app's settings have them when they were never set. */
export function useListSettings(): ListSettings {
  const read = useLoaded('list-settings', async (link) => (link.has('get-global-settings') ? (await link.request('get-global-settings')).values : null), ['global-settings-changed']);
  const values = read.data;
  return { visibleCount: values?.visibleSessionCount ?? 5, maxAgeDays: values?.sessionMaxAgeDays ?? 3, messages: values?.sidebarMessageCount !== false };
}
