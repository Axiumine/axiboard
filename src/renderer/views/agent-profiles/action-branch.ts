// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The branch an action's {{branch}} says: of the folder the session starts in, else, as a project's own folder is in no
// repository, of the first attached one that is.
import { app } from '../../app/shell/state';

export { branchWords } from '../../../../shared/src/agents-actions-text';

async function branchOf(path: string): Promise<string> {
  try {
    return (await window.api.getFolderGitStatus(path))?.branch ?? '';
  } catch {
    return '';
  }
}

/** '' when no folder is on a branch. */
export async function actionBranch(projectPath: string, projectId: string | null | undefined): Promise<string> {
  const folders = app.cachedProjectTree.projects.find((project) => project.id === projectId)?.folders ?? [];
  for (const path of [projectPath, ...folders.map((folder) => folder.path)]) {
    const branch = await branchOf(path);
    if (branch) return branch;
  }
  return '';
}
