// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's menu offers beyond the basics: the options, and the dialogs they open.
import type { Session } from '@/sessions/model';
import { useLaterExtra } from './useLaterExtra';
import { usePullRequestExtra } from './usePullRequestExtra';

export function useSessionExtras(session: Session | null, running: boolean) {
  const pulls = usePullRequestExtra(session);
  const later = useLaterExtra(session, running);
  return {
    options: [...pulls.options, ...later.options],
    dialogs: <>{pulls.dialog}{later.dialog}</>,
  };
}
