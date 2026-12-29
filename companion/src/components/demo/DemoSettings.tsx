// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DonateBox } from '@/components/DonateBox';
import { closeDemo } from '@/demo/open';
import { COMPUTER, mobileVersionText } from '@/settings/rows';
import { APP_VERSION } from '@/tabs/useTabNumbers';
import { colors, spacing } from '@/theme';

/** Settings' Computer tab in the demo, where there is no computer to show. */
export function DemoSettings() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>You are in the demo</Text>
        <Text style={styles.text}>Everything here is made-up sample data: no computer is connected and nothing is sent. To use the app, leave the demo and pair it with Axiboard on your own computer.</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>{COMPUTER.mobileVersion}</Text>
        <Text style={styles.title}>{mobileVersionText(APP_VERSION)}</Text>
      </View>
      <Pressable onPress={() => router.push('/licenses')} style={styles.button} accessibilityRole="button">
        <Text style={styles.buttonText}>{COMPUTER.licenses}</Text>
      </Pressable>
      <Pressable onPress={closeDemo} style={styles.button} accessibilityRole="button">
        <Text style={styles.buttonText}>Leave demo</Text>
      </Pressable>
      {/* As the Computer tab has it: the demo hides nothing of the app. */}
      <DonateBox />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, gap: spacing.xs },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  text: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
  label: { color: colors.textFaint, fontSize: 12 },
  button: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, alignItems: 'center' },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
