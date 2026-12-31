// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each version of the instructions did, from what the computer already keeps of its sessions.

import { StyleSheet, Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { InfoRow, Section } from '@/components/project/Section';
import { colors } from '@/theme';
import { costText, RESULT_HEADS, RESULTS_NOTE } from '@axiboard/shared/agents-words-overview';

export function ResultsCard({ agentId }: { agentId: string }) {
  const rows = useAgentRead('get-agent-results', [agentId]).data;
  if (!rows?.length) return null;
  const [version, sessions, files, merged, closed, cost] = RESULT_HEADS;
  return (
    <Section title="Results">
      <Text style={styles.note}>by version of the instructions</Text>
      {rows.map((row) => (
        <InfoRow key={row.revision} title={`${version} ${row.revision}`} meta={`${sessions} ${row.sessions} · ${files} ${row.files} · ${merged} ${row.merged} · ${closed} ${row.closed} · ${cost} ${costText(row)}`} />
      ))}
      <Text style={styles.note}>{RESULTS_NOTE}</Text>
    </Section>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
});
