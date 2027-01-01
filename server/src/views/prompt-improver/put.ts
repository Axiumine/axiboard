// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Puts a prompt into the session's terminal as the desktop does: Replace clears the CLI's box first, only while the
// session is idle and its box still holds what was read; Insert types where the cursor is. Nothing is sent, and nothing
// goes into a menu or a question.
import { isList } from '@axiboard/shared/is-record';
import { whyNotReplaced, type BoxRead } from '@axiboard/shared/prompt-improver-apply';
import { cliLabel } from '@axiboard/shared/prompt-improver-model';
import { liveFromStates, sessionState } from '@axiboard/shared/session-rows';
import { clearKeys, typeKeys } from '@axiboard/shared/tui-prompt-reader';
import type { BoxNow } from '../../ui/prompt-box';
import type { Link } from '../../link/link';
import { pause, typeInto, type Typist } from '../../ui/session-input';

/** As on the desktop: the CLI takes the keys that clear its box before the ones that write in it. */
const TYPE_AFTER_MS = 60;

export interface Put {
  readonly sessionId: string;
  readonly cli: string;
  readonly how: 'replace' | 'insert';
  readonly text: string;
  /** What the box was read to hold when the improver opened. */
  readonly read: BoxRead;
  /** Reads the box again. */
  readonly now: () => BoxNow;
}

/** The box was looked at, and something else is in its place, as a menu that takes what is typed as its answer. */
const hidden = ({ seen, confident, text }: BoxNow): boolean => seen && !confident && text === '';

/** Why the box of a session may not be cleared and typed over now; null when it may. */
export async function replaceBlocker(link: Link, { sessionId, read, now }: Pick<Put, 'sessionId' | 'read' | 'now'>): Promise<string | null> {
  const states = await link.request('get-session-states');
  return whyNotReplaced(sessionState(liveFromStates(isList(states) ? states : [])[sessionId]), read, now);
}

async function blocker(typist: Typist, asked: Put): Promise<string | null> {
  if (asked.how === 'replace') return replaceBlocker(typist.link, asked);
  return hidden(asked.now()) ? 'The terminal shows a menu, not its prompt.' : null;
}

/** '' once typed; null when it was held, which is then said; else why it was not typed. */
export async function put(typist: Typist, asked: Put): Promise<string | null> {
  const { sessionId, cli, how, text, read } = asked;
  const keys = typeKeys(text.trim());
  if (!keys) return 'There is nothing to put in the session.';
  const why = await blocker(typist, asked);
  if (why) return why;
  const typed = await typeInto(typist, { current: sessionId, cli: cliLabel(cli) }, async (write) => {
    if (how === 'replace' && read.text) {
      await write(clearKeys(read.text));
      await pause(TYPE_AFTER_MS);
    }
    await write(keys);
  });
  return typed ? '' : null;
}
