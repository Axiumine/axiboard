// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import type { Trouble } from '@axiboard/shared/overview/types';
import { isSecondPress, type RunAction } from './bodies/parts';

/** Says all of what could not be read, which a card may have no room for, with what can be done about it. */
export function explain({ text, why, act }: Trouble, onAction?: RunAction): void {
  if (isSecondPress()) return;
  Alert.alert(text, why, [
    { text: 'Close', style: 'cancel' },
    ...(act && onAction
      ? [
          {
            text: act.label,
            onPress: () => {
              void onAction(act.action, { label: act.label, confirm: act.confirm });
            },
          },
        ]
      : []),
  ]);
}

/**
 * What lets a text be read whole where its line is too short for it, under the title of its widget. A screen reader reads it
 * whole anyway, and hears of the long press.
 */
export const wholeText = (title: string, text: string) => ({
  onLongPress: () => {
    Alert.alert(title, text, [{ text: 'Close', style: 'cancel' }]);
  },
  accessibilityHint: 'Long press to read all of it',
});
