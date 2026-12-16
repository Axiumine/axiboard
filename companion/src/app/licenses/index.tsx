// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text } from 'react-native';

import { LICENSES } from '@/licenses/list';
import { LICENSES_INTRO, licenseTitle } from '@/licenses/model';
import { colors, spacing } from '@/theme';

/** The licences of the app and of the software in it; a tap shows one's text. */
export default function LicensesScreen() {
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={LICENSES}
      keyExtractor={licenseTitle}
      ListHeaderComponent={<Text style={styles.intro} selectable>{LICENSES_INTRO}</Text>}
      renderItem={({ item, index }) => (
        <Pressable
          onPress={() => router.push({ pathname: '/licenses/[index]', params: { index: String(index) } })}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Text style={styles.name}>{licenseTitle(item)}</Text>
          <Text style={styles.license}>{item.license}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm },
  intro: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginBottom: spacing.sm },
  row: { backgroundColor: colors.surface, borderRadius: 10, padding: spacing.md, gap: 3 },
  pressed: { opacity: 0.7 },
  name: { color: colors.text, fontSize: 15 },
  license: { color: colors.textFaint, fontSize: 12 },
});
