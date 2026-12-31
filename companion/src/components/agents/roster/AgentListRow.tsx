// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent in the list: its mark, name and what it runs on, what its sessions do, the drawer of the last ones, New
// session with it, and its menu (the button or a long press).

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { openAgentPage } from '@/agents/routes';
import { startSession } from '@/agents/roster/useAgentCommands';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { chrome, colors, spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { agentSubLine, whyNotStartable } from '@axiboard/shared/agents-roster-list';
import { AgentDrawer } from './AgentDrawer';

type Props = { agent: AgentProfileRow; isOpen: boolean; isBusy: boolean; onToggle: () => void; onMenu: () => void };

export function AgentListRow({ agent, isOpen, isBusy, onToggle, onMenu }: Props) {
  return (
    <View style={styles.entry}>
      <View style={styles.row}>
        <Pressable onPress={onToggle} style={styles.side} accessibilityRole="button" accessibilityLabel={`Sessions of ${agent.name}`} accessibilityState={{ expanded: isOpen }}>
          <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textFaint} />
        </Pressable>
        <RowText agent={agent} isBusy={isBusy} onMenu={onMenu} />
        {whyNotStartable(agent) ? null : (
          <Pressable onPress={() => startSession(agent.id)} style={styles.side} accessibilityRole="button" accessibilityLabel={`New session with ${agent.name}`}>
            <Ionicons name="add" size={20} color={colors.accent} />
          </Pressable>
        )}
        <Pressable onPress={onMenu} style={styles.side} accessibilityRole="button" accessibilityLabel={`More for ${agent.name}`}>
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textDim} />
        </Pressable>
      </View>
      {isOpen ? <AgentDrawer agentId={agent.id} /> : null}
    </View>
  );
}

function RowText({ agent, isBusy, onMenu }: { agent: AgentProfileRow; isBusy: boolean; onMenu: () => void }) {
  const { attention, running } = agent.figures;
  const word = attention ? 'Needs input' : isBusy ? 'Working' : 'Open';
  const count = attention || running;
  const about = [AGENT_CLI_LABELS[agent.cli], agent.scheduled ? 'on a schedule' : null, agent.approved ? null : 'not approved', count ? `${count} ${word}` : null];
  return (
    <Pressable onPress={() => openAgentPage(agent.id)} onLongPress={onMenu} style={({ pressed }) => [styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={[agent.name, ...about].filter(Boolean).join(', ')}>
      <AgentBadge icon={agent.icon} color={agent.color} />
      <View style={styles.text}>
        <View style={styles.line}>
          <Text style={styles.name} numberOfLines={1}>
            {agent.name}
          </Text>
          {agent.scheduled ? <Ionicons name="time-outline" size={12} color={colors.textFaint} /> : null}
          {count ? <View style={[styles.dot, { backgroundColor: attention ? colors.attention : isBusy ? colors.running : colors.textFaint }]} /> : null}
          {count ? <Text style={styles.meta}>{count}</Text> : null}
        </View>
        <Text style={styles.meta} numberOfLines={2}>
          {[AGENT_CLI_LABELS[agent.cli], agentSubLine(agent), agent.approved ? null : 'Not approved'].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  entry: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center' },
  side: { width: 44, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  text: { flex: 1, minWidth: 0, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: colors.text, fontSize: 15 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  meta: { color: colors.textFaint, fontSize: 12 },
});
