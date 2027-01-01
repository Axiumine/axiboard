// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's branch changed that a person should look at: read when it is asked for, and again when a turn of the
// session ends. Not on a timer: each reading starts git over the whole change.
import type { SessionBranchReport } from '@axiboard/shared/remote/dto-agents-checks';
import { useRef } from 'react';
import type { Link } from '../../link/link';
import { useEngineEvent, useLoaded, type Loaded } from '../../ui/hooks';
import { createStore } from '../../ui/store';

/** Counts the reviews answered and the commits let land here: what shows a verdict reads it again. */
export const reviewsAsked = createStore(0);

/** Runs `again` when a turn of the session ends. */
export function useTurnEnd(sessionId: string, again: () => void): void {
  useEngineEvent(({ event, args }) => {
    if (event === 'cli-busy-state' && args[0] === sessionId && !args[1]) again();
  });
}

/** null for no session, or an engine that has no checks; '' as the repository is the one with the most to say. */
async function readBranch(link: Link, sessionId: string, repository: string): Promise<SessionBranchReport | null> {
  if (!sessionId || !link.has('get-branch-report')) return null;
  const answer = await link.request('get-branch-report', sessionId, repository || null);
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

/**
 * `stays`: the repository read first is the one read again, as in the desktop's dialog. Without it each reading takes the
 * one with the most to say, which may be another.
 */
export function useBranchReport(sessionId: string, repository = '', stays = false): Loaded<SessionBranchReport | null> {
  const seen = useRef('');
  const loaded = useLoaded(`branch:${sessionId}:${repository}`, async (link) => {
    const report = await readBranch(link, sessionId, repository || seen.current);
    if (stays && report) seen.current = report.repository;
    return report;
  });
  useTurnEnd(sessionId, loaded.reload);
  return loaded;
}
