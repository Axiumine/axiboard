// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Adding the files dropped on the sidebar to the Files tab's list, and saying what was not taken (files-view.tsx
// opens the ones that were).
import { alertOnTarget } from '../../ui/overlay-target';
import { errorMessage } from './files-editor';
import { fileBaseName } from './not-answering';
import type { AddedFilesAnswer } from '../../../common/ipc/files-answers';

/** Main's answer to adding the files; null, once it is said, when the call failed. */
export async function addDroppedFiles(paths: string[]): Promise<AddedFilesAnswer> {
  try {
    return await window.api.addOpenedFiles(paths);
  } catch (err) {
    alertOnTarget(errorMessage(err) || 'Could not open the files.');
    return null;
  }
}

/** Says which of the files could not be opened, and why. */
export function sayRejected({ rejected }: NonNullable<AddedFilesAnswer>): void {
  if (!rejected?.length) return;
  const lines = rejected.map((r) => `${fileBaseName(r.filePath)}: ${r.reason}`);
  alertOnTarget(`${lines.length === 1 ? 'This item' : 'These items'} could not be opened:\n\n${lines.join('\n')}`);
}
