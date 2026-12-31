// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { agentColor, agentIcon } from '@/agents/model';
import { useHasAgents } from '@/agents/queries';
import { openAgentPage } from '@/agents/routes';
import { rowColors as colors } from '@/theme';

/** An agent's icon in its colour. */
export function AgentBadge({ icon, color, size = 32 }: { icon: string; color: string; size?: number }) {
  const tint = agentColor(color);
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 4, borderColor: tint }]}>
      <Ionicons name={agentIcon(icon)} size={Math.round(size * 0.55)} color={tint} />
    </View>
  );
}

/** The mark's words, in the row's line. */
function MarkText({ name, label, gone }: { name: string; label?: string; gone?: boolean }) {
  return (
    <Text style={[styles.mark, gone && styles.gone]} numberOfLines={1} accessibilityLabel={label}>
      <Ionicons name="person-circle-outline" size={11} color={gone ? colors.textFaint : colors.accent} /> {name}
    </Text>
  );
}

/** The mark of an agent the computer lists: a press opens its page. One it lists no more says it was deleted. */
function KnownMark({ agentId, name }: { agentId: string; name: string }) {
  const has = useHasAgents();
  const agents = useAgentRead('get-agent-profiles', has ? [] : null).data;
  const agent = agents?.find((one) => one.id === agentId);
  if (agents && !agent) {
    const gone = `${name} (deleted agent)`;
    return (
      <View style={styles.hold}>
        <MarkText name={gone} label={gone} gone />
      </View>
    );
  }
  if (!agent) {
    return (
      <View style={styles.hold}>
        <MarkText name={name} label={`agent ${name}`} />
      </View>
    );
  }
  return (
    <Pressable style={styles.hold} hitSlop={TOUCH} onPress={() => openAgentPage(agentId)} accessibilityRole="button" accessibilityLabel={`Agent: ${agent.name}`}>
      <MarkText name={name} />
    </Pressable>
  );
}

/** The mark of a session of an agent, on its row: the name it has or had. Nothing for any other session. */
export function AgentMark({ agentId, name }: { agentId?: string | null; name?: string | null }) {
  if (!name) return null;
  if (agentId) return <KnownMark agentId={agentId} name={name} />;
  return (
    <View style={styles.hold}>
      <MarkText name={name} label={`agent ${name}`} />
    </View>
  );
}

/** With the mark's own height, a target of 44 that does not make the row taller. */
const TOUCH = { top: 14, bottom: 14, left: 6, right: 6 };

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  hold: { flexShrink: 1, maxWidth: '50%' },
  gone: { color: colors.textFaint },
  mark: { color: colors.accent, fontSize: 11, fontWeight: '600', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
});
