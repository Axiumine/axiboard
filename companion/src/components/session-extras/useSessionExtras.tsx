// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's menu offers beyond the basics: the options, and the dialogs they open.
import type { Session } from '@/sessions/model';
import { useLaterExtra } from './useLaterExtra';

export function useSessionExtras(session: Session | null, running: boolean) {
  const later = useLaterExtra(session, running);
  return {
    options: [...later.options],
    dialogs: <>{later.dialog}</>,
  };
}
