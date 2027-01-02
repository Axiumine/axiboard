// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// Set up Axiboard, of the computer in use (remote-first-steps.ts): whether a new install has still to see it, and that it
// was closed, which holds for the computer and every device.

const KEY = ['first-steps'];

/** Whether the computer has the steps for a device. */
export const useFirstStepsOffered = (): boolean => useCapability('get-first-steps');

/** A new install nobody has set up yet. What is new to an older one, the dictation of the computer, is shown there. */
export function useIsNewInstall(): boolean {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useFirstStepsOffered();
  return useQuery({ queryKey: KEY, queryFn: () => request('get-first-steps'), enabled: online && isOffered, staleTime: 5 * 60_000 }).data === 'all';
}

/** They were closed: not shown by themselves again. Not told, they come back the next time. */
export async function endFirstSteps(): Promise<void> {
  queryClient.setQueryData(KEY, null);
  await request('end-first-steps').catch(() => {});
}
