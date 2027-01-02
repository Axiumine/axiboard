// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FileIcon } from '@/components/files/FileIcon';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { baseName } from '@/files/computer-path';
import { showFile, useEditors } from '@/files/editors/useEditors';
import { filesRoots, parentRelative } from '@/files/model';
import { useDebounced } from '@/files/useDebounced';
import { useLayoutClass } from '@/layout/size';
import { useProject } from '@/projects/queries';
import type { Project } from '@/projects/model';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

type Found = { folder: string; rel: string };

/** What is typed, and the line after a colon: `cart.ts:12`. */
export function typedOf(text: string): { query: string; line?: number } {
  const at = /^(.*?):(\d{1,7})$/.exec(text.trim());
  return at ? { query: at[1]!, line: Number(at[2]) || undefined } : { query: text.trim().replace(/:$/, '') };
}

/**
 * Go to File, as the desktop's box: any file of the project's folders by a part of its name or of its path, the likeliest
 * first. The computer finds them (find-project-files). With nothing typed it lists the files open beside the tree.
 */
function GoTo({ project }: { project: Project }) {
  const online = useConnection((s) => s.status.state === 'online');
  const insets = useSafeAreaInsets();
  const roots = useMemo(() => filesRoots(project).map(({ path }) => path), [project]);
  const [editors] = useEditors(project.id, roots);
  const isWide = useLayoutClass() !== 'compact';
  const [text, setText] = useState('');
  const { query, line } = typedOf(text);
  const asked = useDebounced(query, 120);
  const found = useQuery({
    queryKey: ['go-to-file', project.id, roots, asked],
    queryFn: () => request('find-project-files', [roots, asked]),
    enabled: online && asked !== '',
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
  const files: readonly Found[] = query ? (found.data?.files ?? []) : isWide ? editors.groups.flatMap(({ tabs }) => tabs.map(({ root, path }) => ({ folder: root, rel: path }))) : [];
  const open = ({ folder, rel }: Found) => showFile(project.id, { root: folder, path: rel, line }, { isWide, roots });
  const isLate = !!query && (asked !== query || found.isPlaceholderData || found.isLoading);
  /** The first one, of what is typed: what is on screen may still be of the letter before. */
  const openFirst = async () => {
    const [first] = isLate
      ? await request('find-project-files', [roots, query, 1]).then(
          (answer) => answer.files,
          () => [],
        )
      : files;
    if (first) open(first);
  };

  let note: string | null = null;
  if (!online) note = 'The computer is not connected.';
  else if (found.error) note = found.error.message;
  else if (!query) note = files.length ? null : 'Type a part of the name or of the path. “name:12” goes to line 12.';
  else if (found.data && !files.length && !isLate) note = `None of the ${found.data.total} files of the project answers.`;
  return (
    <View style={styles.screen}>
      <VoiceInput value={text} onChangeText={setText} placeholder="Name or path" placeholderTextColor={colors.textFaint} autoFocus autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void openFirst()} returnKeyType="go" style={styles.field} accessibilityLabel="Go to file" />
      {query && found.isLoading ? <ActivityIndicator style={styles.wait} color={colors.accent} /> : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <FlatList
        data={files}
        keyExtractor={({ folder, rel }, i) => `${folder}\n${rel}\n${i}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={item.rel}>
            <FileIcon name={baseName(item.rel)} />
            <View style={styles.text}>
              <Text style={styles.name} numberOfLines={1}>
                {baseName(item.rel)}
              </Text>
              <Text style={styles.place} numberOfLines={1} ellipsizeMode="head">
                {[roots.length > 1 && baseName(item.folder), parentRelative(item.rel)].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

export default function GoToFileScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const { project } = useProject(projectId);
  return project ? <GoTo project={project} /> : <View style={styles.screen} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  field: { margin: spacing.md, height: 44, paddingHorizontal: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontSize: 16 },
  wait: { margin: spacing.md },
  note: { color: colors.textFaint, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.surface },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 15 },
  place: { color: colors.textFaint, fontSize: 12 },
});
