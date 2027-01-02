// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the computer's Files: of a file, of a project's group, and of several files ticked together.
import { useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import type { SheetOption } from '@/components/Sheet';
import { act } from '@/projects/queries';
import { useCapability } from '@/store/connection';
import { pinnedShownStep } from '@axiboard/shared/files-sections';
import type { OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';
import type { FileGroup, FileRow, Pins } from './file-rows';

export type FileInMenu = { path: string; pinned: boolean; opened: boolean; pins?: Pins };

type Change = 'set-file-pinned' | 'remove-opened-file' | 'move-pinned-file' | 'set-files-project-pinned' | 'move-pinned-files-project';

/** Asks for a change of the lists, which answers with them as they are now. */
function useListChange(): (method: Change, params: unknown[]) => Promise<void> {
  const queryClient = useQueryClient();
  return async (method, params) => {
    queryClient.setQueryData(['opened-files'], await act<OpenedFilesAnswer>(method, params));
  };
}

const say = (err: any) => Alert.alert('That did not work', err?.message || String(err));

/** Move up and Move down among the pinned ones in sight. The menu stays open: one often goes more than one place. */
function moves({ all, shown }: Pins, key: string, move: (to: number) => void): SheetOption[] {
  const row = (label: string, step: number): SheetOption => {
    const to = pinnedShownStep([...all], [...shown], key, step);
    return { label, stay: true, disabled: to === null, onPress: () => to !== null && move(to) };
  };
  return [row('Move up', -1), row('Move down', 1)];
}

export function useFileMenu(): (file: FileInMenu) => SheetOption[] {
  const change = useListChange();
  const canMove = useCapability('move-pinned-file');
  return ({ path, pinned, opened, pins }) => [
    { label: pinned ? 'Unpin' : 'Pin', onPress: () => void change('set-file-pinned', [path, !pinned]).catch(say) },
    ...(pinned && pins && canMove ? moves(pins, path, (to) => void change('move-pinned-file', [path, to]).catch(say)) : []),
    ...(opened ? [{ label: 'Remove from list', destructive: true, onPress: () => void change('remove-opened-file', [path]).catch(say) }] : []),
  ];
}

/** The menu of a project's group; null with a computer that pins none for a device. */
export function useGroupMenu(): ((group: FileGroup) => SheetOption[]) | null {
  const change = useListChange();
  const supported = useCapability('set-files-project-pinned');
  if (!supported) return null;
  return ({ key, pinned, pins }) => [{ label: pinned ? 'Unpin project' : 'Pin project to the top', onPress: () => void change('set-files-project-pinned', [key, !pinned]).catch(say) }, ...(pinned ? moves(pins, key, (to) => void change('move-pinned-files-project', [key, to]).catch(say)) : [])];
}

export type ManyFiles = { label: string; destructive?: boolean; run: () => Promise<void> };

/** What is done to all the files ticked, one after the other: the first that is refused stops the rest, and is told. */
export function useManyFiles(): (rows: readonly FileRow[]) => ManyFiles[] {
  const change = useListChange();
  const each = async (rows: readonly FileRow[], make: (path: string) => Promise<void>) => {
    try {
      for (const { file } of rows) await make(file.filePath);
    } catch (err) {
      say(err);
    }
  };
  return (rows) => {
    const loose = rows.filter(({ pinned }) => !pinned);
    const pinned = rows.filter((row) => row.pinned);
    const opened = rows.filter((row) => row.opened);
    return [
      ...(loose.length ? [{ label: 'Pin', run: () => each(loose, (path) => change('set-file-pinned', [path, true])) }] : []),
      ...(pinned.length ? [{ label: 'Unpin', run: () => each(pinned, (path) => change('set-file-pinned', [path, false])) }] : []),
      ...(opened.length ? [{ label: 'Remove from list', destructive: true, run: () => each(opened, (path) => change('remove-opened-file', [path])) }] : []),
    ];
  };
}
