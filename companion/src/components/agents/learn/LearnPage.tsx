// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the pages of Learn, Export and Import share: the page itself, a quiet button, and the question before what was
// typed is left.

import { Stack, usePreventRemove } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { ScreenKeyboardSpacer } from '@/components/composer/ScreenKeyboardSpacer';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { formStyles, Hint } from '@/components/form';
import { useCapability, useConnection } from '@/store/connection';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { colors, spacing } from '@/theme';

/** `needs`: the method without which the computer is too old for the page. What is on the page stays while offline. */
export function LearnPage({ title, needs, children }: { title: string; needs: RemoteMethod; children: ReactNode }) {
  const supported = useCapability(needs);
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <KeyboardAvoidingView style={formStyles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      <Stack.Screen options={{ title }} />
      <ConnectionBanner />
      <ScrollView contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
        {online && !supported ? <Hint>Update Axiboard on the computer to do this from here.</Hint> : children}
      </ScrollView>
      <ScreenKeyboardSpacer />
    </KeyboardAvoidingView>
  );
}

export function QuietButton({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.quiet, disabled && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}>
      <Text style={styles.quietText}>{label}</Text>
    </Pressable>
  );
}

/** Asks `question` before the page is left while `isOn`. */
export function useLeaveGuard(isOn: boolean, question: string): void {
  usePreventRemove(isOn, ({ repeat }) => {
    Alert.alert(question, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: repeat },
    ]);
  });
}

const styles = StyleSheet.create({
  quiet: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md, marginTop: spacing.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  quietText: { color: colors.text, fontSize: 15 },
  off: { opacity: 0.5 },
});
