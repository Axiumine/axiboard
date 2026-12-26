// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';
import { create } from 'zustand';

import { waitForComputer } from '@/files/download';
import { transferFailures } from '@/files/transfer-text';
import { pickUploads, uploadFiles, type UploadItem } from '@/files/upload';
import type { Project } from '@/projects/model';
import { act } from '@/projects/queries';
import { ConnectionError } from '@/remote/client';
import { queryClient } from '@/remote/query';
import { ADDED_FILES_DIR } from '@axiboard/shared/overview/added-files';
import { failureText } from './failure-text';
import { readSourcesAgain } from './queries';

// Files of this device into the project's added-files/. It goes on whatever becomes of the card: the system's picker is an app
// over this one, and an upload is long enough to look at something else.

/** How many files of each project are on their way there. */
export const useAdding = create<{ byProject: Readonly<Record<string, number>> }>(() => ({ byProject: {} }));

const setAdding = (projectId: string, files: number): void => useAdding.setState(({ byProject }) => ({ byProject: { ...byProject, [projectId]: files } }));

/** Coming back from the picker the connection may still be on its way. A folder that is there already, or cannot be made, is for the upload to say. */
async function makeFolder(root: string): Promise<void> {
  try {
    await act('create-project-entry', [root, '', ADDED_FILES_DIR, 'folder']);
  } catch (error) {
    if (!(error instanceof ConnectionError)) return;
    await waitForComputer();
    await makeFolder(root);
  }
}

/** A name already there is kept beside the new one, as when files are dropped on the computer. */
export async function addFiles({ id, root }: Project, items: UploadItem[]): Promise<void> {
  if (!items.length) return;
  setAdding(id, items.length);
  try {
    const outcome = await uploadFiles(root, ADDED_FILES_DIR, items, 'keep-both', () => makeFolder(root));
    const failures = transferFailures('upload', outcome, items.length);
    if (failures) Alert.alert(failures.title, failures.detail);
  } catch (error) {
    Alert.alert('Could not add the files', failureText(error));
  }
  // The Files tab lists them the next time it is looked at.
  void queryClient.invalidateQueries({ queryKey: ['directory'] });
  await readSourcesAgain(id, ['added', 'recent']);
  setAdding(id, 0);
}

export async function pickAndAdd(project: Project): Promise<void> {
  try {
    await addFiles(project, await pickUploads('files'));
  } catch (error) {
    Alert.alert('Could not open the picker', failureText(error));
  }
}
