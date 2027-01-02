// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack, useFocusEffect } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RepositoryBlock } from '@/components/git/RepositoryBlock';
import { useOnFront } from '@/components/git/useReadOnReturn';
import { HeaderButton } from '@/components/HeaderButton';
import { usePullRefresh } from '@/components/PullRefresh';
import { useGitInfo, useRefreshOnRepoChange } from '@/git/info-query';
import { repoLabel, type RepoRef } from '@/git/repo-choice';
import { refreshGit, refreshRepo, useCanStage } from '@/git/stage-requests';
import { vcsOf } from '@/git/vcs';
import { colors, spacing } from '@/theme';

/** The caption of the page: the repository's changes (by the label the desktop gives it, among `repos`), or the project's Git or Mercurial (`tool`). */
export function gitChangesTitle(folder: string | undefined, title: string | undefined, repos?: readonly RepoRef[] | null, tool = 'Git'): string {
  if (folder) return `Changes · ${repoLabel(folder, repos)}`;
  return title ? `${title} · ${tool}` : tool;
}

/**
 * The changes of a project's repositories on a page of their own: the /git
 * screen and the window of the same name show this. With `folder` only that
 * repository, else all of them: branch, what changed (as a list or a tree,
 * staged or not), Commit, and the latest commits. The header has List / Tree
 * and Refresh; what the repositories do on the computer shows as it happens.
 */
export function GitChanges({ projectId, folder, title }: { projectId: string; folder?: string; title?: string }) {
  // Staging needs both of the computer's requests; an older computer keeps the read-only list.
  const canStage = useCanStage();
  const queryClient = useQueryClient();
  // The last row scrolls clear of the navigation bar, or the home indicator.
  const insets = useSafeAreaInsets();
  const [tree, setTree] = useState(false);
  const info = useGitInfo(projectId);
  const all = info.data?.repositories;
  const repositories = useMemo(() => (folder ? (all || []).filter((repo) => repo.path === folder) : all || []), [all, folder]);
  const watched = useMemo(() => (folder ? [folder] : repositories.map((repo) => repo.path)), [folder, repositories]);
  useRefreshOnRepoChange(projectId, watched);
  // Back from a diff or the Git Graph, where staging or an action may have changed everything.
  const { refetch } = info;
  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch]),
  );
  // Back to the app, which focus does not tell.
  useOnFront(() => {
    void queryClient.invalidateQueries({ queryKey: ['git-info', projectId] }, { cancelRefetch: false });
  });
  const refresh = useCallback(() => (folder ? refreshRepo(queryClient, projectId, folder) : refreshGit(queryClient, projectId)), [queryClient, projectId, folder]);
  const pull = usePullRefresh(refresh);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: gitChangesTitle(folder, title, all, vcsOf(projectId) === 'hg' ? 'Mercurial' : 'Git'),
          headerRight: () => (
            <View style={styles.headerButtons}>
              <HeaderButton
                icon="refresh"
                accessibilityLabel="Refresh"
                onPress={() => {
                  refresh().catch(() => {});
                }}
              />
              <Pressable onPress={() => setTree((t) => !t)} hitSlop={10} accessibilityRole="button">
                <Text style={styles.headerButton}>{tree ? 'List' : 'Tree'}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <ScrollView refreshControl={pull} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom }}>
        {info.isLoading ? <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} /> : null}
        {info.data?.error ? <Text style={styles.empty}>{info.data.error}</Text> : null}
        {!info.isLoading && !repositories.length && !info.data?.error ? <Text style={styles.empty}>{folder ? 'This folder is not attached to the project.' : 'No folder of this project is attached yet.'}</Text> : null}
        {repositories.map((repo) => (
          <RepositoryBlock key={repo.path} projectId={projectId} repo={repo} tree={tree} canStage={canStage} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerButton: { color: colors.accent, fontSize: 17, paddingHorizontal: spacing.sm },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
