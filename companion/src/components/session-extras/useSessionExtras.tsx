// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's menu offers beyond the basics: the options, and the dialogs they open.
import type { Session } from '@/sessions/model';
import { useChangesExtra } from './useChangesExtra';
import { useContinueExtra } from './useContinueExtra';
import { useLaterExtra } from './useLaterExtra';
import { usePullRequestExtra } from './usePullRequestExtra';

export function useSessionExtras(session: Session | null, running: boolean) {
  const pulls = usePullRequestExtra(session);
  const changes = useChangesExtra(session);
  const next = useContinueExtra(session);
  const later = useLaterExtra(session, running);
  return {
    options: [...next.options, ...changes.options, ...pulls.options, ...later.options],
    dialogs: (
      <>
        {next.dialog}
        {changes.dialog}
        {pulls.dialog}
        {later.dialog}
      </>
    ),
  };
}
