// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ConnectionError } from '@/remote/client';
import { useConnection } from '@/store/connection';

export const isOnline = (): boolean => useConnection.getState().status.state === 'online';

/** Why the computer could not be asked, in words for the user: with the connection still there no answer came in time, and the error has the name of the method. */
export function failureText(error: unknown): string {
  if (error instanceof ConnectionError && isOnline()) return 'The computer took too long to answer.';
  return error instanceof Error ? error.message : String(error);
}
