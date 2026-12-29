// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change asked of the engine: what it refuses is told to the user in its own words.
import type { Dialogs } from './contract';
import { messageOf } from './hooks';

/** Runs a change and says why when it was not done. True when it was. */
export async function attempt(dialogs: Dialogs, work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return false;
  }
}

/** An answer as it is, or the words it refuses with thrown: many methods answer `{ error }` or `{ ok: false }` and do not reject. */
export function accepted<T>(answer: T, otherwise = 'That did not work.'): Exclude<T, { error: string } | null | undefined> {
  const { ok, error } = (answer ?? {}) as { ok?: unknown; error?: unknown };
  if (typeof error === 'string' && error) throw new Error(error);
  if (answer === null || answer === undefined || ok === false) throw new Error(otherwise);
  return answer as Exclude<T, { error: string } | null | undefined>;
}
