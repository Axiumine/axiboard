// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { roomUnder } from '@/layout/sheet';
import { useModalKeyboard } from '@/layout/useModalKeyboard';

/**
 * The root of what a Modal shows when it holds a text field: it fills the window, and keeps its content above the keyboard. On iOS
 * that is KeyboardAvoidingView's padding; on Android the window is not resized by the keyboard (useModalKeyboard says why), so the
 * view leaves the keyboard's height under its content, as deep as its own bottom padding if that is deeper. The Modal that holds it
 * is edge to edge (statusBarTranslucent and navigationBarTranslucent), so the window ends where the keyboard does.
 */
export function ModalKeyboard({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const keyboard = useModalKeyboard();
  const own = StyleSheet.flatten(style)?.paddingBottom;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[style, keyboard > 0 && { paddingBottom: roomUnder(typeof own === 'number' ? own : 0, keyboard) }]}
    >
      {children}
    </KeyboardAvoidingView>
  );
}
