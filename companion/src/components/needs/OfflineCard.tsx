// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer does not answer: since when what is on screen is, and what to do.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useConnection } from '@/store/connection';
import { useAsItWasAt } from '@/store/last-online';
import { colors, spacing } from '@/theme';
import { CardButtons } from './NeedCard';

export function OfflineCard() {
  const status = useConnection((s) => s.status);
  const reconnect = useConnection((s) => s.reconnect);
  const name = useConnection((s) => s.desktop?.name) ?? 'The computer';
  const at = useAsItWasAt();
  if (status.state !== 'offline' && status.state !== 'rejected') return null;
  const why = status.state === 'rejected' ? status.message : `It may be asleep, or Axiboard is closed.${at ? ` You see it as it was at ${at}.` : ''} Trying again on its own.`;
  return (
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.head}>
        <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
        <Text style={styles.title}>{status.state === 'rejected' ? `${name} refused this phone` : `${name} does not answer`}</Text>
      </View>
      <Text style={styles.text}>{why}</Text>
      <CardButtons
        what={name}
        buttons={[
          { label: 'Pair again', onPress: () => router.push('/pair') },
          { label: 'Retry now', primary: true, onPress: reconnect },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 10, padding: spacing.lg, gap: spacing.md, backgroundColor: colors.surface },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '600' },
  text: { color: colors.textDim, fontSize: 15, lineHeight: 21 },
});
