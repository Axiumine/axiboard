// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents of Settings › Agents & Squads: every one there is, whether sessions can call it, and the way back to the
// catalog's. Its words are changed on its page.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openAgentPage } from '@/agents/routes';
import { useListedAgent } from '@/agents/squads/useListedAgent';
import { AgentBadge } from '@/components/agents/AgentBadge';
import { Field, Hint, SelectRow } from '@/components/form';
import { KError, KLoading } from '@/components/knowledge/parts';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import { AGENTS_SHOWN, SQUADS_WORDS, listedAgents, type ListedAgent } from '@axiboard/shared/agents-squads-text';

const NONE: readonly string[] = [];

export function ListedAgents() {
  const catalog = useAgentRead('get-agent-catalog', []);
  const rows = useAgentRead('get-agent-profiles', []);
  const changed = useAgentRead('get-changed-agents', []).data ?? NONE;
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('');
  const [menu, setMenu] = useState<ListedAgent | null>(null);
  const { busy, setCallable, agentMenu } = useListedAgent();
  if (!catalog.data || !rows.data) return <View style={styles.state}>{catalog.error || rows.error ? <KError error={catalog.error ?? rows.error} /> : <KLoading text="Reading the agents…" />}</View>;
  const areas = [...AGENTS_SHOWN, ...catalog.data.areas].map(({ id, name }) => ({ key: id, label: name }));
  const listed = listedAgents({ catalog: catalog.data, rows: rows.data }, { query, area, changed });
  return (
    <>
      <FlatList
        data={listed}
        keyExtractor={(one) => one.key}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.tools}>
            <Hint>{`The switch says whether sessions can call an agent. ${listed.length} shown.`}</Hint>
            <Field value={query} onChangeText={setQuery} placeholder="Search agents" accessibilityLabel="Search agents" returnKeyType="search" />
            <SelectRow title="Which agents" choices={areas} selected={area} onSelect={setArea} />
          </View>
        }
        ListEmptyComponent={<Text style={styles.none}>{SQUADS_WORDS.noAgent}</Text>}
        renderItem={({ item }) => <Row one={item} isBusy={busy} onCallable={(on) => setCallable(item, on)} onMenu={() => setMenu(item)} />}
        contentContainerStyle={styles.list}
      />
      <Sheet visible={!!menu} title={menu?.name} options={menu ? agentMenu(menu) : []} onClose={() => setMenu(null)} />
    </>
  );
}

const markOf = ({ agent, isChanged }: ListedAgent): string => (agent ? (isChanged ? 'Changed' : '') : 'Yours');

function Row({ one, isBusy, onCallable, onMenu }: { one: ListedAgent; isBusy: boolean; onCallable: (on: boolean) => void; onMenu: () => void }) {
  const mark = markOf(one);
  return (
    <View style={styles.row}>
      <Pressable onPress={() => openAgentPage(one.key)} onLongPress={onMenu} style={styles.main} accessibilityRole="button" accessibilityLabel={[one.name, mark, one.role].filter(Boolean).join(', ')}>
        <AgentBadge icon={one.icon} color={one.color} />
        <View style={styles.text}>
          <Text style={styles.name}>
            {one.name} <Text style={styles.meta}>{mark}</Text>
          </Text>
          <Text style={styles.meta} numberOfLines={2}>
            {one.role}
          </Text>
        </View>
      </Pressable>
      <Switch value={one.row?.callable ?? true} disabled={isBusy} onValueChange={onCallable} trackColor={{ true: colors.accent }} accessibilityLabel={`${SQUADS_WORDS.callable}: ${one.name}`} />
      <Pressable onPress={onMenu} style={styles.side} accessibilityRole="button" accessibilityLabel={`More for ${one.name}`}>
        <Ionicons name="ellipsis-horizontal" size={18} color={colors.textDim} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  state: { padding: spacing.lg },
  tools: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.sm },
  list: { paddingBottom: 48 },
  none: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingLeft: spacing.lg },
  side: { width: 44, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12 },
});
