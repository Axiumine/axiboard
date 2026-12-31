// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a screen of the agents that is not written yet, and of an address that names nothing.

import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

function Page({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.page}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

export const NotHereYet = ({ title }: { title: string }) => <Page title={title} text="Not here yet." />;

export const CannotOpen = ({ title }: { title: string }) => <Page title={title} text="This cannot be opened." />;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  text: { color: colors.textFaint, fontSize: 13 },
});
