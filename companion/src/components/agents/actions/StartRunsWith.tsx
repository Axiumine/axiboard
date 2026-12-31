// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Runs with" in the plan's Start: what the agent picked in the sheet brings, shown before a session of it starts.

import { StyleSheet, View } from 'react-native';

import type { RunsWithState } from '@/agents/actions/useRunsWith';
import { spacing } from '@/theme';
import { RunsWith } from './RunsWith';

export function StartRunsWith({ state }: { state: RunsWithState }) {
  if (!state.on) return null;
  return (
    <View style={styles.block}>
      <RunsWith state={state} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: spacing.xl, paddingBottom: spacing.md, gap: spacing.sm },
});
