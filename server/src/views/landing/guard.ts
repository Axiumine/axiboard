// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge entries, where a project asks a review before landing: they say what is missing and what to do, and merge
// only with the user's yes, as the desktop's buttons do. The engine refuses the merge without it.
import { COMMIT_UNREAD, mergeAnywayQuestion, REVIEW_MISSING } from '@axiboard/shared/agents-quality-words';
import type { AgentLandingCheck, AgentLandingRequest } from '@axiboard/shared/remote/dto-agents-review';
import type { Link } from '../../link/link';
import { accepted, attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

export interface Landing {
  readonly projectId: string;
  readonly folder: string;
  /** The commit to merge, '' when the page does not know it. */
  readonly commit: string;
}

/** What the engine finds of a commit; one it cannot judge is thrown, and is no yes. */
async function checkOf(link: Link, request: AgentLandingRequest): Promise<AgentLandingCheck> {
  const check = await link.request('check-agent-landing', request);
  if ('error' in check) throw new Error(check.error);
  return check;
}

/** Asks about the commit and, where there is no pass, the user. null is a no. */
async function asked({ link, dialogs }: Asking, request: AgentLandingRequest): Promise<string | null> {
  const check = await checkOf(link, request);
  if (!('reason' in check)) return request.commit;
  if (!(await dialogs.confirm({ title: 'Merge without the review?', text: plainText(mergeAnywayQuestion(check.reason)), yes: 'Merge anyway', danger: true, allows: true }))) {
    dialogs.notice(REVIEW_MISSING, 'error');
    return null;
  }
  accepted(await link.request('allow-agent-landing', request));
  return request.commit;
}

/** The last commit, read for a page that does not know it: only where a rule asks about one. */
async function commitOf({ link }: Asking, request: AgentLandingRequest, readHead: () => Promise<unknown>): Promise<string | null> {
  const check = await checkOf(link, request);
  if (!('needsCommit' in check)) return '';
  const head = await readHead();
  if (typeof head !== 'string' || !head) throw new Error(COMMIT_UNREAD);
  return head;
}

/**
 * The commit to merge, '' when none is known and no rule asks for one; null when the merge is not to be made. With a
 * commit read here the merge is for the one that was asked about, and no later one.
 */
export async function landingAllowed(asking: Asking, { projectId, folder, commit }: Landing, readHead: () => Promise<unknown>): Promise<string | null> {
  let allowed: string | null = null;
  // An answer that could not be given is not a yes.
  await attempt(asking.dialogs, async () => {
    const request = { projectId, folderPath: folder, commit };
    const known = commit || (await commitOf(asking, request, readHead));
    allowed = known ? await asked(asking, { ...request, commit: known }) : known;
  });
  return allowed;
}
