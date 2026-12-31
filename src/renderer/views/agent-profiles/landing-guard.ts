// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge buttons of the app, where a project asks a review before landing: they say what is missing and merge only
// with the user's confirmation. The main process refuses the merge without it.
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import type { AgentLandingRequest } from '../../../common/ipc/agents-review-api';
import { textOr } from '../../../common/unknown-values';

/** The commit to merge, '' when none is known and no rule asks for one; or why not to merge. */
export type LandingAnswer = { commit: string } | { refused: string };

const MISSING = 'Not merged: the review is missing.';
const UNREAD = 'Not merged: the last commit could not be read. Reload the page and try again.';

/** Asks about the commit and, where there is no pass, the user. */
async function asked(request: AgentLandingRequest): Promise<LandingAnswer> {
  const check = await window.api.checkAgentLanding(request);
  // Only a project with rules gets here: an answer that could not be given is not a yes.
  if ('error' in check) return { refused: check.error };
  if (!('reason' in check)) return { commit: request.commit };
  if (!confirmOnTarget(`${check.reason}\n\nMerge it anyway?`)) return { refused: MISSING };
  const allowed = await window.api.allowAgentLanding(request);
  if (!('error' in allowed)) return { commit: request.commit };
  alertOnTarget(allowed.error);
  return { refused: MISSING };
}

/**
 * Whether to go on with a merge. `readHead` reads the last commit for a page that does not know it, when a rule asks
 * about one: the merge is then for the commit that was asked about, and no later one.
 */
export async function mergeAllowed(projectId: string, folderPath: string, commit: unknown, readHead: () => Promise<unknown>): Promise<LandingAnswer> {
  const request = { projectId, folderPath, commit: textOr(commit, '') };
  if (!request.commit) {
    const check = await window.api.checkAgentLanding(request);
    if (!('needsCommit' in check)) return 'error' in check ? { refused: check.error } : { commit: '' };
    request.commit = textOr(await readHead(), '');
    if (!request.commit) return { refused: UNREAD };
  }
  return asked(request);
}
