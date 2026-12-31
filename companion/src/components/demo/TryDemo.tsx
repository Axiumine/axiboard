// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openDemo } from '@/demo/open';
import { useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';

/** On the pairing screen of an app with no computer yet: a look around without one (demo/demo.ts). */
export function TryDemo() {
  const fresh = useConnection((s) => s.loaded && !s.desktop && !s.desktops.length);
  if (!fresh) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>No computer at hand?</Text>
      <Text style={styles.text}>Look around the app with made-up sample data. No computer and no network needed.</Text>
      <Pressable onPress={openDemo} style={styles.button} accessibilityRole="button">
        <Text style={styles.buttonText}>Try the demo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  text: { color: colors.textDim, fontSize: 15, lineHeight: 20 },
  button: { backgroundColor: chrome.button.background, borderRadius: 10, paddingVertical: 13, alignItems: 'center', ...chrome.button.frame },
  buttonText: { color: chrome.button.text, fontSize: 17, fontWeight: '600' },
});
