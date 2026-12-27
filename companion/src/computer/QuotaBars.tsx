// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { regions } from '@/app-theme/active';
import { colors } from '@/theme';
import type { QuotaGroup, QuotaLevel, QuotaRow } from '@/usage/quotas';

const FILL: Record<QuotaLevel, string> = { low: colors.accent, mid: colors.attention, high: colors.danger };

function Bar({ row }: { row: QuotaRow }) {
  return (
    <View style={styles.item}>
      <Text style={styles.text}>{row.short}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(Math.max(row.percent, 1), 100)}%`, backgroundColor: FILL[row.level] }]} />
      </View>
      <Text style={styles.text}>{`${row.percent}%`}</Text>
    </View>
  );
}

/** The quotas in the status bar, as the desktop's: each CLI's name, the Claude account with more than one, and a bar for each limit. */
export function QuotaBars({ groups }: { groups: readonly QuotaGroup[] }) {
  return (
    <View style={styles.groups}>
      {groups.map(({ cli, account, rows }) => (
        <View key={cli} style={styles.group}>
          <Text style={[styles.text, styles.cli]}>{account ? `${cli} ${account}` : cli}</Text>
          {rows.map((row, at) => (
            <Bar key={at} row={row} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  groups: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  text: { color: regions?.statusBar.foreground ?? colors.textDim, fontSize: 12.5 },
  cli: { fontWeight: '600' },
  track: { width: 34, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%' },
});
