// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import type { Deletion } from '@/gitlab/model';

/** Asks before what cannot be undone, in the desktop's words; `onYes` only after the yes. */
export function askToDelete({ title, text, confirm }: Deletion, onYes: () => void): void {
  Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' },
    { text: confirm, style: 'destructive', onPress: onYes },
  ]);
}
