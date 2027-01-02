// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab asks of its opened, pinned and recent files (src/main/ipc/files.ts, src/main/opened-files.ts).
import type { OpenedFiles } from '../../../shared/src/files-sections';
import type { AddedFilesAnswer, OpenedFilesAnswer } from './files-answers';

export interface OpenedFilesApi {
  getOpenedFiles(): Promise<OpenedFiles | null>;
  addOpenedFiles(paths?: unknown): Promise<AddedFilesAnswer>;
  removeOpenedFile(filePath?: unknown): Promise<OpenedFilesAnswer>;
  setFilePinned(filePath?: unknown, pinned?: unknown): Promise<OpenedFilesAnswer>;
  movePinnedFile(filePath?: unknown, toIndex?: unknown): Promise<OpenedFilesAnswer>;
  setFilesProjectPinned(key?: unknown, pinned?: unknown): Promise<OpenedFilesAnswer>;
  movePinnedFilesProject(key?: unknown, toIndex?: unknown): Promise<OpenedFilesAnswer>;
  openFileWindow(filePath?: unknown): Promise<unknown>;
  onOpenedFilesChanged(callback: () => void): () => void;
}
