// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { DEVICE } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';

/** Before the paired computers are read; and when the keychain does not give them (locked, or the access refused). */
export function ComputersLoading() {
  const unreadable = useConnection((s) => s.unreadable);
  const init = useConnection((s) => s.init);
  const startOver = useConnection((s) => s.startOver);
  if (!unreadable)
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );

  const ask = () =>
    Alert.alert('Forget the paired computers?', `This ${DEVICE} pairs with each of them again. On the computers nothing changes.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forget them',
        style: 'destructive',
        onPress: () => {
          startOver().catch((err) => Alert.alert('Nothing was forgotten', (err as Error).message));
        },
      },
    ]);
  return (
    <View style={styles.center}>
      <Text style={styles.title}>The paired computers cannot be read</Text>
      <Text style={styles.text}>{`Their keys are in the keychain of this ${DEVICE}, which did not give them. Nothing was lost: allow the access, then try again.`}</Text>
      <Text style={styles.detail} selectable>
        {unreadable}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        onPress={() => {
          init();
        }}
      >
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={styles.link} onPress={ask}>
        <Text style={styles.linkText}>Forget them and pair again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md, backgroundColor: colors.background },
  title: { color: colors.text, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  text: { color: colors.textDim, fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 480 },
  detail: { color: colors.textFaint, fontSize: 12, textAlign: 'center', maxWidth: 480 },
  button: { backgroundColor: chrome.button.background, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 24, ...chrome.button.frame },
  buttonText: { color: chrome.button.text, fontSize: 16, fontWeight: '600' },
  link: { paddingVertical: 10, paddingHorizontal: 16 },
  linkText: { color: colors.accent, fontSize: 15 },
});
