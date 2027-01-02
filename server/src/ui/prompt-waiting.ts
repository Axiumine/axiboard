// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Before a message is typed into a session and sent: the prompt of its terminal may hold what was put there and not sent,
// as the comments on a diff, which would leave with it. What is there is shown, and the user chooses.
//
//   if (await sendMessage(typist, into, messageLine(text)))      // as sendInto, but asks first
//
import type { PromptWaiting } from '../../../src/common/ipc/diff-comments-api';
import type { Dialogs } from './contract';
import { plainText } from './plain-text';
import { sendInto, type Into, type Line, type Typist } from './session-input';

const both = (text: string): string => `The prompt of this session holds text that was not sent:\n\n${plainText(text)}\n\nSend it with your message?`;

const ONLY = '"Send only mine" takes that text out of the prompt first, and does not send it. Comments stay in their list.';

/** One question with the desktop's choices. 'both' or 'only' as the user chose; null for not now, as on Escape. */
async function ask(dialogs: Dialogs, { text, canDrop }: PromptWaiting): Promise<'both' | 'only' | null> {
  const chose = { only: false };
  const alone = {
    label: 'Send only mine',
    take: () => {
      chose.only = true;
    },
  };
  // Only where the text that waits is all that is in the prompt can it be taken out.
  const said = canDrop ? `${both(text)}\n\n${ONLY}` : both(text);
  const other = canDrop ? alone : undefined;
  if (await dialogs.confirm({ title: 'Send what waits in the prompt too?', text: said, yes: 'Send both', no: 'Not now', other, danger: true, allows: true })) return 'both';
  return chose.only ? 'only' : null;
}

/** True when a message may be typed: nothing waits in the prompt, or the user said what becomes of it. `seen`: what was chosen about. */
async function mayMessage(typist: Typist, into: Into, seen: string | null = null, drop = false): Promise<boolean> {
  // Read each time: the session may have another id once the user answered.
  const { waiting } = await typist.link.computer('claim-prompt', into.current, seen, drop);
  if (!waiting) return true;
  const answer = await ask(typist.dialogs, waiting);
  // With more put there meanwhile, it is asked again.
  return answer !== null && (await mayMessage(typist, into, waiting.text, answer === 'only'));
}

/**
 * Types a message and presses Enter, asking first when the prompt holds text that was not sent. The prompt is claimed
 * only for a session that may be typed into: none of its text is touched for one that asks something.
 */
export function sendMessage(typist: Typist, into: Into, line: Line, wait?: (ms: number) => Promise<unknown>): Promise<boolean> {
  return sendInto(typist, into, { ...line, before: () => mayMessage(typist, into) }, wait);
}
