// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { TimeoutError } from '@/remote/client';
import { useConnection } from '@/store/connection';

export const isOnline = (): boolean => useConnection.getState().status.state === 'online';

/** Why the computer could not be asked, in words for the user, whenever it is told: the connection may have gone since. An answer that did not come in time has only the name of the method. */
export function failureText(error: unknown): string {
  if (error instanceof TimeoutError) return 'The computer took too long to answer.';
  return error instanceof Error ? error.message : String(error);
}
