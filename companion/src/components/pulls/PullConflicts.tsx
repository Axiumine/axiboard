// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a pull request (GitLab: merge request) that has conflicts offers: see them, resolve them by hand, or start a
// session that resolves them. Nothing is read before a button asks for it.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { knownFiles, openConflicts, type ConflictsOf } from '@/pulls/conflicts';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { StartRequest } from '../project/StartSheet';
import { conflictItem, conflictPrompt } from '@axiboard/shared/pull-conflicts';

type Props = ConflictsOf & {
  /** owner/repo; for GitLab the host and the project's path with a space between them. Not known, no session is started on it. */
  project: string | undefined;
  title: string;
  /** Starts a session, where the computer can. */
  start: ((request: StartRequest) => void) | null;
};

export function PullConflicts({ project, title, start, ...of }: Props) {
  const can = useCapability('get-pull-conflicts');
  const canResolve = useCapability('resolve-pull-conflicts');
  if (!can) return null;
  const { forge, number, branch, base, folder } = of;
  const withAgent = () => {
    if (!start || !project) return;
    const request = { forge, number, project, branch, base, repoPath: folder };
    start({ title, prompt: conflictPrompt(request, knownFiles(of)), planItem: { file: forge === 'github' ? 'github-pulls' : 'gitlab-mrs', itemText: conflictItem(request) } });
  };
  return (
    <View style={styles.row}>
      <Button icon="git-compare-outline" label="Show conflicts" onPress={() => openConflicts(of, false)} />
      {canResolve ? <Button icon="create-outline" label="Resolve by hand" onPress={() => openConflicts(of, true)} /> : null}
      {/* A computer that cannot resolve them does not take a session on a pull request either. */}
      {canResolve && start && project ? <Button icon="play-outline" label="Resolve with an agent" onPress={withAgent} /> : null}
    </View>
  );
}

function Button({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={15} color={colors.attention} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md },
  text: { color: colors.attention, fontSize: 13, fontWeight: '600' },
  pressed: { backgroundColor: colors.raised },
});
