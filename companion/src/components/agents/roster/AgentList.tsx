// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the agents with a computer that lets them be changed, as the desktop's sidebar: search, Recent or Name,
// the agents, those on a schedule apart, and the archived ones closed until opened or found.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openNewAgent } from '@/agents/routes';
import { setAgentsOrder, useAgentsOrder } from '@/agents/roster/order-store';
import { useAgentCommands } from '@/agents/roster/useAgentCommands';
import { useSessionFacts } from '@/agents/roster/useSessionFacts';
import { Chips, Field, PrimaryButton } from '@/components/form';
import { SectionLink } from '@/components/project/Section';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AGENT_LIST_WORDS, matchingAgents, orderedAgents, type AgentsOrder } from '@axiboard/shared/agents-roster-list';
import { AgentListRow } from './AgentListRow';

const ORDERS: readonly { key: AgentsOrder; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'name', label: 'Name' },
];

export function AgentList() {
  const read = useAgentRead('get-agent-profiles', []);
  const [query, setQuery] = useState('');
  const order = useAgentsOrder();
  const rows = read.data;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      {rows?.length ? (
        <View style={styles.tools}>
          <Field value={query} onChangeText={setQuery} placeholder="Search agents..." accessibilityLabel="Search agents" returnKeyType="search" />
          <Chips items={ORDERS} selected={order} onSelect={setAgentsOrder} />
        </View>
      ) : null}
      {read.error ? (
        <View style={styles.state}>
          <Text style={styles.note}>
            {AGENT_LIST_WORDS.unread} {read.error.message}
          </Text>
          <SectionLink label="Retry" onPress={() => void read.reload()} />
        </View>
      ) : null}
      <Body read={read} query={query} order={order} />
    </ScrollView>
  );
}

function Body({ read, query, order }: { read: { data: AgentProfileRow[] | undefined; loading: boolean; online: boolean; error: Error | null }; query: string; order: AgentsOrder }) {
  const rows = read.data;
  if (!rows) {
    if (read.loading) return <ActivityIndicator color={colors.accent} style={styles.state} accessibilityLabel={AGENT_LIST_WORDS.loading} />;
    return read.online || read.error ? null : <Text style={[styles.note, styles.state]}>The computer is not connected.</Text>;
  }
  if (!rows.length) return <First />;
  const found = orderedAgents(matchingAgents(rows, query), order);
  if (!found.length) return <Text style={[styles.note, styles.state]}>{AGENT_LIST_WORDS.noMatch}</Text>;
  return <Sections rows={found} isSearching={!!query.trim()} />;
}

/** With no agent: what one is, and how to make one. */
function First() {
  return (
    <View style={styles.state}>
      <Text style={styles.first} accessibilityRole="header">
        {AGENT_LIST_WORDS.first}
      </Text>
      <Text style={styles.note}>{AGENT_LIST_WORDS.firstText}</Text>
      <PrimaryButton label="New agent" onPress={openNewAgent} />
    </View>
  );
}

function Sections({ rows, isSearching }: { rows: readonly AgentProfileRow[]; isSearching: boolean }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<AgentProfileRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const { isAgentBusy } = useSessionFacts();
  const { rowMenu } = useAgentCommands();
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  const entries = (list: readonly AgentProfileRow[]) => list.map((agent) => <AgentListRow key={agent.id} agent={agent} isOpen={open.has(agent.id)} isBusy={isAgentBusy(agent.id)} onToggle={() => toggle(agent.id)} onMenu={() => setMenu(agent)} />);
  const active = rows.filter((row) => row.status === 'active');
  const yours = active.filter((row) => !row.scheduled);
  const scheduled = active.filter((row) => row.scheduled);
  const archived = rows.filter((row) => row.status === 'archived');
  const shows = showArchived || isSearching;
  return (
    <>
      {yours.length ? <Title text={AGENT_LIST_WORDS.yours} /> : null}
      {entries(yours)}
      {scheduled.length ? <Title text={AGENT_LIST_WORDS.scheduled} /> : null}
      {entries(scheduled)}
      {archived.length ? (
        <Pressable onPress={() => setShowArchived(!showArchived)} style={styles.archived} accessibilityRole="button" accessibilityState={{ expanded: shows }}>
          <Ionicons name={shows ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
          <Text style={styles.title}>
            {AGENT_LIST_WORDS.archived} {archived.length}
          </Text>
        </Pressable>
      ) : null}
      {shows ? entries(archived) : null}
      <Sheet visible={!!menu} title={menu?.name} options={menu ? rowMenu(menu) : []} onClose={() => setMenu(null)} />
    </>
  );
}

const Title = ({ text }: { text: string }) => (
  <Text style={[styles.title, styles.section]} accessibilityRole="header">
    {text}
  </Text>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  tools: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  state: { padding: spacing.lg, gap: spacing.sm },
  note: { color: colors.textFaint, fontSize: 13, lineHeight: 18 },
  first: { color: colors.text, fontSize: 17, fontWeight: '600' },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  archived: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg },
});
