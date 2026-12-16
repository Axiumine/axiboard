// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { TextInputKeyPressEvent } from 'react-native';

/**
 * Enter sends, on a computer. Not with Shift (a new line), nor while a
 * character is being composed (Enter then picks it). It takes the key: the
 * field gets no new line.
 */
export function sendsOnEnter(event: TextInputKeyPressEvent): boolean {
  const key = event.nativeEvent as unknown as KeyboardEvent;
  if (key.key !== 'Enter' || key.shiftKey || key.isComposing || key.keyCode === 229) return false;
  event.preventDefault();
  return true;
}
