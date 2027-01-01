// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads: a page of its own on a phone, a page of the index on a computer. The squads, the agents that
// sessions can call, and the JSON files of both.
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openSquad } from '@/agents/squads/useSquadCommands';
import { Chips, Field, Hint } from '@/components/form';
import { KButton, KError, KLoading, kstyles } from '@/components/knowledge/parts';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { SQUADS_WORDS, matchingSquads } from '@axiboard/shared/agents-squads-text';
import { AgentsFiles } from './AgentsFiles';
import { ListedAgents } from './ListedAgents';
import { SquadRows } from './SquadRows';

type Part = 'squads' | 'agents' | 'files';
const PARTS: readonly { key: Part; label: string }[] = [
  { key: 'squads', label: SQUADS_WORDS.squads },
  { key: 'agents', label: SQUADS_WORDS.agents },
  { key: 'files', label: SQUADS_WORDS.files },
];

export function AgentsSquadsPage() {
  const can = useCapability('save-agent-squad');
  const [part, setPart] = useState<Part>('squads');
  if (!can) return <Text style={[kstyles.help, styles.tools]}>Update Axiboard on the computer to change agents and squads from here.</Text>;
  return (
    <View style={styles.fill}>
      <View style={styles.tools}>
        <Chips items={PARTS} selected={part} onSelect={setPart} />
      </View>
      {part === 'squads' ? <Squads /> : part === 'agents' ? <ListedAgents /> : <AgentsFiles />}
    </View>
  );
}

function Squads() {
  const read = useAgentRead('get-agent-squads', []);
  const [query, setQuery] = useState('');
  if (!read.data) return <View style={styles.tools}>{read.error ? <KError error={read.error} /> : <KLoading text={SQUADS_WORDS.loading} />}</View>;
  const found = matchingSquads(read.data.squads, query);
  return (
    <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      <View style={styles.tools}>
        <Hint>{SQUADS_WORDS.about}</Hint>
        <View style={styles.buttons}>
          <KButton label={`${SQUADS_WORDS.create}…`} primary onPress={() => openSquad()} />
        </View>
        <Field value={query} onChangeText={setQuery} placeholder="Search squads" accessibilityLabel="Search squads" returnKeyType="search" />
      </View>
      {found.length ? <SquadRows squads={found} /> : <Text style={[kstyles.help, styles.tools]}>{SQUADS_WORDS.none}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  tools: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  list: { paddingBottom: 48 },
  buttons: { flexDirection: 'row' },
});
