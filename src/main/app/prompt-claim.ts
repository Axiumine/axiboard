// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Chat asks before it types a message (the 'claim-prompt' channel): it hears what waits in the prompt, and once the
// user chose, the message has its turn, after that text or with that text taken out first (app/prompt-line.ts).
import { clearKeys } from '../../../shared/src/tui-prompt-reader';
import { claimPrompt, isAsking, type Waiting } from './prompt-line';
import { writePty } from './pty-guard';

/** The CLI takes the keys that clear its box, or break its line, before the ones that write the message. */
const BEFORE_MESSAGE_MS = 60;
/** After what waits, the message starts on a line of its own. */
const OWN_LINE = '\u001b[200~\n\u001b[201~';

interface Claimed {
  exited?: boolean;
  realSessionId?: string;
  pty: { write(data: string): void };
}

interface PromptClaimDeps {
  activeSessions: Map<string, Claimed>;
  squadDelivery: { onUserInput(sessionId: string, data: string): void };
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function sessionOf(activeSessions: PromptClaimDeps['activeSessions'], id: unknown): [string, Claimed] | null {
  for (const [key, session] of activeSessions) if (!session.exited && (session.realSessionId || key) === id) return [id, session];
  return null;
}

/** Takes the draft out of the prompt, or puts the message after it; nothing with no draft, or while the CLI asks. */
async function before(deps: PromptClaimDeps, [id, session]: [string, Claimed], draft: string, drop: boolean): Promise<void> {
  if (!draft || isAsking(session) || !writePty(session, drop ? clearKeys(draft) : OWN_LINE)) return;
  // The prompt is empty again: a squad's line may come in once the message is out.
  if (drop) deps.squadDelivery.onUserInput(id, '\u0015');
  await pause(BEFORE_MESSAGE_MS);
}

/** `seen`: the draft the user chose about; `drop`: to send without it. */
export async function claimForMessage(deps: PromptClaimDeps, sessionId: unknown, seen: unknown, drop: unknown): Promise<{ waiting: Waiting | null }> {
  const found = sessionOf(deps.activeSessions, sessionId);
  if (!found) return { waiting: null };
  const claim = claimPrompt(found[1], typeof seen === 'string' ? seen : null, drop === true);
  if (claim.waiting) return { waiting: claim.waiting };
  await before(deps, found, claim.draft, drop === true);
  return { waiting: null };
}
