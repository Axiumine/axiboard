// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text a question of learn.ts sends: the words of a conversation, with their secrets masked, cut to what a
// question may hold, each part in an envelope that its text cannot close. Pure: what is random is given.

import { envelopeId, maskSecrets } from './ask-prompt';
import type { LearnMessage } from './learn-types';

const CONVERSATION_MAX = 60_000;
const MESSAGE_MAX = 4000;
const LEFT_OUT = '[earlier messages left out]';
const CUT = ' [cut]';

/** A text with its secrets masked, and how many there were. */
export interface Masked {
  text: string;
  masked: number;
}

export const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - CUT.length)}${CUT}` : text);

function line({ role, text }: LearnMessage): string {
  return `${role === 'user' ? 'User' : 'Agent'}: ${cut(text.trim(), MESSAGE_MAX)}`;
}

/** The first message, which says what was wanted, and as many of the latest as fit. */
function fitted(lines: readonly string[], most: number): string[] {
  const [first = '', ...rest] = lines;
  let left = most - first.length;
  const kept: string[] = [];
  for (const one of rest.toReversed()) {
    if (one.length > left) break;
    left -= one.length;
    kept.unshift(one);
  }
  return kept.length < rest.length ? [first, LEFT_OUT, ...kept] : [first, ...kept];
}

/** The conversation as it is sent; '' when nothing was said. */
export function conversationText(messages: readonly LearnMessage[], most = CONVERSATION_MAX): Masked {
  const said = messages.filter((message) => message.text.trim());
  if (!said.length) return { text: '', masked: 0 };
  // Masked before it is cut, so that a key is never cut into a part that is not known by its shape.
  let masked = 0;
  const lines = said.map(({ role, text }) => {
    const safe = maskSecrets(text);
    masked += safe.masked;
    return line({ role, text: safe.text });
  });
  return { text: fitted(lines, most).join('\n\n'), masked };
}

/** Content between two marks with an id the content does not hold. */
export function envelope(label: string, text: string, random: () => string): string {
  const id = envelopeId(text, () => random().slice(0, 8));
  return `----- BEGIN ${label} ${id} -----\n${text}\n----- END ${label} ${id} -----`;
}
