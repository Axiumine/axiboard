// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { ISSUE_STATES, type GitlabRef, type IssueRow, type IssueState } from '@/gitlab/model';
import { reloadGitlab, useIssues } from '@/gitlab/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { LabelPills, Loading, openIssue, partStyles as p, Problem, s } from './parts';

const Row = memo(function Row({ row, onPress }: { row: IssueRow; onPress: (row: IssueRow) => void }) {
  const open = row.state === 'OPEN';
  return (
    <Pressable onPress={() => onPress(row)} style={({ pressed }) => [p.row, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`Issue ${row.number}: ${row.title}`}>
      <Ionicons name={open ? 'radio-button-on' : 'checkmark-circle'} size={18} color={open ? colors.running : '#b48cf0'} accessibilityLabel={open ? 'Open' : 'Closed'} />
      <View style={p.flex}>
        <Text style={p.title} numberOfLines={2}>{row.confidential ? '🔒 ' : ''}{row.title}</Text>
        <Text style={p.meta} numberOfLines={1}>#{row.number} · {row.author} · {relativeTime(row.updatedAt ?? row.createdAt)}{row.comments ? ` · ${row.comments} comment${row.comments === 1 ? '' : 's'}` : ''}</Text>
        {row.assignees.length ? <Text style={p.meta} numberOfLines={1}>Assigned to {row.assignees.map((person) => person.login).join(', ')}</Text> : null}
        <LabelPills labels={row.labels} />
      </View>
    </Pressable>
  );
});

/** The project's issues, a page at a time, by state: Open, Closed, All. Tapping one opens its page. */
export function IssuesList({ gitlabRef, active }: { gitlabRef: GitlabRef; active: boolean }) {
  const [state, setState] = useState<IssueState>('opened');
  const online = useConnection((c) => c.status.state === 'online');
  const query = useIssues(gitlabRef, state, active);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const pages = query.data?.pages;
  const rows = useMemo(() => (pages ?? []).flatMap((page) => ('items' in page ? page.items : [])), [pages]);
  const first = pages?.[0];
  const counts = first && 'openCount' in first && first.openCount !== null ? `${first.openCount} open${first.closedCount !== null ? `, ${first.closedCount} closed` : ''}` : '';

  return (
    <View style={s.screen}>
      <View style={styles.bar}>
        <Chips items={ISSUE_STATES} selected={state} onSelect={setState} />
        {counts ? <Text style={p.meta}>{counts}</Text> : null}
      </View>
      {query.error && !rows.length ? <Problem title="Issues" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !pages ? <Loading text="Reading the issues…" /> : null}
      <FlatList
        data={rows}
        keyExtractor={(row) => String(row.number)}
        renderItem={({ item }) => <Row row={item} onPress={(row) => openIssue(gitlabRef, row.number, row.title)} />}
        refreshControl={pull}
        ListEmptyComponent={pages && !query.error ? <Text style={styles.empty}>No {ISSUE_STATES.find((item) => item.key === state)?.label.toLowerCase()} issues.</Text> : undefined}
        ListFooterComponent={query.hasNextPage ? (
          <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
            {query.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : <Text style={s.link}>Show more</Text>}
          </Pressable>
        ) : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
});
