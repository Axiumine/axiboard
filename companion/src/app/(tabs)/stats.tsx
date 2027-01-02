// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { UnderHeader } from '@/components/page/ComputerLine';
import { ErrorText, PrimaryButton } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { useShown } from '@/layout/shown';
import { useClaudeAccounts } from '@/usage/accounts';
import { limitRows, recentActivity, type LimitRow } from '@/usage/model';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

const DAYS = 14;
// The computer runs `/stats` in the account's CLI and reads its usage: longer than a usual call.
const REFRESH_TIMEOUT_MS = 60_000;

/** The Stats tab: usage limits of Claude and Codex on the computer, and Claude's recent activity. */
function UsagePage() {
  const online = useConnection((s) => s.status.state === 'online');
  // One Claude account at a time, when the computer has more: the one in front there first.
  const { accounts, current } = useClaudeAccounts();
  const [chosen, setChosen] = useState<string | null>(null);
  const account = accounts.some((a) => a.id === chosen) ? chosen : current;
  const params = account ? [account] : [];
  const claude = useQuery({ queryKey: ['usage', 'claude', account], queryFn: () => request('get-usage', params), enabled: online });
  const codex = useQuery({ queryKey: ['usage', 'codex'], queryFn: () => request('get-codex-usage'), enabled: online });
  const stats = useQuery({ queryKey: ['stats', account], queryFn: () => request('get-stats', params), enabled: online });
  const refresh = useStatsRefresh(account);
  // Limits change as sessions run: read them again each time the tab comes into sight.
  const shown = useShown();
  const { refetch: refetchClaude } = claude;
  const { refetch: refetchCodex } = codex;
  const { refetch: refetchStats } = stats;
  useEffect(() => {
    if (!shown || !online) return;
    refetchClaude();
    refetchCodex();
    refetchStats();
  }, [shown, online, refetchClaude, refetchCodex, refetchStats]);
  // Up to the day the stats were last worked out, which can be a while ago.
  const days = useMemo(() => recentActivity(stats.data, DAYS, (stats.data as any)?.lastComputedDate || new Date().toISOString().slice(0, 10)), [stats.data]);
  const most = Math.max(1, ...days.map((d) => d.messages));
  const pull = usePullRefresh(() => Promise.all([claude.refetch(), codex.refetch(), stats.refetch()]));
  const s: any = stats.data;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} refreshControl={pull}>
      {accounts.length ? (
        <View style={styles.accounts} accessibilityRole="radiogroup" accessibilityLabel="Claude account">
          {accounts.map((a) => (
            <Pressable key={a.id} onPress={() => setChosen(a.id)} style={[styles.account, a.id === account && styles.accountOn]} accessibilityRole="radio" accessibilityState={{ selected: a.id === account }}>
              <Text style={[styles.accountText, a.id === account && styles.accountTextOn]} numberOfLines={1}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {refresh.offered ? <PrimaryButton label="Refresh" busyLabel="Updating stats…" busy={refresh.busy} disabled={!online} compact onPress={refresh.run} /> : null}
      {refresh.error ? <ErrorText>{`Stats refresh failed. ${refresh.error}`}</ErrorText> : null}
      <Limits title="Claude" loading={claude.isLoading} usage={claude.data} />
      <Limits title="Codex" loading={codex.isLoading} usage={codex.data} />
      {s ? (
        <View style={styles.block}>
          <Text style={styles.title}>Claude activity</Text>
          <Text style={styles.meta}>{[s.totalSessions != null ? `${s.totalSessions} sessions` : null, s.totalMessages != null ? `${s.totalMessages} messages` : null, s.firstSessionDate ? `since ${new Date(s.firstSessionDate).toLocaleDateString()}` : null].filter(Boolean).join(' · ')}</Text>
          <View style={styles.chart} accessibilityLabel={`Messages per day, last ${DAYS} days`}>
            {days.map((day) => (
              <View key={day.date} style={styles.barSlot}>
                <View style={[styles.bar, { height: `${Math.round((day.messages / most) * 100)}%` }]} />
              </View>
            ))}
          </View>
          <Text style={styles.meta}>
            Messages per day, {DAYS} days{s.lastComputedDate ? ` up to ${new Date(s.lastComputedDate).toLocaleDateString()}` : ''}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The desktop's forced refresh: the account's statistics worked out again. Not offered by an older Axiboard. */
function useStatsRefresh(account: string | null) {
  const offered = useCapability('refresh-stats');
  const client = useQueryClient();
  const refresh = useMutation({
    mutationFn: async (id: string | null) => ({ id, result: await request('refresh-stats', id ? [id] : [], { timeoutMs: REFRESH_TIMEOUT_MS }) }),
    onSuccess: ({ id, result }) => {
      if (result?.stats) client.setQueryData(['stats', id], result.stats);
      if (result?.usage && Object.keys(result.usage).length) client.setQueryData(['usage', 'claude', id], result.usage);
      client.invalidateQueries({ queryKey: ['usage', 'codex'] });
    },
  });
  // A failure is its account's: not shown on another one's tab.
  const mine = refresh.variables === account;
  const failed = refresh.error ? refresh.error.message : refresh.data?.result?.statsError;
  return { offered, busy: refresh.isPending && mine, error: mine ? failed : null, run: () => refresh.mutate(account) };
}

function Limits({ title, loading, usage }: { title: string; loading: boolean; usage: unknown }) {
  const { rows, readAt, note } = limitRows(usage);
  return (
    <View style={styles.block}>
      <Text style={styles.title}>{title}</Text>
      {loading ? <ActivityIndicator color={colors.accent} /> : null}
      {!loading && note ? <Text style={styles.meta}>{note}</Text> : null}
      {rows.map((row) => (
        <LimitBar key={row.label} row={row} />
      ))}
      {readAt ? <Text style={styles.meta}>Read at {readAt}</Text> : null}
    </View>
  );
}

function LimitBar({ row }: { row: LimitRow }) {
  return (
    <View style={styles.limit}>
      <View style={styles.limitHead}>
        <Text style={styles.label}>{row.label}</Text>
        <Text style={[styles.percent, row.warning && { color: colors.attention }]}>{row.percent}%</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(100, row.percent)}%` }, row.warning && { backgroundColor: colors.attention }]} />
      </View>
      {row.reset ? <Text style={styles.meta}>Resets {row.reset}</Text> : null}
    </View>
  );
}

export default function UsageScreen() {
  return (
    <UnderHeader>
      <UsagePage />
    </UnderHeader>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  block: { gap: spacing.sm },
  accounts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  account: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  accountOn: { backgroundColor: 'rgba(128,136,255,0.18)', borderColor: colors.accent },
  accountText: { color: colors.textDim, fontSize: 13 },
  accountTextOn: { color: colors.text },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  meta: { color: colors.textFaint, fontSize: 12 },
  limit: { gap: 4 },
  limitHead: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { color: colors.textDim, fontSize: 15 },
  percent: { color: colors.text, fontSize: 15, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surface, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 80, gap: 3 },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: colors.accent, borderRadius: 2, minHeight: 2 },
});
