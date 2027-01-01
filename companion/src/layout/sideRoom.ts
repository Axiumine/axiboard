// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Room for a camera cut-out at the side of an Android phone on its side: the app is drawn under it. The side navigation
 * bar needs none, as KeyboardProvider keeps the screens out of it, and iOS keeps clear by itself.
 */
export function useSideRoom(): { paddingLeft: number; paddingRight: number } | undefined {
  const { left, right } = useSafeAreaInsets();
  return Platform.OS === 'android' ? { paddingLeft: left, paddingRight: right } : undefined;
}
