// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation in the page the user is in: the words go in the session, or in the
// field, that had the focus when the microphone opened, wherever the user goes
// meanwhile. Nothing that is dictated is a command, whatever it says.
import { currentPlace } from '../../app/nav/current-place';
import { registerKeys } from '../../app/keymap/keymap';
import { DIALOGS } from '../../app/shortcuts/bindings';
import { openSessions } from '../../app/shell/state';
import { ObservableValue } from '../../state/observable';
import { NO_ENGINE, openDictation } from './dictation';
import type { OpenDictation } from './dictation';
import { isField, takesWords, writeInField } from './write-in-field';

/** A session (the main process puts the words in its Chat, or at its prompt), or a field of this page. */
export type DictationTarget = { sessionId: string } | { field: Element };

/** What to tell the user: why, and the words that are theirs to copy, '' when there are none. */
export interface DictationNews {
  why: string;
  words: string;
}

/** The dictation of this page, while it is open. */
export const dictating = new ObservableValue<DictationTarget | null>(null);
export const dictationNews = new ObservableValue<DictationNews | null>(null);

let open: OpenDictation | null = null;

const chatFields = new WeakMap<Element, string>();
/** The field of a session's Chat: what is dictated there is the session's. */
export function chatFieldOf(sessionId: string, field: Element): void {
  chatFields.set(field, sessionId);
}

const terminalOf = (focused: Element): string | undefined => [...openSessions].find(([, { element }]) => element.contains(focused))?.[0];

/** Where words go with the focus on `focused`, or null when there is nowhere. */
export function targetAt(focused: Element | null): DictationTarget | null {
  if (focused) {
    const sessionId = chatFields.get(focused) ?? terminalOf(focused);
    if (sessionId !== undefined) return { sessionId };
    if (isField(focused)) return takesWords(focused) ? { field: focused } : null;
  }
  // What is behind a dialog is not what the user is speaking to.
  const place = document.querySelector(DIALOGS) ? null : currentPlace();
  return place?.kind === 'session' ? { sessionId: place.session.sessionId } : null;
}

/** The words stay on the page, after those that are there already. */
function keep(words: string, why: string): void {
  const before = dictationNews.get()?.words ?? '';
  dictationNews.set({ why, words: `${before} ${words}`.trim() });
}

export function stopDictating(): void {
  open?.finish();
}

function start(target: DictationTarget): void {
  stopDictating();
  const mine = openDictation('sessionId' in target ? { sessionId: target.sessionId } : {}, {
    onText: (text) => {
      if ('field' in target && !writeInField(target.field, text)) keep(text, 'The field is no longer there.');
    },
    onKept: keep,
    onEnd: (problem) => {
      // What else goes wrong is said by the sign of the microphone.
      if (problem === NO_ENGINE) keep('', problem);
      if (open !== mine) return;
      open = null;
      dictating.set(null);
    },
  });
  open = mine;
  dictating.set(target);
}

/** The button of a session: open for it, or end the one that is. */
export function toggleDictation(sessionId: string): void {
  const now = dictating.get();
  if (now && 'sessionId' in now && now.sessionId === sessionId) stopDictating();
  else start({ sessionId });
}

/** Open for where the focus is; false, and why, when that is nowhere. */
function startAt(focused: Element | null): boolean {
  const target = targetAt(focused);
  if (target) start(target);
  else keep('', 'Click where the words go first. A password field takes none.');
  return target !== null;
}

/** The command, run from a list: it opens, or ends what is open. */
export function dictateHere(): void {
  if (open) stopDictating();
  else startAt(document.activeElement);
}

const MODIFIERS = new Set(['Meta', 'Control', 'Alt', 'Shift']);

/** The keys of the command went down: the microphone is open for as long as they are held. */
export function holdToDictate({ code, view }: KeyboardEvent): void {
  // The detached sidebar has a window of its own: the keys, and the user, may leave from there.
  const pressedIn = view ?? window;
  if (!startAt(pressedIn.document.activeElement)) return;
  const end = (): void => {
    stopKeys();
    pressedIn.removeEventListener('blur', end);
    stopDictating();
  };
  const stopKeys = registerKeys({
    id: 'dictate-release',
    type: 'keyup',
    target: 'document',
    phase: 'capture',
    windows: 'both',
    handler: (event) => {
      // While Cmd is held the Mac does not say that the letter was let go.
      if (event.code === code || MODIFIERS.has(event.key)) end();
      return false;
    },
  });
  pressedIn.addEventListener('blur', end);
}
