// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { memo, useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { durationText, pipelineTitle, statusWords, type GitlabRef, type PipelineRow } from '@/gitlab/model';
import { reloadGitlab, usePipelines } from '@/gitlab/queries';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { PipelinesBar } from './PipelinesBar';
import { Loading, openPipeline, partStyles as p, Problem, s, StatusIcon } from './parts';

const Row = memo(function Row({ row, onPress }: { row: PipelineRow; onPress: (row: PipelineRow) => void }) {
  const took = durationText(row.duration);
  return (
    <Pressable onPress={() => onPress(row)} style={({ pressed }) => [p.row, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${statusWords(row.status)}: pipeline ${row.id}`}>
      <StatusIcon status={row.status} size={18} />
      <View style={p.flex}>
        <Text style={p.title} numberOfLines={2}>
          {pipelineTitle(row)}
        </Text>
        <Text style={styles.ref} numberOfLines={1}>
          {row.ref}
          {row.sha ? ` · ${row.sha.slice(0, 8)}` : ''}
        </Text>
        <Text style={p.meta} numberOfLines={1}>
          {statusWords(row.status)}
          {row.user ? ` · ${row.user.username}` : ''} · {relativeTime(row.finishedAt ?? row.updatedAt ?? row.createdAt)}
          {took ? ` · ${took}` : ''}
        </Text>
      </View>
    </Pressable>
  );
});

/** The project's pipelines, newest first, a page at a time; read again while one is going. Tapping one opens its page. */
export function PipelinesList({ gitlabRef, active }: { gitlabRef: GitlabRef; active: boolean }) {
  const online = useConnection((c) => c.status.state === 'online');
  const query = usePipelines(gitlabRef, active);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const pages = query.data?.pages;
  const rows = useMemo(() => (pages ?? []).flatMap((page) => ('items' in page ? page.items : [])), [pages]);

  return (
    <View style={s.screen}>
      <PipelinesBar gitlabRef={gitlabRef} />
      {query.error && !rows.length ? <Problem title="Pipelines" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {!query.error && !pages ? <Loading text="Reading the pipelines…" /> : null}
      <FlatList
        data={rows}
        keyExtractor={(row) => String(row.id)}
        renderItem={({ item }) => <Row row={item} onPress={(row) => openPipeline(gitlabRef, row.id, pipelineTitle(row))} />}
        refreshControl={pull}
        ListEmptyComponent={pages && !query.error ? <Text style={styles.empty}>This project has no pipelines.</Text> : undefined}
        ListFooterComponent={
          query.hasNextPage ? (
            <Pressable onPress={() => query.fetchNextPage()} style={p.more} accessibilityRole="button">
              {query.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : <Text style={s.link}>Show more</Text>}
            </Pressable>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ref: { color: '#9aa0e0', fontSize: 11.5, marginTop: 3 },
  empty: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.xl },
});
