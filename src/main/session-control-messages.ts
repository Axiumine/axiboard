// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tools that start sessions (session-starts.ts) and the one that
// schedules a start (manage/schedule-task.ts) tell an agent that may not, and
// how a call ends with a sentence for the agent.
export const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
export const TURNED_OFF = 'Starting sessions is turned off for this folder.';
export const STOP_NOT_CONFIRMED = 'Axiboard could not confirm that this session stopped.';
export const NOT_IN_SQUAD = 'That session is not in your squad.';
export const CANCELLED = 'The call was cancelled.';
export const FAILED = 'Axiboard could not complete this call.';

/** A call that ends with a sentence for the agent. Any other error is a bug: it is logged. */
export class Refusal extends Error {}

export function refuse(message: string): never {
  throw new Refusal(message);
}
