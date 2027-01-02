// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AuthorPicture, type PictureSource } from '@/components/git/AuthorPicture';
import { DetailsFrame, type FrameGeometry } from '@/components/git/DetailsFrame';
import { FileViewToggle, type FileView } from '@/components/git/FileViewToggle';
import { RecordFileMenu } from '@/components/git/RecordFileMenu';
import { ReviewButton } from '@/components/git/ReviewButton';
import type { FileChange } from '@/git/compare';
import type { HistoryRow } from '@/git/history';
import { useCodeReview } from '@/git/useCodeReview';
import { STATUS_COLORS, statusLetter, treeRows, type TreeRow } from '@/git/model';
import { useAreaWidth, useWindowHeight } from '@/layout/size';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { CommitDetail as Detail, CommitInfo } from '@axiboard/shared/remote/dto-git';

// What a root commit is compared with, as on the desktop (git-graph-service.js getGitGraphCommitDetail).
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
// The panel is not virtualized: past this many rows, the rest waits for "Show all".
const MAX_ROWS = 200;
// From this width the details and the files sit side by side, as on the desktop.
const TWO_COLUMNS = 700;
const INDENT = 14;
// However long the commit and its files, the panel stays within this share of the window.
const MAX_HEIGHT_SHARE = 0.75;

export type { FileView };
const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/**
 * A commit row of the Git Graph, opened under it as on the desktop
 * (project-git-graph-view.js gitGraphDetailsBodyHtml): the commit, then the
 * files it changed as a tree or a list, each opening its diff. The graph's
 * lines go on beside it (DetailsFrame). The uncommitted row opens
 * UncommittedPanel instead.
 */
export function CommitDetails({
  projectId,
  folder,
  row,
  below,
  place,
  shift,
  leading = 0,
  colour,
  fileView,
  onFileView,
  compact,
  lastViewed,
  onViewed,
  isLoaded,
  onOpenCommit,
  onReset,
  pictures,
  onClose,
  onShown,
}: FrameGeometry & {
  projectId: string;
  folder: string;
  row: HistoryRow;
  fileView: FileView;
  onFileView: (view: FileView) => void;
  compact: boolean;
  lastViewed: string | null;
  onViewed: (path: string) => void;
  isLoaded: (hash: string) => boolean;
  onOpenCommit: (hash: string) => void;
  /** Puts a file back as it was at this commit, after asking. */
  onReset: (path: string) => void;
  /** Where the author's picture is asked for; none where the pictures are off. */
  pictures?: PictureSource;
  onClose: () => void;
  /** Once, when the details are laid out in full: the list can now scroll to show all of them. */
  onShown?: () => void;
}) {
  const online = useConnection((s) => s.status.state === 'online');
  const width = useAreaWidth();
  const windowHeight = useWindowHeight();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [menu, setMenu] = useState<FileChange | null>(null);
  const detail = useQuery({
    queryKey: ['git-graph-details', projectId, folder, row.hash],
    queryFn: () => request<Detail>('get-git-graph-commit-detail', [projectId, folder, row.hash]),
    enabled: online,
    // A commit never changes.
    staleTime: Infinity,
  });
  const data = detail.data;
  const commit = data?.commit;
  const files = data?.files || [];
  const range = commit ? { from: commit.parents[0] || EMPTY_TREE, to: commit.hash } : null;

  const review = useCodeReview(projectId, folder, row.hash);
  const unread = (path: string) => !!review?.reviewed && !review.reviewed.has(path);

  const open = (file: FileChange) => {
    if (!range) return;
    onViewed(file.path);
    review?.seen(file.path);
    router.push({ pathname: '/diff', params: { projectId, folder, path: file.path, ...range } });
  };
  const toggleFolder = (key: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const rows: TreeRow<FileChange>[] = fileView === 'tree' ? treeRows(files, { collapsed, compact }) : files.map((file) => ({ kind: 'file', key: file.path, depth: 0, name: file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path, item: file }));
  const shown = all ? rows : rows.slice(0, MAX_ROWS);

  let content: ReactNode;
  if (detail.isLoading) content = <ActivityIndicator style={styles.loading} color={colors.accent} />;
  else if (detail.error || data?.error || !data?.ok) content = <Text style={styles.error}>{detail.error?.message || data?.error || 'Could not load the details.'}</Text>;
  else {
    content = (
      <View style={width >= TWO_COLUMNS ? styles.columns : styles.stack}>
        <View style={width >= TWO_COLUMNS ? styles.column : undefined}>{commit ? <CommitFields commit={commit} pictures={pictures} isLoaded={isLoaded} onOpenCommit={onOpenCommit} /> : null}</View>
        <View style={width >= TWO_COLUMNS ? styles.column : styles.filesBelow}>
          <View style={styles.filesHeader}>
            <Text style={styles.heading}>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} changed` : 'No files changed'}</Text>
            <View style={styles.filesTools}>
              {files.length && review ? <ReviewButton review={review} files={files} /> : null}
              {files.length ? <FileViewToggle view={fileView} onChange={onFileView} /> : null}
            </View>
          </View>
          {shown.map((item) =>
            item.kind === 'folder' ? (
              <Pressable key={`d:${item.key}`} onPress={() => toggleFolder(item.key)} style={({ pressed }) => [styles.treeRow, { paddingLeft: item.depth * INDENT }, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: !item.collapsed }}>
                <Ionicons name={item.collapsed ? 'chevron-forward' : 'chevron-down'} size={12} color={colors.textFaint} />
                <Ionicons name={item.collapsed ? 'folder-outline' : 'folder-open-outline'} size={14} color={colors.textDim} />
                {/* A compacted chain loses its start first: the deepest folder says the most. */}
                <Text style={styles.folderName} numberOfLines={1} ellipsizeMode="head">
                  {item.name}
                </Text>
                <Text style={styles.count}>{item.count}</Text>
              </Pressable>
            ) : (
              <Pressable
                key={`f:${item.key}`}
                onPress={() => open(item.item)}
                onLongPress={() => setMenu(item.item)}
                disabled={!range}
                style={({ pressed }) => [styles.treeRow, { paddingLeft: fileView === 'tree' ? item.depth * INDENT + 16 : 0 }, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityHint="Opens the diff. Long press for more."
              >
                <Text style={[styles.letter, { color: STATUS_COLORS[item.item.status] }]}>{statusLetter(item.item)}</Text>
                <Text style={[styles.fileName, unread(item.item.path) && styles.unread]} numberOfLines={1} ellipsizeMode="middle">
                  {item.name}
                </Text>
                {lastViewed === item.item.path ? (
                  <Text style={styles.eye} accessibilityLabel="Viewed last">
                    ◉
                  </Text>
                ) : null}
                <DiffStat file={item.item} />
              </Pressable>
            ),
          )}
          {shown.length < rows.length ? (
            <Pressable onPress={() => setAll(true)} style={styles.linkRow} accessibilityRole="button">
              <Text style={styles.link}>Show all {files.length} files</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  // The panel's own padding and the gap under it come out of the share, so the whole stays within it.
  const scrollHeight = Math.round(windowHeight * MAX_HEIGHT_SHARE) - spacing.md * 2 - spacing.sm;
  return (
    <DetailsFrame below={below} place={place} shift={shift} colour={colour} leading={leading} ready={!detail.isLoading} onShown={onShown}>
      <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close the details">
        <Ionicons name="close" size={18} color={colors.textDim} />
      </Pressable>
      <ScrollView nestedScrollEnabled style={{ maxHeight: scrollHeight }}>
        {content}
      </ScrollView>
      <RecordFileMenu of={menu && commit && range ? { projectId, folder, file: menu, ...range, detail: `${commit.shortHash} · ${commit.subject}` } : null} onDiff={() => menu && open(menu)} onReset={() => menu && onReset(menu.path)} review={review} onClose={() => setMenu(null)} />
    </DetailsFrame>
  );
}

function CommitFields({ commit, pictures, isLoaded, onOpenCommit }: { commit: CommitInfo; pictures?: PictureSource; isLoaded: (hash: string) => boolean; onOpenCommit: (hash: string) => void }) {
  const authored = new Date(commit.authorDate).toLocaleString();
  const committed = new Date(commit.commitDate).toLocaleString();
  return (
    <View style={styles.fields}>
      <Field label="Commit">
        <Text style={styles.mono} selectable>
          {commit.hash}
        </Text>
      </Field>
      <Field label="Parents">
        {commit.parents.length
          ? commit.parents.map((parent, i) => (
              <Text key={parent}>
                {i ? ', ' : ''}
                <Text style={[styles.mono, isLoaded(parent) && styles.link]} onPress={isLoaded(parent) ? () => onOpenCommit(parent) : undefined} accessibilityRole={isLoaded(parent) ? 'link' : undefined}>
                  {parent.slice(0, 10)}
                </Text>
              </Text>
            ))
          : 'none (root commit)'}
      </Field>
      <View style={styles.author}>
        {pictures ? <AuthorPicture {...pictures} email={commit.authorEmail} name={commit.authorName} size={18} /> : null}
        <Field label="Author">
          <Text selectable>
            {commit.authorName} &lt;{commit.authorEmail}&gt;
          </Text>
        </Field>
      </View>
      <Field label="Committer">
        <Text selectable>{commit.committerName}</Text>
      </Field>
      <Field label="Date">
        {authored}
        {commit.commitDate && commit.commitDate !== commit.authorDate ? <Text style={styles.dim}> (committed {committed})</Text> : null}
      </Field>
      <Text style={styles.subject} selectable>
        {commit.subject}
      </Text>
      {commit.body.trim() ? (
        <Text style={styles.body} selectable>
          {commit.body.trim()}
        </Text>
      ) : null}
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Text style={styles.field}>
      <Text style={styles.label}>{label}: </Text>
      {children}
    </Text>
  );
}

/** "+N −M", each part only when it is not zero, as the desktop's gitGraphDiffStatHtml. */
export function DiffStat({ file }: { file: FileChange }) {
  if (!file.insertions && !file.deletions) return null;
  return (
    <Text style={styles.stat}>
      {file.insertions ? <Text style={styles.add}>+{file.insertions}</Text> : null}
      {file.insertions && file.deletions ? ' ' : null}
      {file.deletions ? <Text style={styles.del}>−{file.deletions}</Text> : null}
    </Text>
  );
}

const styles = StyleSheet.create({
  close: { position: 'absolute', top: spacing.sm, right: spacing.sm, zIndex: 1, padding: 2 },
  loading: { marginVertical: spacing.lg },
  error: { color: colors.danger, fontSize: 13, paddingRight: spacing.xl },
  dim: { color: colors.textFaint },
  stack: { gap: spacing.md },
  columns: { flexDirection: 'row', gap: spacing.lg },
  column: { flex: 1, minWidth: 0 },
  filesBelow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm },
  fields: { gap: 3, paddingRight: spacing.xl },
  author: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  field: { flexShrink: 1, color: colors.text, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textDim, fontWeight: '700' },
  mono: { fontFamily: mono, fontSize: 12 },
  subject: { color: colors.text, fontSize: 15, fontWeight: '600', marginTop: spacing.sm },
  body: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  linkRow: { paddingVertical: spacing.sm, alignSelf: 'flex-start' },
  link: { color: colors.accent },
  filesHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.xs, paddingRight: spacing.xl },
  heading: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  treeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  pressed: { backgroundColor: colors.raised },
  folderName: { flex: 1, color: colors.textDim, fontSize: 13, fontFamily: mono },
  count: { color: colors.textFaint, fontSize: 12 },
  letter: { width: 12, fontFamily: mono, fontSize: 12, fontWeight: '700' },
  fileName: { flex: 1, color: colors.text, fontSize: 13, fontFamily: mono },
  unread: { fontWeight: '700' },
  filesTools: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  eye: { color: colors.accent, fontSize: 12 },
  stat: { fontFamily: mono, fontSize: 12 },
  add: { color: colors.running },
  del: { color: colors.danger },
});
