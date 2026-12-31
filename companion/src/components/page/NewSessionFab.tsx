// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New session, at the bottom right of a page: over the list, above the bar, out of the keyboard's way.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Alert, Pressable, StyleSheet } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { useConnection } from '@/store/connection';
import { chrome, spacing } from '@/theme';

const SIZE = 56;
/** What a list under it leaves free at its end. */
export const FAB_ROOM = SIZE + spacing.xl;

export function NewSessionFab() {
  const online = useConnection((s) => s.status.state === 'online');
  const computer = useConnection((s) => s.desktop?.name);
  const typing = useKeyboardState((s) => s.isVisible);
  if (typing) return null;
  const press = () => {
    if (online) router.push('/new');
    else Alert.alert('Not connected', `You can start a session once ${computer ?? 'the computer'} is connected.`);
  };
  return (
    <Pressable onPress={press} style={({ pressed }) => [styles.fab, (pressed || !online) && styles.off]} accessibilityRole="button" accessibilityLabel="New session" accessibilityState={{ disabled: !online }}>
      <Ionicons name="add" size={28} color={chrome.button.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: { position: 'absolute', right: spacing.lg, bottom: spacing.lg, width: SIZE, height: SIZE, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: chrome.button.background, boxShadow: '0 6px 16px rgba(0,0,0,0.35)' },
  off: { opacity: 0.6 },
});
