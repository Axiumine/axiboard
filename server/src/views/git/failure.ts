// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view does with something that did not go through.
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

/** Runs something and says why it did not work under `title`. Answers whether it did. */
export async function attempt(dialogs: Dialogs, title: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    dialogs.notice(`${title}: ${messageOf(error)}`, 'error');
    return false;
  }
}

/** The error an answer of the engine carries, as an exception. */
export function refused<T>(answer: T, otherwise = 'That did not work'): T {
  if (answer && typeof answer === 'object') {
    const { ok, error } = answer as { ok?: unknown; error?: unknown };
    if (typeof error === 'string' && error) throw new Error(error);
    if (ok === false) throw new Error(otherwise);
  }
  return answer;
}
