// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Since when the computer is not reached: what is on screen is as it was then.
import { clock } from '@/computer/connection-words';
import { useConnection } from './connection';

/** "09:12", of the moment the connection went; null while it is there or was never. */
export function useAsItWasAt(): string | null {
  const since = useConnection((s) => s.offlineSince);
  return since === null ? null : clock(since);
}
