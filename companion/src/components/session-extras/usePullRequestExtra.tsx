// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests in a session's menu: open one, link one that the computer did not find by itself, take one away.
import { useState } from 'react';

import type { SheetOption } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import { changeLink, openSessionPullRequest, useSessionPullRequests } from '@/session-extras/pull-requests';
import type { Session } from '@/sessions/model';
import { pullRequestText } from '@axiboard/shared/session-next-step';

export function usePullRequestExtra(session: Session | null) {
  const { supported, bySession } = useSessionPullRequests();
  const [linking, setLinking] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const options: SheetOption[] = [];
  if (session && supported && session.type !== 'terminal') {
    const id = session.sessionId;
    const linked = bySession[id] ?? [];
    for (const pr of linked) {
      options.push({
        label: `Open ${pr.repo.slice(pr.repo.indexOf('/') + 1)}#${pr.number}`,
        hint: pullRequestText(pr, now),
        onPress: () => {
          void openSessionPullRequest(session, pr);
        },
      });
    }
    options.push({ label: 'Link pull request…', onPress: () => setLinking(id) });
    for (const pr of linked) {
      options.push({
        label: `Unlink ${pr.repo.slice(pr.repo.indexOf('/') + 1)}#${pr.number}`,
        onPress: () => {
          void changeLink('unlink-pull-request', id, pr.url);
        },
      });
    }
  }
  const dialog = linking ? (
    <TextPrompt
      visible
      title="Link a pull request"
      message="Address on GitHub. The pull requests that the CLI makes are linked by themselves."
      placeholder="https://github.com/owner/repo/pull/12"
      confirm="Link"
      onClose={() => setLinking(null)}
      onSubmit={(address) => {
        if (address) void changeLink('link-pull-request', linking, address);
      }}
    />
  ) : null;
  return { options, dialog };
}
