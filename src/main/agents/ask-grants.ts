// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reading of one session that a prepared ask gives its agent, for a paired device. A window starts the session with
// the options of prepareAgentAsk as they are; a device may not say which session is read (remote-launch.ts drops it), so
// what was prepared is kept here, and only the start of that very first message by that agent takes it, once.

import { fieldsOf } from '../../common/unknown-values';

const KEPT = 8;
const FOR_MS = 10 * 60_000;

interface Grant {
  profileId: string;
  sessionId: string;
  until: number;
}

/** By the first message of the session. */
const grants = new Map<string, Grant>();

export function keepReading(prompt: string, { profileId, sessionId }: Omit<Grant, 'until'>, now: number = Date.now()): void {
  // One prepared again is the newest, so the last to be dropped.
  grants.delete(prompt);
  grants.set(prompt, { profileId, sessionId, until: now + FOR_MS });
  const oldest = grants.keys().next().value;
  if (grants.size > KEPT && oldest !== undefined) grants.delete(oldest);
}

const promptOf = (spec: unknown): string => {
  const { initialPrompt, options } = fieldsOf(spec);
  return String(initialPrompt || fieldsOf(options).initialPrompt);
};

/** What the computer adds to a device's start: the session the ask was prepared to read, when this is that start. */
export function takeReading(spec: unknown, now: number = Date.now()): { continueFrom?: string } {
  const { mode, options } = fieldsOf(spec);
  const { agentProfileId, agentHow } = fieldsOf(options);
  const prompt = promptOf(spec);
  const grant = grants.get(prompt);
  if (!grant || mode !== 'new' || agentHow !== 'asked' || agentProfileId !== grant.profileId) return {};
  grants.delete(prompt);
  return grant.until < now ? {} : { continueFrom: grant.sessionId };
}

/** Starts with the reading that was prepared for this start. One that does not start leaves it for the next try, until its time is over. */
export async function startReading<R>(spec: unknown, start: (reading: { continueFrom?: string }) => R | Promise<R>): Promise<R> {
  const prompt = promptOf(spec);
  const grant = grants.get(prompt);
  const reading = takeReading(spec);
  let failed = true;
  try {
    const result = await start(reading);
    failed = !!fieldsOf(result).error;
    return result;
  } finally {
    if (failed && grant && reading.continueFrom) grants.set(prompt, grant);
  }
}
