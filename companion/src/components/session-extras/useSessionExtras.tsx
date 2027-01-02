// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's menu offers beyond the basics: the options, and the dialogs they open.
import { Fragment } from 'react';

import { useAskExtra } from '@/components/agents/ask/useAskExtra';
import { useAwayExtra } from '@/components/agents/away/useAwayExtra';
import { useLearnExtra } from '@/components/agents/learn/useLearnExtra';
import { useQualityExtra } from '@/components/agents/quality/useQualityExtra';
import type { Session } from '@/sessions/model';
import { useChangesExtra } from './useChangesExtra';
import { useContinueExtra } from './useContinueExtra';
import { useLaterExtra } from './useLaterExtra';
import { useLaunchesExtra } from './useLaunchesExtra';
import { usePullRequestExtra } from './usePullRequestExtra';

export function useSessionExtras(session: Session | null, running: boolean) {
  const pulls = usePullRequestExtra(session);
  const changes = useChangesExtra(session);
  const next = useContinueExtra(session);
  const later = useLaterExtra(session, running);
  const launches = useLaunchesExtra(session);
  // Of the agents: ask one, learn from the session, judge its work, send it back.
  const agents = [useAskExtra(session), useLearnExtra(session), useQualityExtra(session), useAwayExtra(session)];
  return {
    options: [...launches.options, ...next.options, ...changes.options, ...pulls.options, ...agents.flatMap((part) => part.options), ...later.options],
    dialogs: (
      <>
        {launches.dialog}
        {next.dialog}
        {changes.dialog}
        {pulls.dialog}
        {later.dialog}
        {agents.map((part, at) => (
          <Fragment key={at}>{part.dialog}</Fragment>
        ))}
      </>
    ),
  };
}
