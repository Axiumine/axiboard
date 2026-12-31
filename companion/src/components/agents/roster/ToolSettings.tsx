// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which parts of Axiboard the sessions of an agent use: a switch for each, and the tools each one has.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { ErrorText, Hint, Label } from '@/components/form';
import { colors, spacing } from '@/theme';
import { AGENT_TOOL_GROUPS, type AgentDraft, type AgentProfile } from '@axiboard/shared/agent-profile';
import { SETTINGS_WORDS, TOOL_GROUPS, withToolGroup } from '@axiboard/shared/agents-roster-settings';
import type { AgentToolSet } from '@axiboard/shared/remote/dto-agents-profiles';

export function ToolSettings({ agent, busy, save }: { agent: AgentProfile; busy: boolean; save: (change: AgentDraft) => void }) {
  const sets = useAgentRead('get-agent-tool-sets', []);
  return (
    <>
      <Label>Axiboard tools</Label>
      <Hint>{SETTINGS_WORDS.tools}</Hint>
      <View style={styles.groups}>
        {AGENT_TOOL_GROUPS.map((group) => {
          const on = agent.toolGroups === null || agent.toolGroups.includes(group);
          return (
            <Pressable key={group} onPress={() => save({ toolGroups: withToolGroup(agent.toolGroups, group) })} disabled={busy} style={[styles.group, on && styles.groupOn]} accessibilityRole="switch" accessibilityState={{ checked: on, disabled: busy }} accessibilityLabel={TOOL_GROUPS[group].label}>
              <Text style={[styles.groupText, on && styles.groupTextOn]}>{TOOL_GROUPS[group].label}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorText>{sets.error?.message}</ErrorText>
      {sets.data?.map((set) => (
        <ToolList key={set.group} set={set} />
      ))}
    </>
  );
}

function ToolList({ set }: { set: AgentToolSet }) {
  const [open, setOpen] = useState(false);
  const { label, what } = TOOL_GROUPS[set.group];
  return (
    <>
      <Pressable onPress={() => setOpen(!open)} style={styles.head} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
        <View style={styles.headText}>
          <Text style={styles.name}>{label}</Text>
          <Hint>{what}</Hint>
        </View>
      </Pressable>
      {open
        ? set.tools.map((tool) => (
            <View key={tool.name} style={styles.tool}>
              <Hint mono>{tool.name}</Hint>
              <Hint>{tool.what}</Hint>
            </View>
          ))
        : null}
    </>
  );
}

const styles = StyleSheet.create({
  groups: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  group: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  groupOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  groupText: { color: colors.textDim, fontSize: 13 },
  groupTextOn: { color: colors.text },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  headText: { flex: 1 },
  name: { color: colors.text, fontSize: 14 },
  tool: { paddingLeft: spacing.xl, paddingBottom: spacing.sm },
});
