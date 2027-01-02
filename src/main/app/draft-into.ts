// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Puts a draft in the terminal of a session: a paste with no Enter, for the user to read and send. The answer of an
// agent, the weaker tests of a branch and the comments on a diff all come through here.
//
// Nothing may send it but the user. Who sends a message types it and presses Enter a moment later: 80 ms (a squad's
// line, Send now, the Chat) or 300 ms (the Chat, with files). The session still looks idle in between, and a draft
// pasted there would leave with that Enter. So the draft waits until nothing was written in that terminal for longer
// than that, and only then the session is looked at again: with the message sent it is at work, and the draft refused.
// A message that has begun and whose Enter has not come, as from a phone far away, is waited for too, and what was put
// is kept, for a Chat to show before it sends (prompt-line.ts).
import { paste } from '../../../shared/src/chat/answer-keys';
import type { DraftInto, DraftPut } from '../draft-put';
import { holdDraft, isMessageComing, wouldBeAlone } from './prompt-line';
import { lastWriteAt, writePty } from './pty-guard';
import { liveSessionOf, type TypeIntoSessionDeps } from './terminal-io';

const QUIET_MS = 400;
/** With text in the prompt, which may be a message of the Chat: a window out of sight has its timers run once a second. */
const QUIET_AFTER_TEXT_MS = 1200;
/** In all: a terminal written to for longer than this gets no draft. */
const MOST_MS = 2000;
/** A wait that ends this much later than it should: the process was held, and may have an Enter it has not read yet. */
const LATE_MS = 100;
/** How often a message on its way is looked at for its Enter. */
const LOOK_MS = 100;

export interface DraftIntoDeps {
  activeSessions: TypeIntoSessionDeps['activeSessions'];
  delivery: { canSendNow(sessionId: string): string | null; onUserInput(sessionId: string, data: string): void };
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function createDraftInto({ activeSessions, delivery }: DraftIntoDeps): DraftInto {
  const isThere = (id: string, session: ReturnType<typeof liveSessionOf>): boolean => liveSessionOf(activeSessions, id) === session && delivery.canSendNow(id) !== 'not-ready';

  /** How long the terminal must still be left alone; `held`: when this process last started to run again. */
  function msLeft(id: string, session: object, held: number): number {
    const quiet = delivery.canSendNow(id) === 'has-draft' ? QUIET_AFTER_TEXT_MS : QUIET_MS;
    const left = Math.ceil(quiet - (performance.now() - Math.max(held, lastWriteAt(session))));
    return isMessageComing(session) ? Math.max(left, LOOK_MS) : left;
  }

  function put(id: string, session: Parameters<typeof writePty>[0], text: string): DraftPut {
    const isAdded = delivery.canSendNow(id) === 'has-draft';
    const isAlone = wouldBeAlone(session);
    const data = paste(text);
    if (!writePty(session, data)) return 'not-ready';
    holdDraft(session, text, isAlone);
    // It is a draft now: a squad's line must not join it (send-now.ts).
    delivery.onUserInput(id, data);
    return isAdded ? 'added' : 'put';
  }

  return async function draftInto(id, text) {
    const session = liveSessionOf(activeSessions, id);
    const start = performance.now();
    let held = -Infinity;
    // Each time around, what is read and what is written are one step: nothing else runs in between.
    while (session && isThere(id, session)) {
      const now = performance.now();
      const left = msLeft(id, session, held);
      if (left <= 0) return put(id, session, text);
      if (now - start + left > MOST_MS) return 'typing';
      await pause(left);
      if (performance.now() - now > left + LATE_MS) held = performance.now();
    }
    return 'not-ready';
  };
}
