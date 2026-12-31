// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may bring to a session that may see or use the screen of
// this computer: whoever writes to it would use that screen from afar. None of
// the phone's words reach it, by any of the methods below. Escape alone passes,
// which can only interrupt or say no: the phone's Stop. A new method that
// brings a session words is added here (test/fixtures/remote-to-session.json
// has where each method stands).

const ESCAPE = '\x1b';
/**
 * A key that follows Escape at once is another key for a terminal (Alt and that
 * key), and two of them open a menu in some CLIs: what comes sooner than this
 * after one does not pass. Every other key never does.
 */
const APART_MS = 1000;
const NOT_TYPED = 'This session may use the screen of the computer now, so from another device it can only be stopped, with Escape. Write to it at the computer.';
const JUST_STOPPED = 'Escape was sent to this session a moment ago. Wait a second before you send it again.';
const NOT_SENT = 'This session may use the screen of the computer now, so nothing is sent to it from another device. Do it at the computer.';
const NOT_EDITED = 'This session may use the screen of the computer now, so a change edited on another device does not reach it. Accept or reject it as it is, or edit it at the computer.';

/**
 * Gives why a call of a phone does not reach the session its first parameter
 * names; null when it does. `now` never goes back, or a changed clock would
 * hold a Stop.
 */
export function phoneWords(isScreenOpenTo: (sessionId: string) => boolean, now: () => number = () => performance.now()): (method: string, args: readonly unknown[]) => string | null {
  const escapedAt = new Map<string, number>();
  const typed = (sessionId: string, data: unknown): string | null => {
    if (data !== ESCAPE) return NOT_TYPED;
    const at = now();
    if (at - (escapedAt.get(sessionId) ?? -Infinity) < APART_MS) return JUST_STOPPED;
    escapedAt.set(sessionId, at);
    return null;
  };
  const bringText = new Map<string, (sessionId: string, words: unknown, more: unknown) => string | null>([
    ['terminal-input', typed],
    ['mcp-diff-accept-edited', () => NOT_EDITED],
    // The computer writes the words, at the device's request.
    ['continue-at-reset', () => NOT_SENT],
    ['send-back-pull-request', () => NOT_SENT],
    // Its no is Escape, as the phone's Stop; its yes would let the session go on with the screen.
    ['answer-permission', (sessionId, _callId, yes) => (yes === false ? typed(sessionId, ESCAPE) : NOT_SENT)],
  ]);
  return (method, [id, words, more]) => {
    const why = bringText.get(method);
    const sessionId = String(id);
    return why && isScreenOpenTo(sessionId) ? why(sessionId, words, more) : null;
  };
}
