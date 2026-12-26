// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Platform } from 'react-native';

import { KeyboardSpacer } from './KeyboardSpacer';

/**
 * The session's KeyboardSpacer under a form or a file, which iOS already
 * keeps above the keyboard by itself (KeyboardAvoidingView, or a scroll view's
 * automaticallyAdjustKeyboardInsets): there, and on a computer, nothing.
 */
export function ScreenKeyboardSpacer() {
  return Platform.OS === 'android' ? <KeyboardSpacer /> : null;
}
