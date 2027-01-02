// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isLowWindow, useWindowHeight } from '@/layout/size';
import { chrome } from '@/theme';

/** Whether a field is typed in where the window is low: a phone held on its side, with its keyboard up. */
function useTypingLow(): boolean {
  const typing = useKeyboardState((state) => state.isVisible);
  const height = useWindowHeight();
  return typing && isLowWindow(height);
}

function StatusBarRoom() {
  const { top } = useSafeAreaInsets();
  return <View testID="status-bar-room" style={{ height: top, backgroundColor: chrome.header.background }} />;
}

/**
 * The bars over a page with a field at its bottom. On a phone held on its side they and the keyboard leave the field no
 * room, so they are out of sight while it is typed in. `top`: they are the first of the screen, and the status bar keeps its room.
 */
export function AsideForKeyboard({ top = false, children }: { top?: boolean; children: ReactNode }) {
  const aside = useTypingLow();
  return (
    <>
      {aside && top ? <StatusBarRoom /> : null}
      <View style={aside ? styles.hidden : undefined}>{children}</View>
    </>
  );
}

const styles = StyleSheet.create({ hidden: { display: 'none' } });
