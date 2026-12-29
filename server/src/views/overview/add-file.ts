// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Added Files": a file of this computer copied into the project, as dropping it on the desktop does.
import { COPIED_TEXT } from '@axiboard/shared/overview/added-files';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { act } from '../../ui/act';
import type { Shell } from '../../ui/hooks';
import { expandHome } from '../activity/history';

/** Asks which file and copies it; false when the user leaves it. */
export async function addFile({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, projectId: string): Promise<boolean> {
  const asked = (await dialogs.prompt({ title: 'Add a file to the project', label: 'Path of the file. It is copied into added-files/.' }))?.trim();
  if (!asked) return false;
  const file = expandHome(asked);
  const bytes = await readFile(file);
  await act(link, 'add-project-file-bytes', projectId, path.basename(file), bytes.toString('base64'));
  dialogs.notice(COPIED_TEXT);
  return true;
}
