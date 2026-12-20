// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { QueueBody, QueueRow } from '@/factory/queue-model';
import { colors, spacing } from '@/theme';
import { TRUST_BUTTON, TRY_AGAIN } from '@axiboard/shared/factory-queue-lists';

/** One work item: a check box (the queue) or a radio (one item). A row that has a job is grey with its stage and cannot be picked. */
function Row({ row, radio, onPick, onTrust }: { row: QueueRow; radio: boolean; onPick: (key: string) => void; onTrust: (login: string) => void }) {
  const taken = row.jobStage !== null;
  const icon = radio ? (row.checked ? 'radio-button-on' : 'radio-button-off') : row.checked ? 'checkbox' : 'square-outline';
  return (
    <View style={[styles.row, taken && styles.taken]}>
      <Pressable
        onPress={() => onPick(row.key)}
        disabled={taken}
        style={styles.pick}
        accessibilityRole={radio ? 'radio' : 'checkbox'}
        accessibilityState={{ checked: row.checked, disabled: taken }}
        accessibilityLabel={row.title}
      >
        <Ionicons name={icon} size={20} color={row.checked ? colors.accent : colors.textDim} />
        <View style={styles.text}>
          <Text style={styles.title}>{row.title}</Text>
          {row.jobStage === null ? null : <Text style={styles.meta} accessibilityLabel={row.jobTitle}>{row.jobStage}</Text>}
          {row.meta === null ? null : <Text style={styles.meta}>{row.meta}</Text>}
          {row.warnings.map((warning) => <Text key={warning} style={styles.warn}>{warning}</Text>)}
        </View>
      </Pressable>
      {row.trust === null ? null : (
        <Pressable onPress={() => onTrust(row.trust ?? '')} style={styles.trust} accessibilityRole="button">
          <Text style={styles.trustText}>{TRUST_BUTTON}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The items of one tab: loading, failed (with a retry), empty, or the rows that match the filter. */
export function FactoryQueueRows({ body, radio, onPick, onTrust, onRetry }: {
  body: QueueBody;
  radio: boolean;
  onPick: (key: string) => void;
  onTrust: (login: string) => void;
  onRetry: () => void;
}) {
  if (body.kind === 'note') {
    return (
      <View style={styles.note}>
        <Text style={[styles.meta, body.error && styles.error]}>{body.text}</Text>
        {body.retry ? <Pressable onPress={onRetry} accessibilityRole="button"><Text style={styles.retry}>{TRY_AGAIN}</Text></Pressable> : null}
      </View>
    );
  }
  return <View>{body.rows.map((row) => <Row key={row.key} row={row} radio={radio} onPick={onPick} onTrust={onTrust} />)}</View>;
}

const styles = StyleSheet.create({
  row: {},
  taken: { opacity: 0.5 },
  // The whole row is the target: it is the way to choose work on a phone, and it is tapped most.
  pick: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.sm },
  text: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12 },
  warn: { color: colors.attention, fontSize: 12 },
  trust: { alignSelf: 'flex-start', marginLeft: 28, minHeight: 44, justifyContent: 'center' },
  trustText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  note: { paddingVertical: spacing.md, gap: spacing.xs },
  error: { color: colors.danger },
  retry: { color: colors.accent, fontSize: 13 },
});
