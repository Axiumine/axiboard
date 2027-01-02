// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text } from 'react-native';

import type { CodeReview } from '@/git/useCodeReview';
import { colors } from '@/theme';

/** Starts or ends the Code Review of what is open, and says how far it is. */
export function ReviewButton({ review, files }: { review: CodeReview; files: readonly { path: string }[] }) {
  const { reviewed } = review;
  const read = reviewed ? files.filter(({ path }) => reviewed.has(path)).length : 0;
  return (
    <Text onPress={() => void (reviewed ? review.end() : review.start())} style={styles.text} accessibilityRole="button">
      {reviewed ? `End Code Review (${read}/${files.length})` : 'Start Code Review'}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.accent, fontSize: 12, fontWeight: '600', paddingVertical: 6 },
});
