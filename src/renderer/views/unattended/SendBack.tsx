// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send back to <agent>": on the row of a session whose pull request has failed checks. The session that wrote the code
// gets the failed checks and the comments; the push stays yours.
import { useSyncExternalStore } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import type { SessionPullRequest } from '../../../../shared/src/session-next-step';
import { fieldsOf } from '../../../common/unknown-values';
import { useSessionPullRequests } from '../../state/session-pull-requests';
import { alertOnTarget } from '../../ui/overlay-target';
import { changing } from '../agent-profiles/agent-changes';

const FAILED = new Set<unknown>(['FAILURE', 'ERROR']);

/** The open pull request whose checks failed, if any. */
export const failedPullRequest = (pulls: readonly SessionPullRequest[]): SessionPullRequest | undefined => pulls.find((pr) => FAILED.has(pr.checks) && (pr.state ?? 'OPEN') === 'OPEN');

/** The sessions being sent to: reading the checks takes seconds, and a second press must not send them twice. */
const sending = new Set<string>();
const watchers = new Set<() => void>();

const watch = (changed: () => void): (() => void) => {
  watchers.add(changed);
  return () => {
    watchers.delete(changed);
  };
};

const tellWatchers = (): void => {
  for (const changed of watchers) changed();
};

export async function sendBack(sessionId: string, url: string): Promise<void> {
  if (sending.has(sessionId)) return;
  sending.add(sessionId);
  tellWatchers();
  try {
    if (await changing(() => window.api.sendBackPullRequest(sessionId, url))) alertOnTarget('Sent: the session has the failed checks and the comments.');
  } finally {
    sending.delete(sessionId);
    tellWatchers();
  }
}

export function SendBackButton({ sessionId, session }: Readonly<{ sessionId: string; session: object | undefined }>): ReactElement | null {
  const failed = failedPullRequest(useSessionPullRequests(sessionId));
  const { agentName } = fieldsOf(session);
  const isSending = useSyncExternalStore(watch, () => sending.has(sessionId));
  if (!failed || typeof agentName !== 'string' || !agentName) return null;
  const title = `Send back to ${agentName}: the failed checks of #${failed.number} and its comments go to the session that wrote the code`;
  const onClick = (event: MouseEvent): void => {
    event.stopPropagation();
    void sendBack(sessionId, failed.url);
  };
  return (
    <button type="button" className="agp-send-back" title={title} aria-label={title} disabled={isSending} onClick={onClick}>
      {isSending ? 'Sending…' : 'Send back'}
    </button>
  );
}
