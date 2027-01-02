// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { DiffBody } from '@/components/git/DiffBody';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CodeEditor } from '@/components/files/CodeEditor';
import { useOnFront } from '@/components/git/useReadOnReturn';
import { HeaderButton } from '@/components/HeaderButton';
import { lineDiff } from '@/git/history';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { PopOutButton } from '@/windows/PopOut';
import type { FileTimelineDiff as Change } from '@axiboard/shared/remote/dto-git';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/**
 * What one commit of a file's Timeline changed in it (no hash: the uncommitted changes), and the file as that commit left
 * it, to read: the button of the header goes from one to the other, and `view` says which opens.
 */
export default function FileDiffScreen() {
  const { root, path, title, hash, repoPath, oldPath, detail, view } = useLocalSearchParams<{
    root: string;
    path: string;
    title?: string;
    hash?: string;
    repoPath?: string;
    oldPath?: string;
    detail?: string;
    view?: string;
  }>();
  const [isWhole, setWhole] = useState(view === 'file');
  const online = useConnection((s) => s.status.state === 'online');
  const insets = useSafeAreaInsets();
  const change = useQuery({
    queryKey: ['timeline-diff', root, path, hash || null, repoPath, oldPath],
    queryFn: () => request<Change>('get-file-timeline-diff', [root, path, hash || null, repoPath || null, oldPath || null]),
    enabled: online && !!root && !!path,
  });
  // A change not committed yet may have moved on while the app was away; a commit's never does.
  const queryClient = useQueryClient();
  useOnFront(() => {
    if (!hash) void queryClient.invalidateQueries({ queryKey: ['timeline-diff', root, path, null, repoPath, oldPath] }, { cancelRefetch: false });
  });
  const lines = useMemo(() => (change.data?.ok ? lineDiff(change.data.oldContent || '', change.data.newContent || '') : []), [change.data]);

  let body;
  if (change.isLoading) body = <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} />;
  else if (!change.data?.ok) body = <Text style={styles.note}>{change.data?.error || 'Could not read this change.'}</Text>;
  else if (isWhole) body = <CodeEditor text={change.data.newContent || ''} filename={title || path} editable={false} />;
  else {
    body = (
      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: insets.bottom }}>
        {lines.length ? <DiffBody lines={lines} style={styles.line} contentStyle={styles.content} /> : <Text style={styles.line}>No differences.</Text>}
      </ScrollView>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: title || path,
          headerRight: () => (
            <View style={styles.buttons}>
              {change.data?.ok ? <HeaderButton icon={isWhole ? 'git-compare-outline' : 'document-text-outline'} accessibilityLabel={isWhole ? 'Show the changes' : 'Show the file at this version'} onPress={() => setWhole(!isWhole)} /> : null}
              <PopOutButton kind="file-diff" params={{ root, path, title, hash, repoPath, oldPath, detail, view: isWhole ? 'file' : 'changes' }} />
            </View>
          ),
        }}
      />
      {detail ? (
        <Text style={styles.detail} numberOfLines={2}>
          {detail}
        </Text>
      ) : null}
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  detail: { color: colors.textDim, fontSize: 12, fontFamily: mono, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  body: { flex: 1 },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  content: { paddingVertical: spacing.sm },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.md, color: colors.text },
  note: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
