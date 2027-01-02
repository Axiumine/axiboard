// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TextPrompt } from '@/components/TextPrompt';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { baseName } from '@/files/computer-path';
import { usePickedFolders } from '@/projects/picked';
import { act } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';

/**
 * Pick a folder on the computer to attach to a project, one level at a time
 * (list-folders), in place or as a new git worktree. New folder makes one
 * inside the folder shown and opens it, as in the computer's own picker.
 */
export default function FolderPickerScreen() {
  const { projectId, pick } = useLocalSearchParams<{ projectId?: string; pick?: string }>();
  // Pick mode (New project): folders are ticked or opened, and handed back instead of attached.
  const picking = pick === '1';
  const [ticked, setTicked] = useState<string[]>([]);
  const give = () => {
    usePickedFolders.getState().pick(ticked.length ? ticked : here ? [here] : []);
    router.back();
  };
  const insets = useSafeAreaInsets();
  const online = useConnection((s) => s.status.state === 'online');
  const [path, setPath] = useState<string | null>(null);
  const [worktree, setWorktree] = useState(false);
  const [branch, setBranch] = useState('');
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  const canCreate = useCapability('create-folder');
  const queryClient = useQueryClient();
  const listing = useQuery({
    queryKey: ['folders', path],
    queryFn: () => request('list-folders', path ? [path] : []),
    enabled: online,
  });
  const here = listing.data?.path;

  const createFolder = async (name: string) => {
    if (!here || !name) return;
    try {
      const made = await act<{ path: string }>('create-folder', [here, name]);
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      setPath(made.path);
    } catch (err: any) {
      Alert.alert('Could not create the folder', err.message);
    }
  };

  const attach = async () => {
    if (!here) return;
    setBusy(true);
    try {
      const made = await act<{ warning?: string } | undefined>('attach-project-folder', [projectId, worktree ? { path: here, mode: 'worktree', ...(branch.trim() ? { branch: branch.trim() } : {}) } : { path: here }]);
      router.back();
      // A worktree that is there although a hook of it failed.
      if (made?.warning) Alert.alert('The folder is attached', made.warning);
    } catch (err: any) {
      Alert.alert('Could not attach the folder', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: here ? baseName(here) : 'Choose a folder' }} />
      <Text style={styles.path} numberOfLines={2}>
        {here || ' '}
      </Text>
      {listing.data?.error ? <Text style={styles.error}>{listing.data.error}</Text> : null}
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={[...(listing.data?.parent ? [{ name: '..', path: listing.data.parent }] : []), ...(listing.data?.folders || [])]}
        keyExtractor={(item) => item.path}
        renderItem={({ item }) => (
          <Pressable onPress={() => setPath(item.path)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name={item.name === '..' ? 'arrow-up' : 'folder-outline'} size={18} color={colors.textDim} />
            <Text style={styles.name} numberOfLines={1}>
              {item.name === '..' ? 'Up' : item.name}
            </Text>
            {picking && item.name !== '..' ? (
              <Pressable onPress={() => setTicked((all) => (all.includes(item.path) ? all.filter((p) => p !== item.path) : [...all, item.path]))} hitSlop={12} accessibilityRole="checkbox" accessibilityLabel={`Add ${item.name}`} accessibilityState={{ checked: ticked.includes(item.path) }}>
                <Ionicons name={ticked.includes(item.path) ? 'checkbox' : 'square-outline'} size={22} color={ticked.includes(item.path) ? colors.accent : colors.textDim} />
              </Pressable>
            ) : null}
          </Pressable>
        )}
        ListEmptyComponent={listing.isLoading ? <ActivityIndicator style={{ margin: spacing.lg }} color={colors.accent} /> : <Text style={styles.empty}>No folders inside.</Text>}
      />
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {canCreate ? (
          <Pressable onPress={() => setNaming(true)} disabled={!here} style={({ pressed }) => [styles.newFolder, pressed && styles.pressed, !here && { opacity: 0.5 }]} accessibilityRole="button">
            <Ionicons name="add" size={18} color={colors.accent} />
            <Text style={styles.newFolderText}>New folder</Text>
          </Pressable>
        ) : null}
        {picking ? (
          <Pressable onPress={give} disabled={!here && !ticked.length} style={[styles.button, !here && !ticked.length && { opacity: 0.5 }]} accessibilityRole="button">
            <Text style={styles.buttonText}>{ticked.length ? `Add ${ticked.length} folder${ticked.length === 1 ? '' : 's'}` : 'Add this folder'}</Text>
          </Pressable>
        ) : null}
        {picking ? null : (
          <View style={styles.modes}>
            {[
              { key: false, label: 'In place' },
              { key: true, label: 'New worktree' },
            ].map((mode) => (
              <Pressable key={mode.label} onPress={() => setWorktree(mode.key)} style={[styles.chip, worktree === mode.key && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: worktree === mode.key }}>
                <Text style={[styles.chipText, worktree === mode.key && styles.chipTextOn]}>{mode.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {worktree && !picking ? <VoiceInput value={branch} onChangeText={setBranch} placeholder="Branch (optional)" placeholderTextColor={colors.textFaint} style={styles.input} autoCapitalize="none" autoCorrect={false} /> : null}
        {picking ? null : (
          <Pressable onPress={attach} disabled={!here || busy} style={[styles.button, (!here || busy) && { opacity: 0.5 }]} accessibilityRole="button">
            <Text style={styles.buttonText}>{busy ? 'Attaching…' : 'Attach this folder'}</Text>
          </Pressable>
        )}
      </View>
      <TextPrompt visible={naming} title="New folder" message={here ? `Inside ${here}` : undefined} placeholder="Folder name" confirm="Create" onClose={() => setNaming(false)} onSubmit={createFolder} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  path: { color: colors.textDim, fontSize: 12, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, fontFamily: 'Menlo' },
  error: { color: colors.danger, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
  name: { color: colors.text, fontSize: 15, flex: 1 },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface },
  newFolder: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  newFolderText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  modes: { flexDirection: 'row', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  chipText: { color: colors.textDim, fontSize: 13 },
  chipTextOn: { color: colors.text },
  input: { color: colors.text, backgroundColor: colors.background, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15 },
  button: { backgroundColor: chrome.button.background, borderRadius: 10, paddingVertical: spacing.md, alignItems: 'center', ...chrome.button.frame },
  buttonText: { color: chrome.button.text, fontSize: 17, fontWeight: '600' },
});
