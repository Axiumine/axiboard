// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import type { ReportButton } from '@/factory/jobs-model';
import { colors, spacing } from '@/theme';
import { REPORT_TITLE, type ReportGroup } from '@axiboard/shared/factory-board-model';
import type { FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';

/**
 * "While you were away": what the factory did since the user last looked, with the decisions it took alone. Got it tells the computer
 * the user looked (the report goes away); a project that merges alone also offers the step down to the pull request. With no buttons
 * (a computer that has only the reduced tab) it is read only.
 */
export function FactoryReport({ groups, buttons, busy, onSend }: { groups: ReportGroup[]; buttons: ReportButton[]; busy: boolean; onSend: (action: FactoryRemoteAction) => void }) {
  return (
    <Section title={REPORT_TITLE}>
      {groups.map((group) => (
        <View key={group.label} style={styles.group}>
          <Text style={styles.head}>{group.uncounted ? group.label : `${group.label} · ${group.rows.length}`}</Text>
          {group.rows.map((row) => (
            <View key={`${group.label}:${row.jobId}`} style={styles.row}>
              <Text style={styles.title}>{row.title}</Text>
              {row.note === undefined ? null : <Text style={styles.note}>{row.note}</Text>}
            </View>
          ))}
        </View>
      ))}
      {buttons.length === 0 ? null : (
        <View style={styles.actions}>
          {buttons.map((button) => (
            <FactoryButton key={button.label} label={button.label} disabled={busy} onPress={() => onSend(button.request)} />
          ))}
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  group: { gap: 2, marginBottom: spacing.sm },
  head: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  row: { paddingVertical: 2 },
  title: { color: colors.text, fontSize: 15 },
  note: { color: colors.textFaint, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
});
