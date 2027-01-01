// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the lists of sessions read beyond the sessions themselves: the links of those that continue another one, the
// files two running sessions changed, and the settings of the lists. The side bar and the Sessions list share it.
import type { FileConflict } from '@axiboard/shared/remote/dto-agents-checks';
import { useEffect, useRef } from 'react';
import type { Handoffs } from '../../../src/common/ipc/handoff-answers';
import type { Link } from '../link/link';
import { useEngineEvent, useLoaded } from './hooks';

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

/** What comes together is read once, this long after the first, as in the desktop app. */
const TOGETHER_MS = 2000;

/** Calls `read` once for all the asks of that time: with many sessions a turn ends all the time. */
function useOnce(read: () => void): () => void {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return () => {
    timer.current ??= setTimeout(() => {
      timer.current = undefined;
      read();
    }, TOGETHER_MS);
    // It never keeps the program running by itself.
    timer.current.unref();
  };
}

/**
 * "orders.ts also changed by Refactor", by session: read when something may have changed it, as the desktop app does
 * (what a session did is indexed, its turn or the session ends).
 */
export function useFileConflicts(): Conflicts {
  const read = useLoaded('file-conflicts', readConflicts, ['projects-changed', 'process-exited']);
  const soon = useOnce(read.reload);
  useEngineEvent(({ event, args }) => {
    if (event === 'activity-changed' || (event === 'cli-busy-state' && !args[1])) soon();
  });
  return read.data ?? NO_CONFLICTS;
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
