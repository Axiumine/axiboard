// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The icons and colors an agent can have, to pick from.

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { agentColor, agentIcon } from '@/agents/model';
import { colors, spacing } from '@/theme';
import { AGENT_COLORS, AGENT_ICONS, type AgentDraft } from '@axiboard/shared/agent-profile';

export function LookPicker({ icon, color, disabled, onPick }: { icon: string; color: string; disabled?: boolean; onPick: (change: AgentDraft) => void }) {
  return (
    <View style={[styles.look, disabled && styles.off]}>
      <View style={styles.row} accessibilityLabel="Icon">
        {AGENT_ICONS.map((name) => (
          <Pressable key={name} onPress={() => onPick({ icon: name })} disabled={disabled} style={[styles.cell, name === icon && styles.on]} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ selected: name === icon }}>
            <Ionicons name={agentIcon(name)} size={20} color={name === icon ? agentColor(color) : colors.textDim} />
          </Pressable>
        ))}
      </View>
      <View style={styles.row} accessibilityLabel="Color">
        {AGENT_COLORS.map((name) => (
          <Pressable key={name} onPress={() => onPick({ color: name })} disabled={disabled} style={[styles.cell, name === color && styles.on]} accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ selected: name === color }}>
            <View style={[styles.swatch, { backgroundColor: agentColor(name) }]} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  look: { gap: spacing.md },
  off: { opacity: 0.5 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cell: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  on: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  swatch: { width: 24, height: 24, borderRadius: 12 },
});
