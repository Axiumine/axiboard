// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent's actions where a prompt is written for it (New session, a scheduled task): picking one writes its prompt.

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';

export function ActionChips({ actions, onPick }: { actions: readonly AgentAction[]; onPick: (action: AgentAction) => void }) {
  return (
    <View style={styles.chips}>
      {actions.map((action) => (
        <Pressable key={action.id} onPress={() => onPick(action)} style={styles.chip} accessibilityRole="button" accessibilityLabel={action.name} accessibilityHint="Use as the prompt">
          <Text style={styles.text}>{action.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 22, borderWidth: 1, borderColor: colors.border },
  text: { color: colors.textDim, fontSize: 14 },
});
