// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A start asked of main that throws, answered as one that failed: every caller that makes a terminal and then awaits
// its start goes through here (open-session.ts, views/dialogs/session-launch.ts, views/session-window/host.ts).
import { fieldsOf } from '../../../common/unknown-values';
import { reportError } from '../report-error';

/** The fields of main's answer to a start that say how it went. */
export interface StartAnswer {
  ok?: boolean;
  error?: string;
}

/** How a start went, from what nothing has typed: its `ok` and `error` as far as they are what they should be. */
export function startAnswerIn(value: unknown): StartAnswer {
  const { ok, error } = fieldsOf(value);
  const answer: StartAnswer = {};
  if (typeof ok === 'boolean') answer.ok = ok;
  if (typeof error === 'string') answer.error = error;
  return answer;
}

/** The terminal a start was made for (what saying its failure needs). */
export interface StartedTerminal {
  terminal: { write(text: string): void };
  closed?: boolean;
}

/** Says in its terminal why a start failed, and marks it closed: a click on its session then starts it again. */
export function sayStartFailed(entry: StartedTerminal, result: StartAnswer): void {
  entry.terminal.write(`\r\nError: ${result.error}\r\n`);
  entry.closed = true;
}

/**
 * What main answers to open-terminal. A start that throws is answered as one that failed (and reported): the
 * terminal made for it then shows the error and is marked closed, as for any start that fails, and a click on the
 * session starts it again. Left to throw, it would leave a terminal that a click only shows again.
 */
export function answerOfStart<T extends StartAnswer | undefined>(start: () => Promise<T>): Promise<T>;
export async function answerOfStart(start: () => Promise<StartAnswer | undefined>): Promise<StartAnswer | undefined> {
  try {
    return await start();
  } catch (error) {
    reportError('step', error, 'open the terminal');
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
