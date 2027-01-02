// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { baseName } from '@/files/computer-path';
import type { NewFolder } from '@/projects/new-project';
import { colors, spacing } from '@/theme';

const MODES = [
  { mode: 'in-place', label: 'As it is' },
  { mode: 'worktree', label: 'New worktree' },
] as const;

/** A folder of New project: how the project works in it, the env files a worktree copies, and its branch. */
export function NewProjectFolder({
  folder,
  ownBranch,
  onChange,
  onRemove,
}: {
  folder: NewFolder;
  /** Each worktree names its own branch. */
  ownBranch: boolean;
  onChange: (patch: Partial<NewFolder>) => void;
  onRemove: () => void;
}) {
  const name = baseName(folder.path);
  const worktree = folder.mode === 'worktree';
  // A folder that is no repository has nothing to choose.
  const choosing = folder.git?.git === true;
  const toggle = (file: string) => onChange({ copyEnv: folder.copyEnv.includes(file) ? folder.copyEnv.filter((f) => f !== file) : [...folder.copyEnv, file] });
  return (
    <View style={styles.folder}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.path} numberOfLines={1}>
            {folder.git?.branch ? `on ${folder.git.branch} · ${folder.path}` : folder.path}
          </Text>
        </View>
        <Pressable onPress={onRemove} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Remove ${name}`}>
          <Ionicons name="close" size={20} color={colors.textDim} />
        </Pressable>
      </View>
      {folder.note ? <Text style={styles.note}>{folder.note}</Text> : null}
      {choosing ? (
        <>
          {folder.mode === null ? <Text style={styles.ask}>This is a git repository. How should the project work in it?</Text> : null}
          <View style={styles.chips}>
            {MODES.map((m) => (
              <Chip key={m.mode} label={m.label} on={folder.mode === m.mode} onPress={() => onChange({ mode: m.mode })} />
            ))}
          </View>
        </>
      ) : null}
      {worktree && folder.envFiles.length ? (
        <>
          <Text style={styles.note}>Environment files copied into the new worktree:</Text>
          <View style={styles.chips}>
            {folder.envFiles.map((file) => (
              <Chip key={file} label={file} on={folder.copyEnv.includes(file)} onPress={() => toggle(file)} />
            ))}
          </View>
        </>
      ) : null}
      {worktree && ownBranch ? <VoiceInput value={folder.branch} onChangeText={(branch) => onChange({ branch })} placeholder="Branch (empty: the project name)" placeholderTextColor={colors.textFaint} style={styles.input} autoCapitalize="none" autoCorrect={false} /> : null}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  folder: { gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 15 },
  path: { color: colors.textFaint, fontSize: 12 },
  note: { color: colors.textFaint, fontSize: 12 },
  ask: { color: colors.text, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.15)' },
  chipText: { color: colors.textDim, fontSize: 13 },
  chipTextOn: { color: colors.text },
  input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15 },
});
