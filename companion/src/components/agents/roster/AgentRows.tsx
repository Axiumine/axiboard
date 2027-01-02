// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the user's agents and their sections: yours, those on a schedule apart, and the archived ones closed until
// opened or found. The drawers and the menu of the rows are kept here, for whichever list shows them.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentCommands } from '@/agents/roster/useAgentCommands';
import { useSessionFacts } from '@/agents/roster/useSessionFacts';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AGENT_LIST_WORDS } from '@axiboard/shared/agents-roster-list';
import { AgentListRow } from './AgentListRow';

export type AgentEntry = (agent: AgentProfileRow) => React.ReactNode;

export function useAgentEntries(): { entry: AgentEntry; menu: React.ReactNode } {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<AgentProfileRow | null>(null);
  const { isAgentAwaiting, isAgentBusy } = useSessionFacts();
  const { rowMenu } = useAgentCommands();
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  return {
    entry: (agent) => <AgentListRow key={agent.id} agent={agent} isOpen={open.has(agent.id)} isBusy={isAgentBusy(agent.id)} isAwaiting={isAgentAwaiting(agent.id)} onToggle={() => toggle(agent.id)} onMenu={() => setMenu(agent)} />,
    menu: <Sheet visible={!!menu} title={menu?.name} options={menu ? rowMenu(menu) : []} onClose={() => setMenu(null)} />,
  };
}

export function UsedSections({ rows, entry, isSearching }: { rows: readonly AgentProfileRow[]; entry: AgentEntry; isSearching: boolean }) {
  const [showArchived, setShowArchived] = useState(false);
  const active = rows.filter((row) => row.status === 'active');
  const yours = active.filter((row) => !row.scheduled);
  const scheduled = active.filter((row) => row.scheduled);
  const archived = rows.filter((row) => row.status === 'archived');
  const shows = showArchived || isSearching;
  return (
    <>
      {yours.length ? <Title text={AGENT_LIST_WORDS.yours} /> : null}
      {yours.map(entry)}
      {scheduled.length ? <Title text={AGENT_LIST_WORDS.scheduled} /> : null}
      {scheduled.map(entry)}
      {archived.length ? (
        <Pressable onPress={() => setShowArchived(!showArchived)} style={styles.archived} accessibilityRole="button" accessibilityState={{ expanded: shows }}>
          <Ionicons name={shows ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
          <Text style={styles.title}>
            {AGENT_LIST_WORDS.archived} {archived.length}
          </Text>
        </Pressable>
      ) : null}
      {shows ? <View>{archived.map(entry)}</View> : null}
    </>
  );
}

const Title = ({ text }: { text: string }) => (
  <Text style={[styles.title, styles.section]} accessibilityRole="header">
    {text}
  </Text>
);

const styles = StyleSheet.create({
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  archived: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg },
});
