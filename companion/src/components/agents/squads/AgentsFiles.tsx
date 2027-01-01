// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of Settings › Agents & Squads: every squad and every agent as JSON, an import, and the way back to the defaults.
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { useOneAtATime } from '@/agents/roster/useAgentCommands';
import { exportAgents } from '@/agents/squads/files';
import { askFirst } from '@/agents/squads/useSquadCommands';
import { KButton, kstyles } from '@/components/knowledge/parts';
import { colors, spacing } from '@/theme';
import { RESTORE_QUESTIONS, SQUADS_WORDS, changedText } from '@axiboard/shared/agents-squads-text';
import type { AgentsFileKind } from '@axiboard/shared/remote/dto-agents-squads';

const TITLES: Record<AgentsFileKind, string> = { squads: 'Squads as JSON', agents: 'Agents as JSON' };

export function AgentsFiles() {
  const squads = useAgentRead('get-agent-squads', []).data;
  const agents = useAgentRead('get-changed-agents', []).data;
  return (
    <ScrollView contentContainerStyle={kstyles.page}>
      <View style={styles.part}>
        <Text style={kstyles.help}>{SQUADS_WORDS.importNote}</Text>
        <View style={styles.buttons}>
          <KButton label="Import…" onPress={() => router.push('/agents/import-json')} />
        </View>
      </View>
      <Kind kind="squads" changed={squads?.changedDefaults ?? 0} />
      <Kind kind="agents" changed={agents?.length ?? 0} />
    </ScrollView>
  );
}

function Kind({ kind, changed }: { kind: AgentsFileKind; changed: number }) {
  const [words, setWords] = useState('');
  const [exporting, setExporting] = useState(false);
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const run = async () => {
    setExporting(true);
    setWords(await exportAgents(kind).catch((err: Error) => err.message));
    setExporting(false);
  };
  const restore = () => askFirst(RESTORE_QUESTIONS[kind], () => once(() => send(kind === 'squads' ? 'restore-default-squads' : 'restore-default-agents', [])));
  return (
    <View style={styles.part}>
      <Text style={styles.name} accessibilityRole="header">
        {TITLES[kind]}
      </Text>
      <Text style={kstyles.help}>{SQUADS_WORDS.exportNote}</Text>
      <Text style={kstyles.help}>{changedText(kind, changed)}</Text>
      <View style={styles.buttons}>
        <KButton label={`Export ${kind}…`} busy={exporting} onPress={() => once(run)} />
        {changed ? <KButton label={`Restore default ${kind}`} busy={busy} onPress={restore} /> : null}
      </View>
      {words ? (
        <Text style={kstyles.help} accessibilityLiveRegion="polite">
          {words}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  part: { gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
