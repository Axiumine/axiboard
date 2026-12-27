// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request of a session, on its row and its card: its number in the
// colour of its state, with a cross when something must be mended. The tooltip
// says the rest; a click opens it on GitHub.
import type { MouseEvent, ReactElement } from 'react';
import { mainPullRequest, pullRequestShort, pullRequestText, toneOf } from '../../../shared/src/session-next-step';
import { useSessionPullRequests } from '../state/session-pull-requests';

export function PullRequestMark({ sessionId }: Readonly<{ sessionId: string | (() => string) }>): ReactElement | null {
  const all = useSessionPullRequests(sessionId);
  const main = mainPullRequest(all);
  if (!main) return null;
  const now = Date.now();
  // The one that is shown comes first in the tooltip too.
  const title = [main, ...all.filter((pr) => pr !== main)].map((pr) => pullRequestText(pr, now)).join('\n');
  const open = (e: MouseEvent): void => {
    e.stopPropagation();
    void window.api.openExternal(main.url);
  };
  return (
    <button type="button" className={`pr-mark is-${toneOf(main)}`} title={title} aria-label={`Pull request ${title}`} onClick={open}>
      {pullRequestShort(all)}
    </button>
  );
}
