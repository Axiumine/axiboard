// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Platform } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { useWindowInsets } from '@/layout/bottomInset';
import { dialogRoom } from '@/layout/sheet';
import { useWindowHeight } from '@/layout/size';

/**
 * How high the keyboard stands under a window of its own (a Modal), in dp, for the content of that window to lift itself by. 0 when
 * none is up, and always 0 on iOS (its KeyboardAvoidingView does it, and the keyboard of an iPad floats) and in a computer's window.
 *
 * On Android a Modal is a window of its own that the keyboard does not resize: the keyboard module sets "adjust nothing" on it as it
 * opens (to make it behave as an edge-to-edge window does), so a bottom sheet or a dialog that only trusts the keyboard to push it up
 * stays where it is, under the keyboard. The module hands its height to the Modals too, as it does to the screens.
 */
export function useModalKeyboard(): number {
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  return Platform.OS === 'android' ? keyboard : 0;
}

/** The keyboard under a dialog, and the room it leaves above it: `tight` says the dialog must pack itself (see dialogRoom). */
export function useDialogRoom(): { keyboard: number; room: number; tight: boolean } {
  const keyboard = useModalKeyboard();
  const height = useWindowHeight();
  const { top } = useWindowInsets();
  return { keyboard, ...dialogRoom({ height, top }, keyboard) };
}
