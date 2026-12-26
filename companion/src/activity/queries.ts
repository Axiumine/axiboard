// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { ActivityMemory, ActivityOverview, ActivityPage, ActivitySettings, ActivityUse } from '@axiboard/shared/activity-types';
import { actionSearch, activityParams, nextAfter, timelineSearch, type ActivityPeriod, type PickedSignal } from './model';

// What the agents did in a project, on the computer (remote-activity.ts): the overview of a period, the search in the actions, the
// project's four switches and the review of the harness. Every query starts with ['activity', projectId]: the computer's
// activity-changed event (store/connection) reads the project's again, or every project's when it names none.

/** A page of the actions can take a moment on a project with a long history. */
const READ_TIMEOUT_MS = 30_000;
/** The review starts a session: its answer comes once the session runs. */
const REVIEW_TIMEOUT_MS = 60_000;

/** Whether the computer has the Activity tab (a desktop older than it does not). */
export function useActivitySupported(): boolean {
  return useCapability('get-activity');
}

function useReading(): boolean {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useActivitySupported();
  return online && supported;
}

/** What a project shows and keeps of its activity; null-ish until read. Cheap: the project page asks it for the tab. */
export function useActivitySettings(projectId: string | undefined, enabled = true) {
  const reading = useReading();
  return useQuery({
    queryKey: ['activity', projectId, 'settings'],
    queryFn: () => act<ActivitySettings>('get-activity-settings', [projectId]),
    enabled: reading && enabled && !!projectId,
  });
}

/** The overview of a period. The period's start is worked out when it is asked: the key holds the period, not the time. */
export function useActivity(projectId: string, period: ActivityPeriod, enabled = true) {
  const reading = useReading();
  return useQuery({
    queryKey: ['activity', projectId, 'overview', period],
    queryFn: () => act<ActivityOverview>('get-activity', activityParams(projectId, period, Date.now()), { timeoutMs: READ_TIMEOUT_MS }),
    enabled: reading && enabled,
    // Another period shows the last one's numbers until its own arrive, not a blank page.
    placeholderData: keepPreviousData,
  });
}

async function page(projectId: string, search: ReturnType<typeof actionSearch>): Promise<ActivityPage> {
  return act<ActivityPage>('search-activity', [projectId, search], { timeoutMs: READ_TIMEOUT_MS });
}

/** A session's timeline from its first action, a page at a time. */
export function useTimeline(projectId: string, sessionId: string | null, errorsOnly: boolean, agent: string) {
  const reading = useReading();
  return useInfiniteQuery({
    queryKey: ['activity', projectId, 'timeline', sessionId, errorsOnly, agent],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => page(projectId, timelineSearch(sessionId ?? '', errorsOnly, pageParam, agent)),
    getNextPageParam: nextAfter,
    enabled: reading && !!sessionId,
    // Until another filter of the same session answers, the last answer is kept for its agents to choose from: the screen waits.
    placeholderData: (before, last) => (last?.queryKey[1] === projectId && last.queryKey[3] === sessionId ? before : undefined),
  });
}

/** A search in the actions of the period, the newest first, a page at a time; blank words are the latest actions. */
export function useActionSearch(projectId: string, { text, errorsOnly, agent, signal, period, enabled }: { text: string; errorsOnly: boolean; agent: string; signal: PickedSignal | null; period: ActivityPeriod; enabled: boolean }) {
  const reading = useReading();
  return useInfiniteQuery({
    queryKey: ['activity', projectId, 'search', text, errorsOnly, agent, signal, period],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => {
      const since = activityParams(projectId, period, Date.now())[1].since;
      return page(projectId, actionSearch({ text, errorsOnly, agent, signal, since, after: pageParam }));
    },
    getNextPageParam: nextAfter,
    enabled: reading && enabled,
    placeholderData: keepPreviousData,
  });
}

/** A switch, saved: the computer answers with the settings it kept (turning the index off deletes what it holds), and every query of the project is read again. */
export async function saveActivitySetting(projectId: string, use: ActivityUse, on: boolean): Promise<ActivitySettings> {
  try {
    const settings = await act<ActivitySettings>('save-activity-setting', [projectId, use, on]);
    queryClient.setQueryData(['activity', projectId, 'settings'], settings);
    return settings;
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['activity', projectId] });
  }
}

/** Starts the session that reviews the harness; its id, or the computer's refusal thrown. */
export async function reviewActivity(projectId: string): Promise<string> {
  try {
    return (await act<{ sessionId: string }>('review-activity', [projectId], { timeoutMs: REVIEW_TIMEOUT_MS })).sessionId;
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['activity', projectId] });
  }
}

/** Whether the computer offers the updates of memory.md to a device (an older Axiboard does not). */
export function useMemoryUpdates(): boolean {
  return useCapability('start-memory-update');
}

/** What the computer says of memory.md and its copies. */
export function memoryState(projectId: string): Promise<ActivityMemory> {
  return act<ActivityMemory>('get-activity-memory', [projectId]);
}

/** Starts the session that updates memory.md; its id, or the computer's refusal thrown. */
export async function startMemoryUpdate(projectId: string): Promise<string> {
  return (await act<{ sessionId: string }>('start-memory-update', [projectId], { timeoutMs: REVIEW_TIMEOUT_MS })).sessionId;
}

/** Puts the named copy back; `seen` is the hash of the file the user was asked about. */
export function restoreMemory(projectId: string, name: string, seen: string): Promise<{ saved: string | null }> {
  return act<{ saved: string | null }>('restore-memory', [projectId, name, seen]);
}
