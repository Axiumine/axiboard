// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The field the user is in, in this window or in the detached sidebar's: where
// the floating microphone shows, and where words go. The bar of a dictation has
// buttons of its own, and a user who is on one of them is still in the field
// they came from.
import { ObservableValue } from '../../state/observable';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/page-lookups';
import { hasOwnMicrophone } from './dictation-target';
import { takesWords } from './write-in-field';
import { elementOf } from '../../ui/event-target';
import { present } from '../../../common/present';

/** The classes of the floating microphone and of the bar (FloatingDictate.tsx, DictationBar.tsx). */
export const FLOAT = 'dictation-float';
export const BAR = 'dictation-bar';

/** A field with no microphone of its own beside it, or null. */
export const focusedField = new ObservableValue<Element | null>(null);

let last: Element | null = null;

/** What has the focus, but for the bar. */
export function elementInFocus(): Element | null {
  const active = activeElementInPage();
  return active?.closest(`.${BAR}`) ? last : active;
}

/** Look again at where the focus is. */
export function lookAtFocus(): void {
  last = elementInFocus();
  focusedField.set(last?.isConnected && takesWords(last) && !hasOwnMicrophone(last) ? last : null);
}

/** A press on the microphone or on its bar is theirs alone: the focus stays in the field, and the menu or the dialog that has the field does not take it for a click elsewhere. */
function keepPress(event: Event): void {
  if (!present(elementOf(event.target), 'pressed element').closest(`.${FLOAT}, .${BAR}`)) return;
  event.stopPropagation();
  if (event.type === 'mousedown') event.preventDefault();
}

/** Follow the focus; the answer stops it. */
export function watchFocus(): () => void {
  // It is nowhere between a field and the next.
  const soon = (): void => {
    setTimeout(lookAtFocus, 0);
  };
  const stops = [
    listenOnBothWindows('document', 'focusin', soon),
    listenOnBothWindows('document', 'focusout', soon),
    // On the window, which hears a press before any part of the page does.
    listenOnBothWindows('window', 'pointerdown', keepPress, { capture: true }),
    listenOnBothWindows('window', 'mousedown', keepPress, { capture: true }),
  ];
  lookAtFocus();
  return () => {
    for (const stop of stops) stop();
  };
}
