// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, type AlertButton } from 'react-native';

import { ConnectionError, UnansweredError } from '@/remote/client';
import { request } from '@/store/connection';
import { doubtOf, idNow, promptDone, sendEnter, sendLine, sendText, type Doubt, type LineFailure } from './drafts';

// What is typed at a session's prompt: key by key, or a field's text. A call
// that got no answer may still get there, so nothing is typed again after one
// without asking.
//
// The computer may refuse a key, as for a session that uses its screen
// (remote-api.ts): the user is told once, and again only after something was
// typed. A lost connection shows by itself, and of a program that is only
// scrolled or touched there is nothing to say.

const refused = new Set<string>();

const ESC = String.fromCharCode(27);
/** What a terminal sends for the mouse, a finger or the wheel that a drag turns, in the two ways a program may ask for it. */
const MOUSE = new RegExp(`^(?:${ESC}\\[<\\d+;\\d+;\\d+[Mm]|${ESC}\\[M[\\s\\S]{3})+$`);
/** Enter, Ctrl+C and Ctrl+U: after one, nothing waits at the prompt. */
const ENDS_LINE = new Set(['\r', '\x03', '\x15']);

export async function typeIn(sessionId: string, data: string): Promise<void> {
  try {
    await request('terminal-input', [sessionId, data]);
    refused.delete(sessionId);
    if (ENDS_LINE.has(data)) promptDone(sessionId);
  } catch (err) {
    if (err instanceof ConnectionError || refused.has(sessionId) || MOUSE.test(data)) return;
    refused.add(sessionId);
    Alert.alert('Not typed', err instanceof Error ? err.message : String(err));
  }
}

function why(error: unknown): string {
  if (error instanceof ConnectionError) return 'The computer cannot be reached.';
  return error instanceof Error ? error.message : String(error);
}

/** Says why words did not get typed. With no answer they may still get there, and the dialog says that instead. */
export function tellNotTyped(title: string, error: unknown): void {
  if (error instanceof UnansweredError) Alert.alert('No answer', 'The computer did not answer. It may still arrive at the prompt: look at the terminal before you try again.');
  else Alert.alert(title, why(error));
}

const NOT_SENT: Record<LineFailure['at'], { title: string; next: string }> = {
  all: { title: 'Not sent', next: 'It is still in the field. Look at the terminal before you send it again.' },
  part: { title: 'Not all sent', next: 'The rest is still in the field. Look at the terminal before you send it again.' },
  enter: { title: 'Not run', next: 'It was typed, but Enter may not have got there. Look at the terminal, then press Enter there.' },
};

const UNANSWERED: Record<LineFailure['at'], string> = {
  all: 'It may still get there, so it stays in the field.',
  part: 'The rest may still get there, so it stays in the field.',
  enter: 'It was typed, but Enter may not have got there.',
};

/**
 * Send what the terminal's field holds, then Enter, and say what did not get to
 * the computer. Nothing is kept to be sent later by itself: a command that runs
 * unasked, minutes later, is worse than one that is lost.
 */
export async function typeLine(sessionId: string, attach: boolean): Promise<void> {
  const failed = await sendLine(sessionId, (data) => request('terminal-input', [idNow(sessionId), data]), { attach });
  if (!failed) return;
  const { at, error } = failed;
  if (error instanceof UnansweredError) {
    Alert.alert('No answer', `The computer did not answer. ${UNANSWERED[at]}\nLook at the terminal: the next Send asks before it types.`);
    return;
  }
  const { title, next } = NOT_SENT[at];
  Alert.alert(title, `${why(error)}\n${next}`);
}

const UNSURE = ['It may be at the prompt', 'The last send got no answer. Look at the terminal first: it may be at the prompt, not run, and what you type now would be added to it.'] as const;
const ARRIVED = ['Typed, not run', 'The last send got to the computer after all and waits at the prompt. What you send now is added to it.'] as const;

function pressEnter(sessionId: string): void {
  sendEnter(sessionId, (data) => request('terminal-input', [idNow(sessionId), data])).catch((error: unknown) => tellNotTyped('Not run', error));
}

/**
 * Send, when a write may wait at the session's prompt: Enter alone where it is known to be there and that is all
 * there is to do, a question where typing could type it twice. `send` types what the field holds; `empty` says that
 * it holds nothing; `label` names the button of the question that types, when no field holds what is typed.
 */
export function sendOrAsk(sessionId: string, empty: () => boolean, send: () => void, label?: string): void {
  const doubt = doubtOf(sessionId);
  if (!doubt) return send();
  if (doubt.pressing) return;
  if (doubt.arrived && empty()) return pressEnter(sessionId);
  const buttons: AlertButton[] = [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Press Enter only', onPress: () => pressEnter(sessionId) },
  ];
  if (!empty()) {
    // The answer may have come while the question was up: then it is decided again. The doubt stays until a send
    // gets through: this one may not even leave.
    const again = () => {
      if (doubtOf(sessionId) !== doubt) return sendOrAsk(sessionId, empty, send, label);
      send();
    };
    buttons.push({ text: label ?? (doubt.text || doubt.ids.length ? 'Send it again' : 'Send the field'), onPress: again });
  }
  const [title, message] = doubt.arrived ? ARRIVED : UNSURE;
  Alert.alert(title, message, buttons);
}

type Write = (data: string) => Promise<unknown>;

type Typed = {
  /** What the question calls typing it while something may wait at the prompt. */
  button: string;
  /** The title when it did not get there. */
  failed: string;
  done?: () => void;
};

/**
 * Type, then Enter, what no field holds: a command of the Commands panel, an installer's prompt, the message of an
 * agent's interface. As a Send, it asks first while a write may wait at the prompt.
 */
export function typeCommand(sessionId: string, text: string, write: Write, { button, failed, done }: Typed): void {
  const busy = () => Alert.alert(failed, 'Something else is on its way to this session.');
  const type = async () => {
    try {
      if (await sendText(sessionId, text, write)) done?.();
      else busy();
    } catch (error) {
      tellNotTyped(failed, error);
    }
  };
  // While an Enter alone is on its way sendOrAsk does nothing: a composer's Send is shut then, these buttons are not.
  if (doubtOf(sessionId)?.pressing) return busy();
  sendOrAsk(
    sessionId,
    () => false,
    () => void type(),
    button,
  );
}

/** What the field says while something may wait at the prompt: short, as a phone's field has one line of it. */
export const doubtHint = (doubt: Doubt | undefined): string | undefined => doubt && (doubt.arrived ? 'Not run yet' : 'No answer');
