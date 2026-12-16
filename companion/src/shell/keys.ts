// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { TextInputKeyPressEvent } from 'react-native';

/** Whether a key pressed in a composer sends what it holds: never on a phone, whose Return makes a new line. */
export function sendsOnEnter(_event: TextInputKeyPressEvent): boolean {
  return false;
}
