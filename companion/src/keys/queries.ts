// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { DeviceShortcutChange, DeviceShortcutSaved } from '@axiboard/shared/remote/dto-computer';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// The keyboard shortcuts of the computer in use (remote-shortcuts.ts). They are
// read again when they change, there or from another device (store/connection).

const KEY = ['computer-shortcuts'];

export function useComputerShortcuts() {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useCapability('get-computer-shortcuts');
  return useQuery({ queryKey: KEY, queryFn: () => request('get-computer-shortcuts'), enabled: online && isOffered, staleTime: 60_000 });
}

/** Whether the computer is a Mac; undefined while it is not known, and with a computer that does not say. */
export const useComputerIsMac = (): boolean | undefined => useComputerShortcuts().data?.isMac;

const wordsOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Changes a command's keys; what the computer says of it, or why it could not be asked. */
export async function changeShortcut(id: string, change: DeviceShortcutChange): Promise<DeviceShortcutSaved> {
  try {
    return await request('set-computer-shortcut', [id, change]);
  } catch (err) {
    return { ok: false, error: wordsOf(err) };
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}

/** Puts every command back to its first keys; why it was not done, or ''. */
export async function resetShortcuts(): Promise<string> {
  try {
    await request('reset-computer-shortcuts');
    return '';
  } catch (err) {
    return wordsOf(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}
