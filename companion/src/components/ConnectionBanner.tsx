// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { clock } from '@/computer/connection-words';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** What is said of a computer that stopped answering: what may have happened, and how old what shows is. */
function silent(name: string, since: number): string {
  return `${name} does not answer. It may be asleep, or Axiboard is closed. You see it as it was at ${clock(since)}. Trying again on its own.`;
}

/**
 * What the connection to the computer is doing, when it is not simply online.
 * A computer has one banner over the whole window (`wholeWindow`), not one in
 * each list.
 */
export function ConnectionBanner({ wholeWindow = false }: { wholeWindow?: boolean }) {
  const name = useConnection((s) => s.desktop?.name ?? 'The computer');
  const since = useConnection((s) => s.offlineSince);
  const status = useConnection((s) => s.status);
  const reconnect = useConnection((s) => s.reconnect);

  if (status.state === 'online' || status.state === 'closed' || (ON_COMPUTER && !wholeWindow)) return null;
  // While it tries again the last screen is still the one of that time.
  if (status.state === 'connecting' && since === null) {
    return (
      <View style={styles.banner}>
        <Text style={styles.text}>Connecting to the computer…</Text>
      </View>
    );
  }
  if (status.state !== 'rejected') {
    return (
      <View style={styles.banner} accessibilityRole="alert">
        <Text style={styles.text}>{since !== null ? silent(name, since) : status.state === 'offline' ? status.error : ''}</Text>
        <Pressable onPress={() => router.push('/pair')} hitSlop={8} accessibilityRole="button">
          <Text style={styles.action}>Pair again</Text>
        </Pressable>
        <Pressable onPress={reconnect} hitSlop={8} accessibilityRole="button">
          <Text style={styles.action}>Retry now</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={[styles.banner, styles.rejected]}>
      <Text style={styles.text}>{status.message}</Text>
      <Pressable onPress={() => router.push('/pair')} hitSlop={8}>
        <Text style={styles.action}>Pair again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.raised,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rejected: { backgroundColor: 'rgba(224,108,117,0.15)' },
  text: { flex: 1, color: colors.textDim, fontSize: 13 },
  action: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
