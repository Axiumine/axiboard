// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { regions } from '@/app-theme/active';
import { CliMark } from '@/components/page/FigureIcons';
import { colors } from '@/theme';
import type { QuotaGroup, QuotaLevel, QuotaRow } from '@/usage/quotas';

const FILL: Record<QuotaLevel, string> = { low: colors.running, mid: colors.attention, high: colors.danger };

const MARK = 12;
/** OpenAI's mark in the colour the desktop's bar gives it. */
const CODEX = '#10a37f';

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

/** Whose bars they are: the CLI's mark, as the desktop's bar has it. */
function Mark({ cli }: { cli: string }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={cli}>
      {cli === 'Codex' ? <CliMark cli="codex" size={MARK} color={CODEX} /> : <CliMark cli="claude" size={MARK} />}
    </View>
  );
}

/** The quotas in the status bar, as the desktop's: each CLI's mark, the Claude account with more than one, and a bar for each limit. */
export function QuotaBars({ groups }: { groups: readonly QuotaGroup[] }) {
  return (
    <View style={styles.groups}>
      {groups.map(({ cli, account, rows }) => (
        <View key={cli} style={styles.group}>
          <Mark cli={cli} />
          {account ? (
            <Text style={[styles.text, styles.account]} numberOfLines={1}>
              {account}
            </Text>
          ) : null}
          {rows.map((row, at) => (
            <Bar key={at} row={row} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  groups: { flexDirection: 'row', alignItems: 'center', gap: 26 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  text: { color: regions?.statusBar.foreground ?? colors.textDim, fontSize: 12.5 },
  account: { maxWidth: 180 },
  track: { width: 34, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%' },
});
