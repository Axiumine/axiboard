// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { CodeEditor } from '@/components/files/CodeEditor';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { PopOutButton } from '@/windows/PopOut';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** A file as it was at a commit of the Git Graph, to read: "View File at this Revision" of the desktop. */
export default function FileAtRevisionScreen() {
  const { projectId, folder, path, revision, detail } = useLocalSearchParams<{ projectId: string; folder: string; path: string; revision: string; detail?: string }>();
  const online = useConnection((s) => s.status.state === 'online');
  const file = useQuery({
    queryKey: ['git-file-at-revision', projectId, folder, revision, path],
    queryFn: () => request('get-git-graph-file-at-revision', [projectId, folder, revision, path]),
    enabled: online && !!projectId && !!folder && !!path && !!revision,
    // A commit never changes.
    staleTime: Infinity,
  });
  const error = file.data?.error ?? file.error?.message;
  let body = <ActivityIndicator style={styles.loading} color={colors.accent} />;
  if (error) body = <Text style={styles.note}>{error}</Text>;
  else if (file.data) body = <CodeEditor text={file.data.content ?? ''} filename={path} editable={false} />;
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: path?.split('/').pop() || 'File', headerRight: () => <PopOutButton kind="file-at-revision" params={{ projectId, folder, path, revision, detail }} /> }} />
      <Text style={styles.detail} numberOfLines={2}>
        {detail || revision}
      </Text>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  loading: { margin: spacing.xl },
  detail: { color: colors.textDim, fontSize: 12, fontFamily: mono, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  note: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
