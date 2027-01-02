// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Added Files": a file of this computer copied into the project, as dropping it on the desktop does, of any size.
import { COPIED_TEXT } from '@axiboard/shared/overview/added-files';
import { accepted } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { expandHome } from '../activity/history';

/** Asks which file and copies it; false when the user leaves it. What was not copied is thrown, in the engine's words. */
export async function addFile({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, projectId: string): Promise<boolean> {
  const asked = (await dialogs.prompt({ title: 'Add a file to the project', verb: 'add', label: 'Path of the file. It is copied into added-files/.' }))?.trim();
  if (!asked) return false;
  const { errors = [] } = accepted(await link.computer('add-project-files', projectId, [expandHome(asked)]));
  if (errors.length) throw new Error(errors.join('; '));
  dialogs.notice(COPIED_TEXT);
  return true;
}
