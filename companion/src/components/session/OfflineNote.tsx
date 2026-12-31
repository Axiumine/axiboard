// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why nothing can be written to a session now.
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { useConnection } from '@/store/connection';
import { useAsItWasAt } from '@/store/last-online';
import { colors, spacing } from '@/theme';

export function OfflineNote() {
  const online = useConnection((s) => s.status.state === 'online');
  const computer = useConnection((s) => s.desktop?.name) ?? 'the computer';
  const at = useAsItWasAt();
  if (online) return null;
  return (
    <View style={styles.note} accessibilityRole="alert">
      <Ionicons name="lock-closed-outline" size={16} color={colors.textDim} />
      <Text style={styles.text}>
        {`You can write and answer once ${computer} is connected. What you had typed is kept.`}
        {at ? ` You see the session as it was at ${at}.` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  text: { flex: 1, color: colors.textDim, fontSize: 13 },
});
