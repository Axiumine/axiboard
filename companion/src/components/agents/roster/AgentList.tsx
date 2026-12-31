// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the agents with a computer that lets them be changed, as the desktop's sidebar: search, Recent or Name, and
// the agents. With a computer that has a catalog of ready agents they are in two lists (AgentLists); with an older one, in
// the single list of those it has.

import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useHasCatalog } from '@/agents/queries';
import { openNewAgent } from '@/agents/routes';
import { setAgentsOrder, useAgentsOrder } from '@/agents/roster/order-store';
import { Chips, Field, PrimaryButton } from '@/components/form';
import { SectionLink } from '@/components/project/Section';
import { colors, spacing } from '@/theme';
import type { AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AGENT_LIST_WORDS, matchingAgents, orderedAgents, type AgentsOrder } from '@axiboard/shared/agents-roster-list';
import { AgentLists } from './AgentLists';
import { UsedSections, useAgentEntries } from './AgentRows';

const ORDERS: readonly { key: AgentsOrder; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'name', label: 'Name' },
];

/** A catalog that cannot be read is an empty one: the user's agents are there without it. */
const NO_CATALOG: AgentCatalogList = { areas: [], agents: [] };

/**
 * The catalog, when there are two lists to show: null for a computer that has none, or whose agents do not say when they
 * first worked; undefined while it is read.
 */
function useCatalog(rows: readonly AgentProfileRow[] | undefined): AgentCatalogList | null | undefined {
  const has = useHasCatalog();
  const read = useAgentRead('get-agent-catalog', []);
  if (!has || !rows || rows.some((row) => row.firstUsedAt === undefined)) return null;
  return read.data ?? (read.loading ? undefined : NO_CATALOG);
}

export function AgentList() {
  const read = useAgentRead('get-agent-profiles', []);
  const [query, setQuery] = useState('');
  const order = useAgentsOrder();
  const rows = read.data;
  const catalog = useCatalog(rows);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      {rows?.length || catalog ? (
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
      {rows && catalog ? <AgentLists rows={rows} catalog={catalog} query={query} order={order} /> : <Body read={read} isReadingCatalog={catalog === undefined} query={query} order={order} />}
    </ScrollView>
  );
}

type Read = { data: AgentProfileRow[] | undefined; loading: boolean; online: boolean; error: Error | null };

/** The single list, and what stands for either before it is read. */
function Body({ read, isReadingCatalog, query, order }: { read: Read; isReadingCatalog: boolean; query: string; order: AgentsOrder }) {
  const rows = read.data;
  const reading = <ActivityIndicator color={colors.accent} style={styles.state} accessibilityLabel={AGENT_LIST_WORDS.loading} />;
  if (!rows) {
    if (read.loading) return reading;
    return read.online || read.error ? null : <Text style={[styles.note, styles.state]}>The computer is not connected.</Text>;
  }
  if (isReadingCatalog) return reading;
  if (!rows.length) return <First />;
  const found = orderedAgents(matchingAgents(rows, query), order);
  if (!found.length) return <Text style={[styles.note, styles.state]}>{AGENT_LIST_WORDS.noMatch}</Text>;
  return <Single rows={found} isSearching={!!query.trim()} />;
}

function Single({ rows, isSearching }: { rows: readonly AgentProfileRow[]; isSearching: boolean }) {
  const { entry, menu } = useAgentEntries();
  return (
    <>
      <UsedSections rows={rows} entry={entry} isSearching={isSearching} />
      {menu}
    </>
  );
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  tools: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  state: { padding: spacing.lg, gap: spacing.sm },
  note: { color: colors.textFaint, fontSize: 13, lineHeight: 18 },
  first: { color: colors.text, fontSize: 17, fontWeight: '600' },
});
