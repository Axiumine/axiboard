// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as SystemUI from 'expo-system-ui';
import { Appearance, Platform } from 'react-native';

import { colors, colorScheme } from '@/theme';
import { regions } from './active';
import { readSaved, writeSaved } from './saved';

/**
 * The system's own pieces in the theme: light or dark dialogs, menus and
 * keyboard, and the window behind the screens.
 */
export function showSystemColors() {
  Appearance.setColorScheme(colorScheme);
  const { painted, ...saved } = readSaved();
  // Android shows the window itself beside a side navigation bar: there it takes the app's own background too, not
  // the one of the phone's light or dark.
  const behind = regions?.background ?? (Platform.OS === 'android' ? colors.background : null);
  if (behind) {
    SystemUI.setBackgroundColorAsync(behind).catch(() => {});
    if (!painted) writeSaved({ ...saved, painted: true });
  } else if (painted) {
    // The system keeps the colour set for a theme: give it back its own.
    SystemUI.setBackgroundColorAsync(null).catch(() => {});
    writeSaved(saved);
  }
}
