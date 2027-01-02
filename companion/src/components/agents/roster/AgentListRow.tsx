// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent in the list: its mark, name and what it runs on, what its sessions do, the drawer of the last ones, New
// session with it, and its menu (the button or a long press).

import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { openAgentPage } from '@/agents/routes';
import { startSession } from '@/agents/roster/useAgentCommands';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { chrome, colors, spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { agentSubLine, whyNotStartable } from '@axiboard/shared/agents-roster-list';
import { AgentDrawer } from './AgentDrawer';

type Props = { agent: AgentProfileRow; isOpen: boolean; isBusy: boolean; isAwaiting: boolean; onToggle: () => void; onMenu: () => void };

export function AgentListRow({ agent, isOpen, isBusy, isAwaiting, onToggle, onMenu }: Props) {
  return (
    <View style={styles.entry}>
      <View style={styles.row}>
        <Pressable onPress={onToggle} style={styles.side} accessibilityRole="button" accessibilityLabel={`Sessions of ${agent.name}`} accessibilityState={{ expanded: isOpen }}>
          <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textFaint} />
        </Pressable>
        <RowText agent={agent} isBusy={isBusy} isAwaiting={isAwaiting} onMenu={onMenu} />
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

/** What its open sessions do, when none of them asks for you. */
function doingOf({ isBusy, isAwaiting }: Pick<Props, 'isBusy' | 'isAwaiting'>): { word: string; dot: ViewStyle } {
  if (isBusy) return { word: 'Working', dot: { backgroundColor: colors.running } };
  return isAwaiting ? { word: 'Awaiting', dot: { borderWidth: 1.5, borderColor: colors.textFaint } } : { word: 'Open', dot: { backgroundColor: colors.textFaint } };
}

function RowText({ agent, isBusy, isAwaiting, onMenu }: Pick<Props, 'agent' | 'isBusy' | 'isAwaiting' | 'onMenu'>) {
  const { attention, running } = agent.figures;
  const { word, dot } = attention ? { word: 'Needs you', dot: { backgroundColor: colors.attention } } : doingOf({ isBusy, isAwaiting });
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
          {count ? <View style={[styles.dot, dot]} /> : null}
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
