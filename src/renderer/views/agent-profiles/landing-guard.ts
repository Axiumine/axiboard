// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge buttons of the app, where a project asks a review before landing: they say what is missing and merge only
// with the user's confirmation. The main process refuses the merge without it.
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';

/** Whether to go on with the merge of this commit. */
export async function mergeAllowed(projectId: string, folderPath: string, commit: unknown): Promise<boolean> {
  if (typeof commit !== 'string' || !commit) return true;
  const request = { projectId, folderPath, commit };
  const check = await window.api.checkAgentLanding(request);
  if (!('reason' in check)) return true;
  if (!confirmOnTarget(`${check.reason}\n\nMerge it anyway?`)) return false;
  const allowed = await window.api.allowAgentLanding(request);
  if ('error' in allowed) {
    alertOnTarget(allowed.error);
    return false;
  }
  return true;
}
