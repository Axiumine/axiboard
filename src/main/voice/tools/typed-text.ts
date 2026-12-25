// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text of the voice that ends at the prompt of a session, sent or not: never
// one that a CLI takes for a command of its own.

import { asOneLine } from '../../../common/one-line';
import { refuse } from '../../session-control-messages';

/** At the start of a prompt: Claude Code runs what follows a "!" in a shell. Whatever shows nothing may come before it. */
const IS_COMMAND = /^[^\p{L}\p{N}\p{P}\p{S}]*[/!#@$]/u;
const REFUSED = 'Nothing was written: a text that begins with a sign is a command to the session. It has to be typed there.';

/** On one line; the call ends when there is nothing in it, or when it is a command. */
export function typedText(given: string): string {
  const text = asOneLine(given);
  if (!text) refuse('There is nothing to write.');
  return IS_COMMAND.test(text) ? refuse(REFUSED) : text;
}
