// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import type { MergeQueueSetupDto } from '@axiboard/shared/remote/dto-merge-queue';

/** Git is asked about each repository of the project: longer than a read of the app's own data takes. */
const SETUP_TIMEOUT_MS = 60_000;

/** Whether the computer lets this app turn a queue and its automatic fixer on and off (one older than it does not). */
export function useQueueSwitchSupported(): boolean {
  return useCapability('activate-merge-queue');
}

/** What turning the queue of a project on would meet, read each time its screen shows, as on the desktop. */
export function useQueueSetup(projectId: string) {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['merge-queue-setup', projectId],
    queryFn: () => act<MergeQueueSetupDto>('get-merge-queue-setup', [projectId], { timeoutMs: SETUP_TIMEOUT_MS }),
    enabled: online,
    staleTime: 0,
  });
}
