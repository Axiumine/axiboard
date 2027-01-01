// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the agents, as the desktop's: Catalog, with the ready ones by area and the user's own that never worked,
// Used, and Squads with a computer that has them. Each says how many of it the search finds.

import { StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { setAgentsList, useAgentsList } from '@/agents/roster/order-store';
import { Chips } from '@/components/form';
import { SectionLink } from '@/components/project/Section';
import { SquadRows } from '@/components/agents/squads/SquadRows';
import { colors, spacing } from '@/theme';
import type { AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { CATALOG_WORDS, catalogSections, countEntries, firstList, usedAgents, type AgentsListId } from '@axiboard/shared/agents-catalog-list';
import { SQUADS_WORDS, matchingSquads } from '@axiboard/shared/agents-squads-text';
import { AGENT_LIST_WORDS, matchingAgents, orderedAgents, type AgentsOrder } from '@axiboard/shared/agents-roster-list';
import { UsedSections, useAgentEntries } from './AgentRows';
import { CatalogList } from './CatalogList';

type Props = { rows: readonly AgentProfileRow[]; catalog: AgentCatalogList; query: string; order: AgentsOrder };

/** What there is to say when the list on screen has nothing to show. */
function nothingText(list: AgentsListId, isSearching: boolean, catalog: AgentCatalogList): string {
  if (list === 'squads') return isSearching ? SQUADS_WORDS.none : SQUADS_WORDS.about;
  if (isSearching) return CATALOG_WORDS.noMatch;
  if (list === 'used') return CATALOG_WORDS.noneUsed;
  return catalog.agents.length ? CATALOG_WORDS.allUsed : AGENT_LIST_WORDS.none;
}

export function AgentLists({ rows, catalog, query, order }: Props) {
  const squads = useAgentRead('get-agent-squads', []);
  const picked = useAgentsList();
  // The list picked with another computer may not be one of this one's.
  const list = picked && (picked !== 'squads' || squads.supported) ? picked : firstList(rows);
  const { entry, menu } = useAgentEntries();
  const ordered = orderedAgents(rows, order);
  const used = usedAgents(matchingAgents(ordered, query));
  const sections = catalogSections(catalog, ordered, query);
  const isSearching = !!query.trim();
  const foundSquads = matchingSquads(squads.data?.squads ?? [], query);
  const isEmpty = !{ catalog: sections, used, squads: foundSquads }[list].length;
  const items: { key: AgentsListId; label: string }[] = [{ key: 'catalog', label: `${CATALOG_WORDS.catalog} ${countEntries(sections)}` }, { key: 'used', label: `${CATALOG_WORDS.used} ${used.length}` }, ...(squads.supported ? [{ key: 'squads' as const, label: `${CATALOG_WORDS.squads} ${foundSquads.length}` }] : [])];
  return (
    <>
      <View style={styles.lists}>
        <Chips items={items} selected={list} onSelect={setAgentsList} />
      </View>
      {isEmpty ? (
        <View style={styles.state}>
          <Text style={styles.note}>{list === 'squads' && squads.error ? `${SQUADS_WORDS.unread} ${squads.error.message}` : nothingText(list, isSearching, catalog)}</Text>
          {list === 'used' && !isSearching ? <SectionLink label={CATALOG_WORDS.browse} onPress={() => setAgentsList('catalog')} /> : null}
        </View>
      ) : null}
      {list === 'used' ? <UsedSections rows={used} entry={entry} isSearching={isSearching} /> : list === 'squads' ? <SquadRows squads={foundSquads} /> : <CatalogList sections={sections} entry={entry} isSearching={isSearching} />}
      {menu}
    </>
  );
}

const styles = StyleSheet.create({
  lists: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  state: { padding: spacing.lg, gap: spacing.sm },
  note: { color: colors.textFaint, fontSize: 13, lineHeight: 18 },
});
