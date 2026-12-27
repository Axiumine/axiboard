// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's opened and pinned files (opened-files.ts). Opened: files dropped on the sidebar
// (files-drop.js). Pinned: any file of the tab, kept at its top in the order the user gives; its
// project groups can be too. Moved from main.ts unchanged.

import os from 'os';
import * as openedFiles from '../opened-files';
import { createOpenedIndex } from '../opened-files-index';

type OpenedFilesState = ReturnType<typeof openedFiles.normalizeOpenedFiles>;

export interface OpenedFilesStateDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  deleteSearchType: (type: string) => void;
  upsertSearchEntries: Parameters<typeof createOpenedIndex>[0]['upsertSearchEntries'];
}

export function createOpenedFilesState({ getSetting, setSetting, emit, deleteSearchType, upsertSearchEntries }: OpenedFilesStateDeps) {
  const readOpenedFilesState = () => openedFiles.normalizeOpenedFiles(getSetting(openedFiles.OPENED_FILES_SETTING));

  /** Every listed file looked up off the main thread (file-lookup.ts); the lists as they are once it is done. */
  function describeOpenedFilesState() {
    return openedFiles.describeOpenedFiles(readOpenedFilesState, { home: os.homedir() });
  }

  /** The text of the opened files in the search index, read off the main thread (opened-files-index.ts). */
  const indexOpenedFiles = createOpenedIndex({ deleteSearchType, upsertSearchEntries });

  function saveOpenedFilesState(state: OpenedFilesState, { reindex = false }: { reindex?: boolean } = {}) {
    setSetting(openedFiles.OPENED_FILES_SETTING, state);
    if (reindex) void indexOpenedFiles(state);
    emit('pinned-files-changed');
    return describeOpenedFilesState();
  }

  return { readOpenedFilesState, describeOpenedFilesState, indexOpenedFiles, saveOpenedFilesState };
}
