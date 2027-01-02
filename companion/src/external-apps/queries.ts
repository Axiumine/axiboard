// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import type { ExternalAppsState } from '@axiboard/shared/external-apps';

// The apps outside Axiboard of the computer in use (remote-external-apps.ts). They are read again when one changes, there
// or from another device (store/connection). A token is in the answer to the call that made it, which the component that
// asked holds while it shows it: it never goes in here, where answers are kept.

const KEY = ['external-apps'];

/** Whether the computer lets a device see and change them. */
export const useExternalAppsOffered = (): boolean => useCapability('get-external-apps');

export function useExternalApps(): ExternalAppsState | undefined {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useExternalAppsOffered();
  // The addresses are those of the tunnels, which come and go without saying so: read again each time it is opened.
  return useQuery({ queryKey: KEY, queryFn: () => request('get-external-apps'), enabled: online && isOffered, staleTime: 0 }).data;
}

/** Runs what changes them, then reads them again; gives back why it was not done, or ''. */
export async function changeApps(change: () => Promise<unknown>): Promise<string> {
  try {
    const answer = await change();
    return answer !== null && typeof answer === 'object' && 'error' in answer ? String(answer.error) : '';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}
