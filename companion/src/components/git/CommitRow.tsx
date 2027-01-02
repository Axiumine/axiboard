// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row of the Git Graph: the lines, the refs and the commit's text, under each other on a phone, in columns on a wide computer.
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AuthorPicture, type PictureSource } from '@/components/git/AuthorPicture';
import { GraphLines } from '@/components/git/GraphLines';
import { ROW_HEIGHT, type GraphRow } from '@/git/graph';
import type { HistoryRow } from '@/git/history';
import { badgeTexts, BADGE_GAP, BADGE_PADDING, BADGE_SIZE, META_SIZE, SUBJECT_SIZE } from '@/git/row-width';
import { relativeTime } from '@/sessions/model';
import { colors, spacing } from '@/theme';

// The tick box before the graph in each row.
export const CHECK_WIDTH = 24;
// A row's padding on the left and right, and the gap between the graph and the text.
export const ROW_LEFT = spacing.sm;
export const ROW_RIGHT = spacing.md;
export const TEXT_GAP = spacing.sm;
const PICTURE_SIZE = 14;
const PICTURE_GAP = 5;
/** What an author's picture takes of the line under the subject. */
export const PICTURE_WIDTH = PICTURE_SIZE + PICTURE_GAP;

export const CommitRow = memo(function CommitRow({
  row,
  geometry,
  lanes,
  palette,
  repo,
  selected,
  selecting,
  checked,
  onToggleCheck,
  onPress,
  onLongPress,
  onWidth,
  table,
  pictures,
}: {
  row: HistoryRow;
  geometry: GraphRow;
  lanes: number;
  palette: string[];
  /** The repository the row is from, when several are shown: its name starts the line under the subject, in its color. */
  repo?: { name: string; color?: string };
  selected: boolean;
  selecting: boolean;
  checked: boolean;
  onToggleCheck: () => void;
  onPress: () => void;
  onLongPress: () => void;
  /** The width the row needs, once its text is drawn: the list widens to the widest. */
  onWidth: (width: number) => void;
  /** On a wide computer: one line a commit, its date, author and hash in columns. */
  table?: boolean;
  /** Where the authors' pictures are asked for; none where they are off. */
  pictures?: PictureSource;
}) {
  const refs = row.refs || { heads: [], remotes: [], tags: [] };
  // Every ref in full, in badgeTexts' order: branches, remote branches, tags.
  const kinds = [...refs.heads.map(() => styles.badgeHead), ...refs.remotes.map(() => styles.badgeRemote), ...refs.tags.map(() => styles.badgeTag)];
  const badges = badgeTexts(row).map((text, i) => ({ key: `${i}:${text}`, text, style: kinds[i] }));
  const special = row.kind !== 'commit';
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [styles.row, selected && styles.selected, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: selected }} accessibilityHint="Shows the files it changed. Long press for actions.">
      {/* Only with the selection on; its own press: ticking a row does not open it. */}
      {selecting ? (
        <Pressable onPress={onToggleCheck} hitSlop={{ top: 4, bottom: 4, left: 8, right: 0 }} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel="Select for Compare">
          <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={checked ? colors.accent : colors.textFaint} />
        </Pressable>
      ) : null}
      <GraphLines row={geometry} lanes={lanes} palette={palette} isHead={row.isHead} special={special} />
      {table ? (
        <TableCells row={row} badges={badges} repo={repo} pictures={pictures} />
      ) : (
        /* As wide as its text: the list is wider than the screen when a row needs it, and scrolls sideways. */
        <View style={styles.text} onLayout={(e) => onWidth(e.nativeEvent.layout.x + e.nativeEvent.layout.width + ROW_RIGHT)}>
          <View style={styles.subjectLine}>
            {badges.map((badge) => (
              <Text key={badge.key} style={[styles.badge, badge.style]} numberOfLines={1}>
                {badge.text}
              </Text>
            ))}
            <Text style={[styles.subject, special && styles.special]} numberOfLines={1}>
              {row.subject}
            </Text>
          </View>
          {row.kind === 'commit' || repo ? (
            <View style={styles.metaLine}>
              {pictures && row.kind === 'commit' ? <AuthorPicture {...pictures} email={row.authorEmail} name={row.authorName} size={PICTURE_SIZE} /> : null}
              <Text style={styles.meta} numberOfLines={1}>
                {repo ? <Text style={[styles.repoName, repo.color ? { color: repo.color } : null]}>{repo.name}</Text> : null}
                {repo && row.kind === 'commit' ? ' · ' : ''}
                {row.kind === 'commit' ? `${row.shortHash} · ${row.authorName} · ${relativeTime(row.commitDate)}` : ''}
              </Text>
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
});

type Badge = { key: string; text: string; style: object };

/** A row's text as the desktop's table draws it. */
function TableCells({ row, badges, repo, pictures }: { row: HistoryRow; badges: Badge[]; repo?: { name: string; color?: string }; pictures?: PictureSource }) {
  const commit = row.kind === 'commit';
  return (
    <>
      <View style={styles.description}>
        {repo ? <Text style={[styles.meta, styles.repoName, repo.color ? { color: repo.color } : null]}>{repo.name}</Text> : null}
        {badges.map((badge) => (
          <Text key={badge.key} style={[styles.badge, badge.style]} numberOfLines={1}>
            {badge.text}
          </Text>
        ))}
        <Text style={[styles.subject, styles.shrink, row.kind !== 'commit' && styles.special]} numberOfLines={1}>
          {row.subject}
        </Text>
      </View>
      <Text style={[styles.cell, styles.date]} numberOfLines={1}>
        {row.kind === 'uncommitted' ? '' : dayText(row.commitDate)}
      </Text>
      <View style={[styles.metaLine, styles.author]}>
        {pictures && commit ? <AuthorPicture {...pictures} email={row.authorEmail} name={row.authorName} size={PICTURE_SIZE} /> : null}
        <Text style={[styles.cell, styles.shrink]} numberOfLines={1}>
          {commit ? row.authorName : ''}
        </Text>
      </View>
      <Text style={[styles.cell, styles.hash]} numberOfLines={1}>
        {commit ? row.shortHash : ''}
      </Text>
    </>
  );
}

/** The columns' names, over the rows: `left` is where the description starts. */
export function TableHeader({ left }: { left: number }) {
  return (
    <View style={[styles.head, { paddingLeft: left }]}>
      <Text style={[styles.headText, styles.shrink, styles.wide]}>Description</Text>
      <Text style={[styles.headText, styles.date]}>Date</Text>
      <Text style={[styles.headText, styles.author]}>Author</Text>
      <Text style={[styles.headText, styles.hash]}>Commit</Text>
    </View>
  );
}

/** "25 Dec", with the year when it is not this one. */
export function dayText(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: ROW_HEIGHT, paddingLeft: ROW_LEFT, paddingRight: ROW_RIGHT },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: PICTURE_GAP },
  pressed: { backgroundColor: colors.surface },
  check: { width: CHECK_WIDTH, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: colors.raised },
  text: { flexShrink: 0, marginLeft: TEXT_GAP, gap: 1 },
  subjectLine: { flexDirection: 'row', alignItems: 'center', gap: BADGE_GAP },
  subject: { color: colors.text, fontSize: SUBJECT_SIZE },
  special: { color: colors.textDim, fontStyle: 'italic' },
  meta: { color: colors.textFaint, fontSize: META_SIZE },
  repoName: { fontWeight: '600' },
  badge: { fontSize: BADGE_SIZE, paddingHorizontal: BADGE_PADDING, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', color: colors.text },
  badgeHead: { backgroundColor: 'rgba(128,136,255,0.3)' },
  badgeRemote: { backgroundColor: 'rgba(255,255,255,0.1)', color: colors.textDim },
  badgeTag: { backgroundColor: 'rgba(224,160,80,0.3)' },
  wide: { flex: 1 },
  shrink: { flexShrink: 1, minWidth: 0 },
  description: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: BADGE_GAP, marginLeft: TEXT_GAP },
  cell: { color: colors.textDim, fontSize: 12 },
  date: { width: 72 },
  author: { width: 130 },
  hash: { width: 72, fontFamily: 'Menlo' },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 28, paddingRight: ROW_RIGHT, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  headText: { color: colors.textDim, fontSize: 12 },
});
