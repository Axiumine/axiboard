// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DetailsFrame, type FrameGeometry } from '@/components/git/DetailsFrame';
import { FileViewToggle, type FileView } from '@/components/git/FileViewToggle';
import { RepositoryBlock } from '@/components/git/RepositoryBlock';
import { useGitInfo, useRefreshOnRepoChange } from '@/git/info-query';
import { refreshRepo, useCanStage } from '@/git/stage-requests';
import { useWindowHeight } from '@/layout/size';
import { colors, spacing } from '@/theme';
import { openWindow, useCanOpenWindows } from '@/windows/open';

// However many files, the panel stays within this share of the window (as the commit's details do).
const MAX_HEIGHT_SHARE = 0.75;

/**
 * The "Uncommitted Changes" row of the Git Graph, opened under it: the full
 * changes of that repository (stage, unstage, discard, Commit) where its
 * commit details would be. The header has the files as a list or a tree,
 * Refresh, the same on a screen of its own (`/git` with the folder) and, where
 * windows sit side by side, in a window of its own. What happens to the
 * repository on the computer shows as it happens.
 */
export function UncommittedPanel({
  projectId,
  folder,
  repoName,
  onClose,
  onShown,
  ...frame
}: FrameGeometry & {
  projectId: string;
  folder: string;
  /** The repository's name, when several are shown together. */
  repoName?: string;
  onClose: () => void;
  onShown?: () => void;
}) {
  const queryClient = useQueryClient();
  const windowHeight = useWindowHeight();
  const canStage = useCanStage();
  const canOpenWindows = useCanOpenWindows();
  const [fileView, setFileView] = useState<FileView>('list');
  const info = useGitInfo(projectId);
  const repo = info.data?.repositories?.find((item) => item.path === folder);
  useRefreshOnRepoChange(projectId, [folder]);

  // The panel's own padding and the gap under it come out of the share, so the whole stays within it.
  const scrollHeight = Math.round(windowHeight * MAX_HEIGHT_SHARE) - spacing.md * 2 - spacing.sm;

  let content;
  if (repo) content = <RepositoryBlock projectId={projectId} repo={repo} tree={fileView === 'tree'} canStage={canStage} embedded />;
  else if (info.isLoading) content = <ActivityIndicator style={styles.loading} color={colors.accent} />;
  else content = <Text style={styles.error}>{info.data?.error || info.error?.message || 'This folder is not attached to the project.'}</Text>;

  return (
    <DetailsFrame {...frame} ready={!!repo || !info.isLoading} onShown={onShown}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>
          Uncommitted changes{repoName ? <Text style={styles.repo}>{` · ${repoName}`}</Text> : null}
        </Text>
        <FileViewToggle view={fileView} onChange={setFileView} />
        <IconButton
          icon="refresh"
          label="Refresh"
          onPress={() => {
            refreshRepo(queryClient, projectId, folder).catch(() => {});
          }}
        />
        <IconButton icon="expand-outline" label="Open full screen" onPress={() => router.push({ pathname: '/git', params: { projectId, folder } })} />
        {canOpenWindows ? (
          <IconButton
            icon="open-outline"
            label="Open in a window"
            onPress={() => {
              openWindow({ kind: 'git-changes', projectId, folder });
            }}
          />
        ) : null}
        <IconButton icon="close" label="Close the changes" onPress={onClose} />
      </View>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: scrollHeight }}>
        {content}
      </ScrollView>
    </DetailsFrame>
  );
}

function IconButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [styles.icon, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.sm, marginBottom: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15, fontWeight: '600' },
  repo: { color: colors.textDim, fontWeight: '400' },
  icon: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.raised },
  loading: { marginVertical: spacing.lg },
  error: { color: colors.danger, fontSize: 13 },
});
