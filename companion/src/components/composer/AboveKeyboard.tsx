// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { ON_COMPUTER } from '@/shell/words';

/**
 * A page that ends above the keyboard while it is open. Unlike KeyboardSpacer it need not reach the bottom of the
 * window: a tab's page has the bar under it, so the keyboard covers less of it than its own height, and the library
 * measures where the page is.
 */
export function AboveKeyboard({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  if (ON_COMPUTER) return <View style={style}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={style}>
      {children}
    </KeyboardAvoidingView>
  );
}
