// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { agentChoices } from '@axiboard/shared/activity-text';
import type { ActivityAgentCount } from '@axiboard/shared/activity-types';

/**
 * Whose actions a list shows: everyone's, the session's own, or those of the subagents of one type, in the desktop's words. It is
 * there only when a subagent did something in what the list is about. A computer that cannot search by agent sends no `agents`, so
 * nothing is offered and nothing is asked of it.
 */
export function AgentFilter({ agents, value, onChange }: { agents: readonly ActivityAgentCount[] | undefined; value: string; onChange: (value: string) => void }) {
  const choices = agentChoices(agents ?? [], value);
  if (!choices.length) return null;
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Agent">
      {choices.map(({ id, label }) => {
        const on = id === value;
        return (
          <Pressable key={id} onPress={() => onChange(id)} style={[styles.choice, on && styles.choiceOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
            <Text style={[styles.text, on && styles.textOn]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingVertical: spacing.sm },
  choice: { maxWidth: '100%', justifyContent: 'center', minHeight: ON_COMPUTER ? 32 : 38, paddingHorizontal: spacing.md, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  choiceOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  text: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  textOn: { color: '#e4e4fa' },
});
