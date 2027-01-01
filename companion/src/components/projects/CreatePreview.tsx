// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createPreview } from '@axiboard/shared/create-preview';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { MONO } from '@/components/form';
import { Section } from '@/components/project/Section';
import type { NewFolder } from '@/projects/new-project';
import { colors, spacing } from '@/theme';

/** What Create will make, as the desktop's dialog shows beside its form. */
export function CreatePreview({ name, folders, shared, branch }: { name: string; folders: readonly NewFolder[]; shared: boolean; branch: string }) {
  const preview = createPreview(name, folders, shared, branch);
  return (
    <Section title="What you get">
      <View style={styles.tree}>
        <Text style={styles.root}>{`${preview.folder}/`}</Text>
        <Text style={styles.item}>CLAUDE.md · the brief, read by every session</Text>
        <Text style={styles.item}>AGENTS.md · the same brief, for Codex</Text>
        {preview.worktrees.length ? <Text style={styles.item}>repos/</Text> : null}
        {preview.worktrees.map((tree) => (
          <View key={tree.path} style={styles.sub}>
            <Text style={styles.item}>{`${tree.dir} · branch ${tree.branch}`}</Text>
            {tree.env.length ? <Text style={styles.note}>{`copied in: ${tree.env.join(', ')}`}</Text> : null}
          </View>
        ))}
      </View>
      {preview.inPlace.length ? <Text style={styles.note}>Also works in place</Text> : null}
      {preview.inPlace.map((path) => (
        <View key={path} style={styles.place}>
          <Ionicons name="folder-outline" size={13} color={colors.textDim} />
          <Text style={styles.path} numberOfLines={1}>
            {path}
          </Text>
        </View>
      ))}
      <Text style={styles.note}>Sessions start in the project folder, in the projects folder of the computer, and can read every folder listed here.</Text>
    </Section>
  );
}

const styles = StyleSheet.create({
  tree: { gap: 3, paddingVertical: spacing.xs },
  root: { color: colors.text, fontFamily: MONO, fontSize: 13 },
  item: { color: colors.textDim, fontFamily: MONO, fontSize: 12, paddingLeft: spacing.md },
  sub: { paddingLeft: spacing.md },
  note: { color: colors.textFaint, fontSize: 12, paddingVertical: 2 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  path: { flex: 1, color: colors.textDim, fontFamily: MONO, fontSize: 12 },
});
