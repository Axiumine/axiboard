// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Chips } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { ISSUE_STATES, type IssueLine, type IssueState } from '@/issues/model';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { actionStyles as s } from '@/components/actions/parts';
import { colors, spacing } from '@/theme';
import { LabelPills, Loading, partStyles as p, Problem } from './parts';

export function IssueIcon({ open, size = 18 }: { open: boolean; size?: number }) {
  return <Ionicons name={open ? 'radio-button-on' : 'checkmark-circle'} size={size} color={open ? colors.running : '#b48cf0'} accessibilityLabel={open ? 'Open' : 'Closed'} />;
}

const Row = memo(function Row({ row, onPress, onLongPress }: { row: IssueLine; onPress: (row: IssueLine) => void; onLongPress?: (row: IssueLine) => void }) {
  return (
    <Pressable onPress={() => onPress(row)} onLongPress={onLongPress ? () => onLongPress(row) : undefined} style={({ pressed }) => [p.row, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`Issue ${row.number}: ${row.title}`}>
      <IssueIcon open={row.open} />
      <View style={p.flex}>
        <Text style={p.title} numberOfLines={2}>
          {row.confidential ? '🔒 ' : ''}
          {row.title}
        </Text>
        <Text style={p.meta} numberOfLines={1}>
          #{row.number} · {row.author} · {relativeTime(row.at)}
          {row.comments ? ` · ${row.comments} comment${row.comments === 1 ? '' : 's'}` : ''}
        </Text>
        {row.assignees.length ? (
          <Text style={p.meta} numberOfLines={1}>
            Assigned to {row.assignees.join(', ')}
          </Text>
        ) : null}
        <LabelPills labels={row.labels} />
      </View>
    </Pressable>
  );
});

const EMPTY: Record<IssueState, string> = { opened: 'No open issues', closed: 'No closed issues', all: 'No issues' };

/** What the list asks of a query read a page at a time. */
export type Paged = { error: Error | null; refetch: () => unknown; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };

/** The issues of a repository, a page at a time, by state: Open, Closed, All. Tapping one opens its page. */
export function IssueListView({
  query,
  rows,
  state,
  onState,
  counts,
  onOpen,
  onLongPress,
  onReload,
  onNew,
  filters,
  isNarrowed = false,
}: {
  query: Paged;
  /** Undefined until the first page came. */
  rows: readonly IssueLine[] | undefined;
  state: IssueState;
  onState: (state: IssueState) => void;
  counts: string;
  onOpen: (row: IssueLine) => void;
  /** What a long press on a row does (a menu of what can be done to the issue). */
  onLongPress?: (row: IssueLine) => void;
  onReload: () => unknown;
  onNew?: () => void;
  /** The search and the filters, over the states. */
  filters?: ReactNode;
  /** Something is searched or filtered: an empty list says so. */
  isNarrowed?: boolean;
}) {
  const online = useConnection((c) => c.status.state === 'online');
  const pull = usePullRefresh(() => (online ? onReload() : undefined));
  return (
    <View style={s.screen}>
      <View style={styles.bar}>
        {filters}
        <Chips items={ISSUE_STATES} selected={state} onSelect={onState} />
        {counts ? <Text style={p.meta}>{counts}</Text> : null}
        {onNew ? (
          <Pressable onPress={onNew} disabled={!online} accessibilityRole="button">
            <Text style={s.link}>New issue</Text>
          </Pressable>
        ) : null}
      </View>
      {query.error && !rows?.length ? <Problem title="Issues" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !rows ? <Loading text="Reading the issues…" /> : null}
      <FlatList
        data={rows ?? []}
        keyExtractor={(row) => String(row.number)}
        renderItem={({ item }) => <Row row={item} onPress={onOpen} onLongPress={onLongPress} />}
        refreshControl={pull}
        ListEmptyComponent={rows && !query.error ? <Text style={styles.empty}>{isNarrowed ? 'No issues match your search. Change the search or the filters, or clear them.' : EMPTY[state]}</Text> : undefined}
        ListFooterComponent={query.hasNextPage ? <ShowMore query={query} /> : undefined}
      />
    </View>
  );
}

export function ShowMore({ query }: { query: Paged }) {
  return (
    <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
      {query.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : <Text style={s.link}>Show more</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
});
