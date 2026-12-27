// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { refreshRepo } from '@/git/stage-requests';
import { colors, spacing } from '@/theme';

/** A repository the computer could not read: why, and a way to ask again. */
export function UnreadRepository({ projectId, folder, error }: { projectId: string; folder: string; error: string }) {
  const queryClient = useQueryClient();
  const [reading, setReading] = useState(false);
  const retry = () => {
    setReading(true);
    refreshRepo(queryClient, projectId, folder)
      .catch(() => {})
      .finally(() => setReading(false));
  };
  return (
    <>
      <Text style={styles.error}>Could not read this repository: {error}</Text>
      <Pressable onPress={retry} disabled={reading} style={styles.retry} accessibilityRole="button" accessibilityLabel="Try to read the repository again">
        {reading ? <ActivityIndicator size="small" color={colors.accent} /> : <Text style={styles.link}>Try again</Text>}
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  error: { color: colors.danger, fontSize: 13 },
  retry: { paddingVertical: spacing.sm, alignSelf: 'flex-start' },
  link: { color: colors.accent, fontSize: 15 },
});
