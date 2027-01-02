// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a file of the computer's Files tab: pinned there, and taken off what was opened there.
import { useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { act } from '@/projects/queries';
import type { OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';

export type FileInMenu = { path: string; pinned: boolean; opened: boolean };

export function useFileMenu(): (file: FileInMenu) => SheetOption[] {
  const queryClient = useQueryClient();
  // Pinning or dropping a file answers with the lists as they are now.
  const change = async (method: 'set-file-pinned' | 'remove-opened-file', params: unknown[]) => {
    try {
      const lists = await act<OpenedFilesAnswer>(method, params);
      queryClient.setQueryData(['opened-files'], lists);
    } catch (err: any) {
      Alert.alert('That did not work', err?.message || String(err));
    }
  };
  return ({ path, pinned, opened }) => [{ label: pinned ? 'Unpin' : 'Pin', onPress: () => change('set-file-pinned', [path, !pinned]) }, ...(opened ? [{ label: 'Remove from list', destructive: true, onPress: () => change('remove-opened-file', [path]) }] : [])];
}
