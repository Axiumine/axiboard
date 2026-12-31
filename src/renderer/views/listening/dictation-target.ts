// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where dictated words go: a session, whose Chat or prompt the main process puts
// them in, or a field of this page. The sessions are the main window's: it says
// which one a terminal is of, and which is in view (install.tsx).
import { isField, takesWords } from './write-in-field';

export type DictationTarget = { sessionId: string } | { field: Element };

export interface SessionsOfPage {
  /** The session whose terminal has this element. */
  ofTerminal: (element: Element) => string | undefined;
  /** The one in view, with no dialog above it. */
  inView: () => string | null;
}

let sessions: SessionsOfPage = { ofTerminal: () => undefined, inView: () => null };
export function knowSessions(known: SessionsOfPage): void {
  sessions = known;
}

export const sessionInView = (): string | null => sessions.inView();

const chatFields = new WeakMap<Element, string>();
/** The field of a session's Chat: what is dictated there is the session's. */
export function chatFieldOf(sessionId: string, field: Element): void {
  chatFields.set(field, sessionId);
}

/** The id of what has the microphone of the terminal in front (install.tsx). */
export const TERMINAL_MICROPHONE = 'dictate-control';

/** Whether a microphone is beside this field already: a Chat's always is, and a terminal's is in its header, which the terminals of a grid do not have. */
export function hasOwnMicrophone(field: Element): boolean {
  if (chatFields.has(field)) return true;
  return sessions.ofTerminal(field) !== undefined && !!document.getElementById(TERMINAL_MICROPHONE)?.getClientRects().length;
}

/** The session whose Chat or terminal has this field. */
export const sessionOfField = (field: Element): string | undefined => chatFields.get(field) ?? sessions.ofTerminal(field);

/** Where the focus says that words go: null in a field that takes none, undefined when it is in no field. */
export function targetOfFocus(focused: Element | null): DictationTarget | null | undefined {
  if (!focused) return undefined;
  const sessionId = sessionOfField(focused);
  if (sessionId !== undefined) return { sessionId };
  if (!isField(focused)) return undefined;
  return takesWords(focused) ? { field: focused } : null;
}

/** Where words go with the focus on `focused`, or null when there is nowhere: with no field, the session in view. */
export function targetAt(focused: Element | null): DictationTarget | null {
  const target = targetOfFocus(focused);
  if (target !== undefined) return target;
  const sessionId = sessionInView();
  return sessionId === null ? null : { sessionId };
}
