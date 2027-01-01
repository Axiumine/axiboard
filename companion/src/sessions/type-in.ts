// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import { ConnectionError } from '@/remote/client';
import { request } from '@/store/connection';
import { idNow, sendLine, type LineFailure } from './drafts';

// What is typed key by key in a session's terminal. The computer may refuse it,
// as for a session that uses its screen (remote-api.ts): the user is told once,
// and again only after something was typed. A lost connection shows by itself,
// and of a program that is only scrolled or touched there is nothing to say.

const refused = new Set<string>();

const ESC = String.fromCharCode(27);
/** What a terminal sends for the mouse, a finger or the wheel that a drag turns, in the two ways a program may ask for it. */
const MOUSE = new RegExp(`^(?:${ESC}\\[<\\d+;\\d+;\\d+[Mm]|${ESC}\\[M[\\s\\S]{3})+$`);

export async function typeIn(sessionId: string, data: string): Promise<void> {
  try {
    await request('terminal-input', [sessionId, data]);
    refused.delete(sessionId);
  } catch (err) {
    if (err instanceof ConnectionError || refused.has(sessionId) || MOUSE.test(data)) return;
    refused.add(sessionId);
    Alert.alert('Not typed', err instanceof Error ? err.message : String(err));
  }
}

const NOT_SENT: Record<LineFailure['at'], { title: string; next: string }> = {
  all: { title: 'Not sent', next: 'It is still in the field. Look at the terminal before you send it again.' },
  part: { title: 'Not all sent', next: 'The rest is still in the field. Look at the terminal before you send it again.' },
  enter: { title: 'Not run', next: 'It was typed, but Enter may not have got there. Look at the terminal, then press Enter there.' },
};

/**
 * Send what the terminal's field holds, then Enter, and say what did not get to
 * the computer. Nothing is kept to be sent later by itself: a command that runs
 * unasked, minutes later, is worse than one that is lost.
 */
export async function typeLine(sessionId: string, attach: boolean): Promise<void> {
  const failed = await sendLine(sessionId, (data) => request('terminal-input', [idNow(sessionId), data]), { attach });
  if (!failed) return;
  const { error } = failed;
  const why = error instanceof ConnectionError ? 'The computer cannot be reached.' : error instanceof Error ? error.message : String(error);
  const { title, next } = NOT_SENT[failed.at];
  Alert.alert(title, `${why}\n${next}`);
}
