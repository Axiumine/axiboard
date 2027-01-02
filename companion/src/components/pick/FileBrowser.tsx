// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the computer, picked as the system's dialog picks one there: its folders one level at a time, and their files.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint, MONO, SwitchRow } from '@/components/form';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

type Icon = 'arrow-up' | 'folder-outline' | 'document-outline';

function Row({ icon, name, onPress }: { icon: Icon; name: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={16} color={colors.textDim} />
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
    </Pressable>
  );
}

/** What a folder holds (list-folder-files), read again each time: no event says that a file was made. */
function useFolder(path: string | null, hidden: boolean) {
  const online = useConnection((s) => s.status.state === 'online');
  const { data, error, isLoading } = useQuery({ queryKey: ['folder-files', path, hidden], queryFn: () => request('list-folder-files', [path, hidden]), enabled: online, staleTime: 0, retry: false });
  if (data && 'error' in data) return { listing: null, problem: data.error, isLoading };
  return { listing: data ?? null, problem: error?.message, isLoading };
}

/** `onPick` gets the file tapped. It starts in the home of the computer, and scrolls with the sheet that holds it. */
export function FileBrowser({ onPick }: { onPick: (file: string) => void }) {
  const [path, setPath] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const { listing, problem, isLoading } = useFolder(path, hidden);
  const parent = listing?.parent;
  const isEmpty = listing !== null && !listing.folders.length && !listing.files.length;
  return (
    <View style={styles.box}>
      <Text style={styles.path}>{listing?.path ?? path ?? ' '}</Text>
      <SwitchRow label="Hidden files" value={hidden} onChange={setHidden} />
      {isLoading ? <ActivityIndicator style={styles.wait} color={colors.accent} /> : null}
      <ErrorText>{problem}</ErrorText>
      {parent ? <Row icon="arrow-up" name="Up" onPress={() => setPath(parent)} /> : null}
      {/* A folder that cannot be read: the way back is the home it began from. */}
      {problem && path !== null ? <Row icon="arrow-up" name="Back to the start" onPress={() => setPath(null)} /> : null}
      {listing?.folders.map((folder) => (
        <Row key={folder.path} icon="folder-outline" name={folder.name} onPress={() => setPath(folder.path)} />
      ))}
      {listing?.files.map((file) => (
        <Row key={file.path} icon="document-outline" name={file.name} onPress={() => onPick(file.path)} />
      ))}
      {listing?.isCut ? <Hint>{`Only the first ${listing.files.length} files are shown.`}</Hint> : null}
      {isEmpty ? <Hint>Nothing in this folder.</Hint> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  path: { color: colors.textDim, fontSize: 12, fontFamily: MONO },
  wait: { margin: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surface },
  name: { flex: 1, color: colors.text, fontSize: 15 },
});
