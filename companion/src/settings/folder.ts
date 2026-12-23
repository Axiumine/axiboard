// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// One folder's own settings on the computer (the desktop's Folder Settings):
// only the fields it overrides are stored; the others follow the global ones.

const keyOf = (path: string) => `project:${path}`;

/** Whether the computer has them for a paired device (an older desktop does not). */
export function useFolderSettingsSupported(): boolean {
  return useCapability('set-folder-settings');
}

export function openFolderSettings(path: string): void {
  router.push({ pathname: '/folder-settings', params: { path } });
}

export function useFolderSettings(path: string) {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['folder-settings', path],
    queryFn: async () => (await request('get-folder-settings', [keyOf(path)])) || {},
    enabled: online && !!path,
  });
}

/** Save one field; `null` follows the global setting again. The computer's refusal is thrown. */
export async function saveFolderSetting(path: string, field: string, value: unknown): Promise<void> {
  try {
    const answer = await act<{ ok: boolean; error?: string }>('set-folder-settings', [keyOf(path), { [field]: value }]);
    if (!answer.ok) throw new Error(answer.error || 'Not saved');
  } finally {
    await queryClient.invalidateQueries({ queryKey: ['folder-settings', path] });
  }
}
