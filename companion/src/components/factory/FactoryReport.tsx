// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { SEEN, SUPERVISE } from '@/factory/jobs-model';
import { colors, spacing } from '@/theme';
import { REPORT_SEEN, REPORT_TITLE, superviseLabel, type ReportGroup } from '@axiboard/shared/factory-board-model';
import type { FactoryLevelDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';

/**
 * "While you were away": what the factory did since the user last looked, with the decisions it took alone. Got it tells the computer
 * the user looked (the report goes away); a project that merges alone also offers the step down to the pull request.
 */
export function FactoryReport({ groups, level, busy, onSend }: { groups: ReportGroup[]; level: FactoryLevelDto; busy: boolean; onSend: (action: FactoryRemoteAction) => void }) {
  const supervise = superviseLabel(level);
  return (
    <Section title={REPORT_TITLE}>
      {groups.map((group) => (
        <View key={group.label} style={styles.group}>
          <Text style={styles.head}>{group.label} · {group.rows.length}</Text>
          {group.rows.map((row) => (
            <View key={`${group.label}:${row.jobId}`} style={styles.row}>
              <Text style={styles.title}>{row.title}</Text>
              {row.note === undefined ? null : <Text style={styles.note}>{row.note}</Text>}
            </View>
          ))}
        </View>
      ))}
      <View style={styles.actions}>
        <FactoryButton label={REPORT_SEEN} disabled={busy} onPress={() => onSend(SEEN)} />
        {supervise === null ? null : <FactoryButton label={supervise} disabled={busy} onPress={() => onSend(SUPERVISE)} />}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  group: { gap: 2, marginBottom: spacing.sm },
  head: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  row: { paddingVertical: 2 },
  title: { color: colors.text, fontSize: 14 },
  note: { color: colors.textFaint, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
});
