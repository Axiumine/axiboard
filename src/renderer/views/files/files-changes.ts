// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes the Files tab makes to its list: pinning a file or a project's
// group, moving a pinned one, taking a file off the list.
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { errorMessage } from './files-editor';
import { fileBaseName } from './not-answering';
import type { OpenedFiles } from './files-list';

type Answer = Promise<OpenedFiles | null | undefined>;

/** `apply` takes the lists as main.js returned them after a change. */
export function listChanges(apply: (state: OpenedFiles | null | undefined) => void, isPinned: (filePath: string) => boolean) {
  /** Asks main.js for a change and draws it, or says why it was not made. */
  const change = async (ask: () => Answer, failed: string): Promise<void> => {
    try { apply(await ask()); }
    catch (err) { alertOnTarget(errorMessage(err) || failed); }
  };
  return {
    toggleFilePinned: (filePath: string, pinned: boolean): Promise<void> =>
      change(() => window.api.setFilePinned(filePath, pinned), 'Could not change the pin.'),

    moveFilePinned: async (filePath: string, toIndex: number | null | undefined): Promise<void> => {
      if (toIndex === null || toIndex === undefined) return;
      await change(() => window.api.movePinnedFile(filePath, toIndex), 'Could not move the file.');
    },

    toggleProjectPinned: (key: string, pinned: boolean): Promise<void> =>
      change(() => window.api.setFilesProjectPinned(key, pinned), 'Could not change the pin.'),

    moveProjectPinned: async (key: string, toIndex: number | null | undefined): Promise<void> => {
      if (toIndex === null || toIndex === undefined) return;
      await change(() => window.api.movePinnedFilesProject(key, toIndex), 'Could not move the project.');
    },

    /**
     * As if the file had never been opened in the app. The file itself stays where
     * it is. A pinned file is unpinned too, so it asks first, unless the caller
     * already did (`confirmed`).
     */
    removeFileFromList: async (filePath: string, { confirmed = false }: { confirmed?: boolean } = {}): Promise<void> => {
      if (!confirmed && isPinned(filePath)
        && !confirmOnTarget(`“${fileBaseName(filePath)}” is pinned. Are you sure you want to remove it from the list?\n\nIt is unpinned too. The file itself stays on disk.`)) return;
      await change(() => window.api.removeOpenedFile(filePath), 'Could not remove the file from the list.');
    },
  };
}
