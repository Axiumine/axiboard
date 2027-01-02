// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Before the Chat types a message and presses Enter: the prompt of the terminal it hides may hold what was put there and
// not sent, as the comments on a diff, which would leave with it. The main process says so (app/prompt-claim.ts), the
// composer shows it (WaitingNotice.tsx), and the message goes as the user chooses, or not now.
import type { PromptWaiting } from '../../../common/ipc/diff-comments-api';
import { confirmDestructive } from '../../ui/form-dialog';
import { sendLine } from './send-line';

type Answer = 'both' | 'only' | 'no';

interface Asking extends PromptWaiting {
  answer: (answer: Answer) => void;
}

export type Ask = (sessionId: string, waiting: PromptWaiting) => Promise<Answer>;

const asking = new Map<string, Asking>();
const listeners = new Set<() => void>();

const changed = (): void => {
  for (const listener of [...listeners]) listener();
};

/** What is asked of the session's Chat now. */
export const getAsking = (sessionId: string): Asking | undefined => asking.get(sessionId);

export function subscribeAsking(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Asks over the box of the session's Chat; one asked before is left. */
const askInChat: Ask = (sessionId, waiting) =>
  new Promise((resolve) => {
    asking.get(sessionId)?.answer('no');
    asking.set(sessionId, {
      ...waiting,
      answer: (answer) => {
        asking.delete(sessionId);
        changed();
        resolve(answer);
      },
    });
    changed();
  });

/** Asks over the box; an answer counts only while `isWanted`: nothing is taken out of a prompt, or put in it, for a message that is gone. */
export const askWhile =
  (isWanted: () => boolean): Ask =>
  async (sessionId, waiting) => {
    const answer = await askInChat(sessionId, waiting);
    return isWanted() ? answer : 'no';
  };

/** For what has no Chat box to ask over: in a dialog of its own. */
export const askInDialog: Ask = async (_sessionId, { text }) => ((await confirmDestructive(`The prompt of this session holds text that was not sent: “${text}”. Continue sends it with this message.`)) ? 'both' : 'no');

/** True when a message may be typed: nothing waits in the prompt, or the user said what becomes of it. `seen`: what was chosen about. */
export async function mayMessage(sessionId: string, ask: Ask = askInChat, seen: string | null = null, drop = false): Promise<boolean> {
  const { waiting } = await window.api.claimPrompt(sessionId, seen, drop);
  if (!waiting) return true;
  const answer = await ask(sessionId, waiting);
  // With more put there meanwhile, it is asked again.
  return answer !== 'no' && (await mayMessage(sessionId, ask, waiting.text, answer === 'only'));
}

/** A message that no box holds, as an interface's: typed and sent once it may be. */
export async function sendChecked(sessionId: string, text: string, ask?: Ask): Promise<void> {
  if (await mayMessage(sessionId, ask)) await sendLine(sessionId, text);
}
