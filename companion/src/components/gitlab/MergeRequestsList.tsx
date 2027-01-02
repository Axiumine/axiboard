// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { ForgeFilters } from '@/components/forges/ForgeFilters';
import { Chips } from '@/components/form';
import { usePullRefresh } from '@/components/PullRefresh';
import { mrFilters } from '@/gitlab/filters';
import { mrBadges, mrCountText, mrKind, MR_STATES, type GitlabRef, type MergeRequestRow } from '@/gitlab/model';
import { reloadGitlab, useMergeRequests } from '@/gitlab/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { anyOn, cleared, emptyFilters } from '@axiboard/shared/gitlab-mr-filter';
import { LabelPills, Loading, MrIcon, openMergeRequest, partStyles as p, Pills, Problem, refParams, s, StatusIcon } from './parts';

const Row = memo(function Row({ row, onPress }: { row: MergeRequestRow; onPress: (row: MergeRequestRow) => void }) {
  const badges = mrBadges(row);
  return (
    <Pressable onPress={() => onPress(row)} style={({ pressed }) => [p.row, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`Merge request ${row.iid}: ${row.title}`}>
      <MrIcon kind={mrKind(row)} />
      <View style={p.flex}>
        <Text style={p.title} numberOfLines={2}>
          {row.title}
        </Text>
        <Text style={p.meta} numberOfLines={1}>
          !{row.iid} · {row.author.username} · {relativeTime(row.updatedAt ?? row.createdAt)}
          {row.comments ? ` · ${row.comments} comment${row.comments === 1 ? '' : 's'}` : ''}
        </Text>
        <Text style={styles.branches} numberOfLines={1}>
          {row.sourceBranch} → {row.targetBranch}
        </Text>
        <Pills badges={badges} />
        <LabelPills labels={row.labels} />
      </View>
      {row.pipeline ? <StatusIcon status={row.pipeline.status} size={18} /> : null}
    </Pressable>
  );
});

const EMPTY = { opened: 'No open merge requests.', merged: 'No merged merge requests.', closed: 'No closed merge requests.', all: 'No merge requests.' };

/**
 * The project's merge requests, a page at a time, by state: Open, Merged, Closed, All. A row says who, when, the
 * branches, what blocks the merge and its pipeline; tapping one opens its page.
 */
export function MergeRequestsList({ gitlabRef, active }: { gitlabRef: GitlabRef; active: boolean }) {
  // Not saved, as on the computer.
  const [filters, setFilters] = useState(() => emptyFilters());
  const { state } = filters;
  const isNarrowed = anyOn(filters);
  const online = useConnection((c) => c.status.state === 'online');
  const query = useMergeRequests(gitlabRef, filters, active);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const pages = query.data?.pages;
  const rows = useMemo(() => (pages ?? []).flatMap((page) => ('items' in page ? page.items : [])), [pages]);
  const first = pages?.[0];
  const counts = first && 'counts' in first ? mrCountText(first.counts, state) : '';
  const open = (row: MergeRequestRow) => openMergeRequest(gitlabRef, row.iid, row.title);

  return (
    <View style={s.screen}>
      <View style={styles.bar}>
        <ForgeFilters
          search={{ text: filters.search, placeholder: 'Search merge requests', hint: 'Words of the title or the description', onSearch: (search) => setFilters({ ...filters, search }) }}
          filters={mrFilters(filters, { service: 'gitlab-mr', ref: gitlabRef }, setFilters)}
          onClear={isNarrowed ? () => setFilters(cleared(filters)) : undefined}
        />
        <Chips items={MR_STATES} selected={state} onSelect={(next) => setFilters({ ...filters, state: next })} />
        {counts ? <Text style={p.meta}>{counts}</Text> : null}
        <Pressable onPress={() => router.push({ pathname: '/gitlab/new-mr', params: refParams(gitlabRef) })} disabled={!online} accessibilityRole="button">
          <Text style={s.link}>New merge request</Text>
        </Pressable>
      </View>
      {query.error && !rows.length ? <Problem title="Merge requests" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !pages ? <Loading text="Reading the merge requests…" /> : null}
      <FlatList
        data={rows}
        keyExtractor={(row) => String(row.id || row.iid)}
        renderItem={({ item }) => <Row row={item} onPress={open} />}
        refreshControl={pull}
        ListEmptyComponent={pages && !query.error ? <Text style={styles.empty}>{isNarrowed ? 'No merge requests match. Change the search or the filters, or clear them.' : EMPTY[state]}</Text> : undefined}
        ListFooterComponent={
          query.hasNextPage ? (
            <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
              {query.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : <Text style={s.link}>Show more</Text>}
            </Pressable>
          ) : query.error && rows.length ? (
            <Text style={styles.empty}>{query.error.message}</Text>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  branches: { color: '#9aa0e0', fontSize: 12, marginTop: 3 },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
});
