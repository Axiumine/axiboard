// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the terminal of a session shows something else where the CLI's prompt goes, such as a menu, which would take a
// message as its answer. The Chat of a paired device asks before it sends one, as the Chat here looks at the terminal
// (renderer/views/prompt-improver/hides-prompt.ts). Nothing of what is on the screen goes to the device.
import { allow } from './remote-api';
import { isString } from './remote-checks';

/** A session as far as this reads it. */
interface LookedAt {
  exited?: boolean;
  isPlainTerminal?: boolean;
  runtime?: string | null;
}

interface LookRequest {
  how: 'look';
  sessionId: string;
  cli: string;
  text: string;
  readText: string;
  readConfident: boolean;
}

export interface LookAtPromptDeps {
  sessionOf: (sessionId: string) => LookedAt | undefined;
  /** Asks the window that has the terminal (prompt-improver-windows.ts). */
  inTerminal: (request: LookRequest) => Promise<{ ok?: boolean; error?: string }>;
}

/** Only when it is sure: a terminal that no window can read holds no message back, here or there. */
async function isHidden({ sessionOf, inTerminal }: LookAtPromptDeps, sessionId: string): Promise<boolean> {
  const session = sessionOf(sessionId);
  // A plain terminal has no box that could be missing.
  if (!session || session.exited || session.isPlainTerminal) return false;
  const { ok, error } = await inTerminal({ how: 'look', sessionId, cli: session.runtime ?? 'claude', text: '', readText: '', readConfident: false });
  return ok !== true && error === 'none';
}

/** Let the paired devices ask it. */
export function offerLookAtPrompt(deps: LookAtPromptDeps): void {
  allow('look-at-prompt', [isString(200)], { local: true, run: async (_client: unknown, sessionId: string) => ({ isHidden: await isHidden(deps, sessionId) }) });
}
