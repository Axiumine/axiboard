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

const ONLY = 'The text that waits is taken out of the prompt first, and is not sent. Comments stay in their list.';

/** 'both' or 'only' as the user chose; null for not now. */
async function ask(dialogs: Dialogs, { text, canDrop }: PromptWaiting): Promise<'both' | 'only' | null> {
  if (await dialogs.confirm({ title: 'Send what waits in the prompt too?', text: both(text), yes: 'Send both', danger: true, allows: true })) return 'both';
  if (canDrop && (await dialogs.confirm({ title: 'Send only your message?', text: ONLY, yes: 'Send only mine', danger: true, allows: true }))) return 'only';
  return null;
}

/** True when a message may be typed: nothing waits in the prompt, or the user said what becomes of it. `seen`: what was chosen about. */
async function mayMessage(typist: Typist, into: Into, seen: string | null = null, drop = false): Promise<boolean> {
  // Read each time: the session may have another id once the user answered.
  const { waiting } = await typist.link.computer('claim-prompt', into.current, seen, drop);
  if (!waiting) return true;
  const answer = await ask(typist.dialogs, waiting);
  // With more put there meanwhile, it is asked again.
  return answer !== null && mayMessage(typist, into, waiting.text, answer === 'only');
}

/**
 * Types a message and presses Enter, asking first when the prompt holds text that was not sent. The prompt is claimed
 * only for a session that may be typed into: none of its text is touched for one that asks something.
 */
export function sendMessage(typist: Typist, into: Into, line: Line, wait?: (ms: number) => Promise<unknown>): Promise<boolean> {
  return sendInto(typist, into, { ...line, before: () => mayMessage(typist, into) }, wait);
}
