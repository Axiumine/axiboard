// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving the files that came with a notification another device sent.
import type { SentFile, UserNotification } from '@axiboard/shared/notifications-model';
import type { KeyBinding } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { pickFolder } from '../sessions/folder-picker';
import { downloadFile } from './sent-files';

/** Asks for a folder, and saves the files there. */
export function useSaveFiles(): (files: readonly SentFile[]) => Promise<void> {
  const { link, dialogs } = useShell();
  return async (files) => {
    const folder = await pickFolder(link, dialogs);
    if (folder === null) return;
    await attempt(dialogs, async () => {
      for (const file of files) await downloadFile(link, file, folder);
      dialogs.notice(`Saved ${files.length} file${files.length === 1 ? '' : 's'} in ${folder}`);
    });
  };
}

/** The key that saves them, when the selected notification has files that still wait. */
export function useDownload(item: UserNotification | undefined): KeyBinding[] {
  const save = useSaveFiles();
  const files = (item?.files ?? []).filter((file) => !file.gone);
  return files.length ? [{ key: 'd', label: 'save files', run: () => void save(files) }] : [];
}
