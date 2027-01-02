// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DiffBody } from '@/components/git/DiffBody';
import { baseName } from '@/files/computer-path';
import { useFileWatch } from '@/files/useOpenFile';
import { lineDiff } from '@/git/history';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { PopOutButton } from '@/windows/PopOut';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** One of the two files as it is now, read again when it changes. */
function useFileText(root: string, path: string) {
  const online = useConnection((s) => s.status.state === 'online');
  const file = useQuery({
    // Not the key of the open file: that one is read by who can edit it.
    queryKey: ['compared-file', root, path],
    queryFn: () => request('read-project-file', [root, path]),
    enabled: online && !!root && !!path,
    refetchOnMount: 'always',
  });
  useFileWatch({ kind: 'project', root, path }, () => void file.refetch());
  const { data } = file;
  const isText = !!data?.ok && (data.previewType === 'text' || data.previewType === 'html');
  const why = file.error?.message ?? (data && !isText ? data.error || 'It is not a text file.' : null);
  return { text: isText ? (data.content ?? '') : null, problem: why && `${baseName(path)}: ${why}` };
}

/** Two files of a project compared, as the desktop's Compare with Selected: what the second has and the first has not, and back. */
export default function CompareFilesScreen() {
  const { otherRoot = '', other = '', root = '', path = '' } = useLocalSearchParams<{ otherRoot: string; other: string; root: string; path: string }>();
  const insets = useSafeAreaInsets();
  const before = useFileText(otherRoot, other);
  const after = useFileText(root, path);
  const lines = useMemo(() => (before.text === null || after.text === null ? null : lineDiff(before.text, after.text)), [before.text, after.text]);
  const problem = before.problem ?? after.problem;
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: `${baseName(other)} ↔ ${baseName(path)}`, headerRight: () => <PopOutButton kind="compare-files" params={{ otherRoot, other, root, path }} /> }} />
      <Text style={styles.names} numberOfLines={2}>
        {`− ${other}\n+ ${path}`}
      </Text>
      {problem ? <Text style={styles.note}>{problem}</Text> : null}
      {!problem && !lines ? <ActivityIndicator style={styles.note} color={colors.accent} /> : null}
      {lines && !problem ? <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>{lines.length ? <DiffBody lines={lines} filename={path} style={styles.line} contentStyle={styles.content} /> : <Text style={styles.note}>The two files are the same.</Text>}</ScrollView> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  names: { color: colors.textDim, fontSize: 12, fontFamily: mono, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  note: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
  content: { paddingVertical: spacing.sm },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.md, color: colors.text },
});
