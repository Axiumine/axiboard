// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Since when the computer is not reached: what is on screen is as it was then.
import { clock } from '@/computer/connection-words';
import { useConnection } from './connection';

/** "09:12", of the moment the computer stopped answering; null while it answers, or when it never did. */
export function useAsItWasAt(): string | null {
  const since = useConnection((s) => s.offlineSince);
  return since ? clock(since) : null;
}
