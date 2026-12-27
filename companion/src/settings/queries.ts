// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import { ACCENT_DEFAULT } from '@axiboard/shared/settings-model';
import type { GlobalSettingsInfo, SavedGlobalSettings } from './types';

// The computer's global settings (main.js, through remote-settings.js): read
// with the options their fields need, and saved one setting at a time. After
// each save, and on the computer's global-settings-changed (store/connection),
// they are read again: the values in force are the computer's to say (a CLI it
// kept on, a text it trimmed).

const KEY = ['global-settings'];

// What a save writes into the cache itself counts there as a read: kept apart.
let written = 0;

/** The values in force and the options of the fields, while the computer offers them. */
export function useGlobalSettings() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-global-settings');
  return useQuery({
    queryKey: KEY,
    queryFn: () => act<GlobalSettingsInfo>('get-global-settings', []),
    enabled: online && supported,
    staleTime: 60_000,
  });
}

/** The settings as last read, for a save that runs after an earlier one. */
export function currentGlobalSettings(): GlobalSettingsInfo | undefined {
  return queryClient.getQueryData<GlobalSettingsInfo>(KEY);
}

/**
 * The values as last read with what was saved over them, as the computer says
 * it stored it: for when they could not be read again after a save.
 */
function withStored(info: GlobalSettingsInfo, saved: string[], stored: Record<string, unknown>): GlobalSettingsInfo {
  const values: Record<string, unknown> = { ...info.values };
  for (const key of saved.filter((k) => k in stored)) {
    // The Editor's preferences are stored one by one, and no accent means the default one.
    if (key === 'editorPrefs') values[key] = { ...info.values.editorPrefs, ...(stored[key] as object) };
    else values[key] = key === 'accentColor' ? (stored[key] ?? ACCENT_DEFAULT) : stored[key];
  }
  return { ...info, values: values as unknown as GlobalSettingsInfo['values'] };
}

/**
 * Save a patch (one setting, or one Editor preference); throws the computer's
 * reason when it refuses it. Gives back the computer's answer, once the
 * settings are read again, or hold what it stored when that read failed.
 */
export async function saveGlobalSettings(patch: Record<string, unknown>): Promise<SavedGlobalSettings> {
  const res = await act<SavedGlobalSettings | { ok: false; error?: string }>('set-global-settings', [patch]);
  if (!res || res.ok === false) throw new Error((res as { error?: string } | undefined)?.error || 'Not saved');
  const reads = () => (queryClient.getQueryState(KEY)?.dataUpdateCount ?? 0) - written;
  const before = reads();
  await queryClient.invalidateQueries({ queryKey: KEY });
  const info = currentGlobalSettings();
  if (info && reads() === before) {
    queryClient.setQueryData(KEY, withStored(info, Object.keys(patch), res.settings));
    written++;
    // Still stale: read again at the next chance.
    await queryClient.invalidateQueries({ queryKey: KEY, refetchType: 'none' });
  }
  return res;
}
