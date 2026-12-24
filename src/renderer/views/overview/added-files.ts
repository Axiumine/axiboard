// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copies the files dropped on the Overview's widget into the project's added-files/, as the panel of the project page does.
import { textIn } from '../../../common/unknown-values';
import { alertOnTarget } from '../../ui/overlay-target';
import { more } from '../project-page/tabs-page';
import type { PProject } from '../projects/types';
import { readSourcesAgain } from './use-sources';

export async function addFiles(project: PProject, paths: readonly string[]): Promise<void> {
  const answer = await window.api.addProjectFiles(project.id, [...paths]).catch((err: unknown) => ({ ok: false, error: textIn(err), errors: [] }));
  if (!answer?.ok) {
    alertOnTarget(answer?.error || 'Could not add the files.');
    return;
  }
  // The Files tab lists them the next time it is drawn.
  more.filesState(project, project.root).cache.clear();
  await readSourcesAgain(project.id, ['added', 'recent']);
  if (answer.errors?.length) alertOnTarget(`Some items could not be added:\n\n${answer.errors.join('\n')}`);
}
