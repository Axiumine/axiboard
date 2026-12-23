// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import type { Trouble } from '@axiboard/shared/overview/types';
import type { RunAction } from './bodies/parts';

/** Says all of what could not be read, which a card may have no room for, with what can be done about it. */
export function explain({ text, why, act }: Trouble, onAction?: RunAction): void {
  Alert.alert(text, why, [
    { text: 'Close', style: 'cancel' },
    ...(act && onAction ? [{ text: act.label, onPress: () => { void onAction(act.action, { label: act.label, confirm: act.confirm }); } }] : []),
  ]);
}
