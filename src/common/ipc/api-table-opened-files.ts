// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the files opened in the Files tab, pinned and recent, a part of API_TABLE (api-table.ts).
// Their types are in opened-files-api.d.ts.

export const OPENED_FILES_TABLE = {
  getOpenedFiles: { kind: 'invoke', channel: 'get-opened-files', args: [] },
  addOpenedFiles: { kind: 'invoke', channel: 'add-opened-files', args: ['paths'] },
  removeOpenedFile: { kind: 'invoke', channel: 'remove-opened-file', args: ['filePath'] },
  setFilePinned: { kind: 'invoke', channel: 'set-file-pinned', args: ['filePath', 'pinned'] },
  movePinnedFile: { kind: 'invoke', channel: 'move-pinned-file', args: ['filePath', 'toIndex'] },
  setFilesProjectPinned: { kind: 'invoke', channel: 'set-files-project-pinned', args: ['key', 'pinned'] },
  movePinnedFilesProject: { kind: 'invoke', channel: 'move-pinned-files-project', args: ['key', 'toIndex'] },
  openFileWindow: { kind: 'invoke', channel: 'open-file-window', args: ['filePath'] },
  onOpenedFilesChanged: { kind: 'on', channel: 'opened-files-changed', args: [] },
} as const;
