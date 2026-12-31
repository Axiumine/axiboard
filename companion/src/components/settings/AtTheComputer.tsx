// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** What is done at the computer alone, and why: each is seen here, so nobody looks for it in vain. */
const ROWS: readonly { title: string; why: string }[] = [
  { title: 'Mobile access', why: 'It opens the computer to the outside. From here you see whether the connection is there.' },
  { title: 'Apps outside Axiboard', why: 'They let other programs reach your projects, so they are allowed by who sits at the computer.' },
  { title: 'Keyboard shortcuts', why: 'They are the keys of that computer.' },
  { title: 'Show in folder and Open with', why: 'They act on the computer. From here, download a file or share it with another app.' },
];

/** Where something is done, under it: a lock and the computer's name. */
export function OnlyOn() {
  const name = useConnection((s) => s.desktop?.name ?? 'the computer');
  return (
    <View style={styles.where}>
      <Ionicons name="lock-closed-outline" size={13} color={colors.textDim} />
      <Text style={styles.why}>{`Only on ${name}`}</Text>
    </View>
  );
}

export function AtTheComputer() {
  return (
    <View style={styles.card}>
      <Text style={styles.heading} accessibilityRole="header">
        Done at the computer
      </Text>
      {ROWS.map(({ title, why }) => (
        <View key={title} style={styles.row}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.why}>{why}</Text>
          <OnlyOn />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, gap: spacing.md },
  heading: { color: colors.textDim, fontSize: 12 },
  row: { gap: 2 },
  title: { color: colors.text, fontSize: 15 },
  where: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  why: { color: colors.textDim, fontSize: 12 },
});
