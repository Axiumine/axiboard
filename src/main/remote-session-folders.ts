// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders of the lists of sessions, from a paired device: one added (the desktop's Add Folder), which brings back a
// hidden one too, and one hidden (Hide Folder, Hide worktree). Hiding deletes no file of a session.
//
// A folder is asked off the main thread first (remote-folder-probe.ts): one on a drive that is gone would hold the app.

import { fieldsOf } from '../common/unknown-values';
import { allow } from './remote-api';
import { isPath } from './remote-checks';
import { folderAnswers } from './remote-folder-probe';

allow('add-project', [isPath], { local: true });
allow('remove-project', [isPath], { local: true });

export type FolderChannel = 'add-project' | 'remove-project';

/** Done, or why not: of a handler's answer a device is told nothing else. */
export function doneOrWhy(answer: unknown): { ok: true } | { error: string } {
  const { error } = fieldsOf(answer);
  return typeof error === 'string' && error ? { error } : { ok: true };
}

/** The local methods for createRemoteApi, over the window's handlers (`change`). */
export function createSessionFolders({ change, answers = folderAnswers }: { change: (channel: FolderChannel, folder: string) => unknown; answers?: (folder: string) => Promise<boolean> }) {
  return {
    'add-project': async (_client: unknown, folder: string) => {
      if (!(await answers(folder))) return { error: 'This folder is not answering: is its drive or server connected?' };
      return doneOrWhy(await change('add-project', folder));
    },
    'remove-project': async (_client: unknown, folder: string) => doneOrWhy(await change('remove-project', folder)),
  };
}
