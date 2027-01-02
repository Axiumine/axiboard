// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view does with something that did not go through.
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { outputText } from '../../ui/plain-text';

/** Runs something and says why it did not work under `title`. Answers whether it did. */
export async function attempt(dialogs: Dialogs, title: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    const why = messageOf(error);
    // The engine's own words may begin as the title does: said once. What a server or a hook wrote may be in it.
    dialogs.notice(outputText(why.startsWith(title) ? why : `${title}: ${why}`), 'error');
    return false;
  }
}

/** How many lines of a long failure a notice says. */
const NOTICE_LINES = 4;

/** The last lines of what went wrong, which say why: a hook may print thousands before them. */
export const lastLines = (text: string): string =>
  text
    .split('\n')
    .filter((line) => line.trim())
    .slice(-NOTICE_LINES)
    .join('\n');

/** The error an answer of the engine carries, as an exception. */
export function refused<T>(answer: T, otherwise = 'That did not work'): T {
  if (answer && typeof answer === 'object') {
    if ('error' in answer && typeof answer.error === 'string' && answer.error) throw new Error(answer.error);
    if ('ok' in answer && answer.ok === false) throw new Error(otherwise);
  }
  return answer;
}
