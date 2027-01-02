// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One action in the list: what it asks, where it opens, its shortcut, and what can be done with it.

import Ionicons from '@expo/vector-icons/Ionicons';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { runAgentAction } from '@/agents/actions/run';
import { currentSelection } from '@/agents/actions/selection';
import { useAgentSend } from '@/agents/api';
import { colors, spacing } from '@/theme';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { showKeys } from '@axiboard/shared/agents-actions-keys';
import { deleteActionQuestion } from '@axiboard/shared/agents-actions-text';
import { useKeysOnMac } from './ShortcutField';

interface Props {
  action: AgentAction;
  index: number;
  count: number;
  onEdit: () => void;
}

function IconButton({ icon, label, disabled, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.icon, disabled && styles.off]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

/** Move and delete, one at a time: a second tap while one is on its way does nothing. */
function useRowWrites(action: AgentAction) {
  const { busy, send } = useAgentSend();
  const move = (toIndex: number) => void send('move-agent-action', [action.id, toIndex]);
  const remove = () =>
    Alert.alert(deleteActionQuestion(action.name), undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void send('remove-agent-action', [action.id]) },
    ]);
  return { busy, move, remove };
}

export function ActionRow({ action, index, count, onEdit }: Props) {
  const { busy, move, remove } = useRowWrites(action);
  const isMac = useKeysOnMac(action.shortcut);
  const where = action.opens === 'ask' ? 'Ask' : 'New session';
  return (
    <View style={styles.row}>
      <Text style={styles.name}>{action.name}</Text>
      <Text style={styles.prompt} numberOfLines={3}>
        {action.prompt}
      </Text>
      <Text style={styles.meta}>{action.shortcut ? `${where} · ${showKeys(action.shortcut, isMac)}` : where}</Text>
      <View style={styles.buttons}>
        <Pressable onPress={() => runAgentAction(action, currentSelection())} style={styles.run} accessibilityRole="button" accessibilityLabel={`Run ${action.name}`}>
          <Text style={styles.runText}>Run</Text>
        </Pressable>
        <View style={styles.spacer} />
        <IconButton icon="chevron-up" label={`Move ${action.name} up`} disabled={busy || index === 0} onPress={() => move(index - 1)} />
        <IconButton icon="chevron-down" label={`Move ${action.name} down`} disabled={busy || index === count - 1} onPress={() => move(index + 1)} />
        <IconButton icon="pencil-outline" label={`Edit ${action.name}`} disabled={busy} onPress={onEdit} />
        <IconButton icon="trash-outline" label={`Delete ${action.name}`} disabled={busy} onPress={remove} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: spacing.sm, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 15 },
  prompt: { color: colors.textDim, fontSize: 13 },
  meta: { color: colors.textFaint, fontSize: 12 },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  run: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  runText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  spacer: { flex: 1 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.3 },
});
