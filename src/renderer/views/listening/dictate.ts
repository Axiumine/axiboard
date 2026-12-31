// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation with the keys held, in the page the user is in: the words go in the
// session, or in the field, that had the focus when the microphone opened,
// wherever the user goes meanwhile. A button opens one that goes on until it is
// stopped (until-stop.ts). Nothing that is dictated is a command, whatever it says.
import { registerKeys } from '../../app/keymap/keymap';
import { ObservableValue } from '../../state/observable';
import { openDictation } from './dictation';
import type { OpenDictation } from './dictation';
import { tellNews } from './dictation-news';
import { sessionInView, targetAt } from './dictation-target';
import type { DictationTarget } from './dictation-target';
import { bringFirstEngine } from './first-engine';
import { stopDictation, toggleDictation } from './until-stop';
import { writeInField } from './write-in-field';

/** Where the words go while the keys are held. */
export const holding = new ObservableValue<DictationTarget | null>(null);

let open: OpenDictation | null = null;

export function letGo(): void {
  open?.finish();
}

function start(target: DictationTarget): void {
  letGo();
  const over = (): void => {
    if (open !== mine) return;
    open = null;
    holding.set(null);
  };
  const mine = openDictation('sessionId' in target ? { sessionId: target.sessionId } : {}, {
    onText: (text) => {
      if ('field' in target && !writeInField(target.field, text)) tellNews('The field is no longer there.', text);
    },
    onKept: (text, why) => {
      tellNews(why, text);
    },
    // What goes wrong is said by the sign of the microphone.
    onEnd: over,
    onNoEngine: () => {
      over();
      void bringFirstEngine();
    },
  });
  open = mine;
  holding.set(target);
}

/** The command, run from a list: it opens one that goes on until it is stopped, or ends what is open. */
export function dictateHere(): void {
  if (open) letGo();
  else toggleDictation(null, sessionInView());
}

const MODIFIERS = new Set(['Meta', 'Control', 'Alt', 'Shift']);

/** The keys of the command went down: the microphone is open for as long as they are held. They end one that a button opened. */
export function holdToDictate({ code, view }: KeyboardEvent): void {
  if (stopDictation()) return;
  // The detached sidebar has a window of its own: the keys, and the user, may leave from there.
  const pressedIn = view ?? window;
  const target = targetAt(pressedIn.document.activeElement);
  if (!target) {
    tellNews('Click where the words go first. A password field takes none.');
    return;
  }
  start(target);
  const end = (): void => {
    stopKeys();
    pressedIn.removeEventListener('blur', end);
    letGo();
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
