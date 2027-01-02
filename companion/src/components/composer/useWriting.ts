// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { useLayoutClass } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';

/**
 * Whether the user is writing in the chat's field on a phone: the field then takes the room of the buttons at its left, which
 * are back as soon as it is left or the keyboard goes. An empty field leaves them where they are.
 */
export function useWriting(text: string): { isPhone: boolean; isWriting: boolean; onFocus: () => void; onBlur: () => void } {
  const [isFocused, setFocused] = useState(false);
  const isKeyboardUp = useKeyboardState((state) => state.isVisible);
  const isPhone = useLayoutClass() === 'compact' && !ON_COMPUTER;
  return { isPhone, isWriting: isPhone && isFocused && isKeyboardUp && text !== '', onFocus: () => setFocused(true), onBlur: () => setFocused(false) };
}
