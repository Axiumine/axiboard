// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';

import { useNotificationCounts } from '@/notifications/queries';
import { useProjectTree } from '@/projects/queries';
import { useGlobalSettings } from '@/settings/queries';
import { isLive } from '@/sessions/search-stop';
import { request, useCapability, useConnection } from '@/store/connection';
import { ramShare } from '@axiboard/shared/icon-figure';
import { tabNumbers } from './numbers';

/** This app's version as it was built (app.json's, embedded in the build). */
export const APP_VERSION: string | null = Constants.expoConfig?.version ?? null;

/** How often the plans and the opened files are counted again. The computer reads none of them for it. */
const COUNTS_MS = 60_000;

/**
 * The numbers of the tabs (numbers.ts), from what the app reads anyway: only
 * the count of the plans and the opened files is asked for. The memory is the
 * last measurement of the lists and the Task Manager, never one of its own.
 */
export function useTabNumbers(): ReturnType<typeof tabNumbers> {
  const online = useConnection((s) => s.status.state === 'online');
  const running = useConnection((s) => Object.values(s.live).filter(isLive).length);
  const tree = useProjectTree();
  const counted = useCapability('get-sidebar-counts');
  const counts = useQuery({
    queryKey: ['sidebar-counts'],
    queryFn: () => request('get-sidebar-counts'),
    enabled: online && counted,
    refetchInterval: COUNTS_MS,
    // It polls: no SyncBar for it.
    meta: { quiet: true },
  });
  const knowsAccounts = useCapability('get-claude-accounts');
  const accounts = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && knowsAccounts });
  // Not asked for here: what another screen measured (session-memory.ts).
  const memory = useQuery({ queryKey: ['process-usage'], queryFn: () => request('get-process-usage', [], { timeoutMs: 20000 }), enabled: false, select: ramShare });
  const unread = useNotificationCounts()?.unread;
  // Settings › Notifications on the computer: an older one, or one that has not said yet, shows it.
  const numberShown = useGlobalSettings().data?.values.notificationsNumber !== false;
  return tabNumbers({
    projects: tree.data?.projects,
    running: online ? running : undefined,
    counts: counts.data,
    accounts: accounts.data?.accounts.length,
    memory: memory.data,
    unread: numberShown ? unread : null,
    version: APP_VERSION,
  });
}
