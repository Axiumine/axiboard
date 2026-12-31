// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Catalog list: the user's own agents that never worked, then the ready ones by area. An area is closed until it is
// opened, or a search finds something in it.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openAgentPage } from '@/agents/routes';
import { useCatalogCommands } from '@/agents/roster/useCatalogCommands';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { chrome, colors, spacing } from '@/theme';
import { catalogRef, type CatalogAgentRow } from '@axiboard/shared/agent-catalog';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { OWN_SECTION, type CatalogSection } from '@axiboard/shared/agents-catalog-list';
import type { AgentEntry } from './AgentRows';

type Props = { sections: readonly CatalogSection<AgentProfileRow>[]; entry: AgentEntry; isSearching: boolean };

export function CatalogList({ sections, entry, isSearching }: Props) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const { busy, newSession } = useCatalogCommands();
  const toggle = (id: string) => {
    const next = new Set(toggled);
    if (!next.delete(id)) next.add(id);
    setToggled(next);
  };
  return sections.map(({ id, name, entries }) => {
    // The user's own are few, and the first thing they look for.
    const shows = isSearching || toggled.has(id) !== (id === OWN_SECTION);
    return (
      <View key={id}>
        <Pressable onPress={() => toggle(id)} style={styles.area} accessibilityRole="button" accessibilityLabel={`${name}, ${entries.length}`} accessibilityState={{ expanded: shows }}>
          <Ionicons name={shows ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
          <Text style={styles.title}>
            {name} {entries.length}
          </Text>
        </Pressable>
        {shows ? entries.map(({ agent, row }) => (row ? entry(row) : <CatalogRow key={agent.id} agent={agent} isBusy={busy} onStart={() => newSession(agent.id)} />)) : null}
      </View>
    );
  });
}

function CatalogRow({ agent, isBusy, onStart }: { agent: CatalogAgentRow; isBusy: boolean; onStart: () => void }) {
  return (
    <View style={styles.row}>
      <Pressable onPress={() => openAgentPage(catalogRef(agent.id))} style={({ pressed }) => [styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${agent.name}, ${agent.role}`}>
        <AgentBadge icon={agent.icon} color={agent.color} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {agent.name}
          </Text>
          <Text style={styles.meta} numberOfLines={2}>
            {agent.role}
          </Text>
        </View>
      </Pressable>
      <Pressable onPress={onStart} disabled={isBusy} style={styles.side} accessibilityRole="button" accessibilityLabel={`New session with ${agent.name}`} accessibilityState={{ disabled: isBusy }}>
        <Ionicons name="add" size={20} color={colors.accent} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.lg },
  title: { color: colors.textDim, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  side: { width: 44, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingLeft: spacing.lg },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12 },
});
