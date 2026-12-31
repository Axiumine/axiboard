// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a pull request (GitLab: merge request) with its target branch, a file at a time: the lines of the two
// branches one under the other. Resolving them is the desktop's, or an agent's.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LINE_STYLES, mono } from '@/components/git/diff-style';
import { Sheet } from '@/components/Sheet';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { ask } from '@/worktrees/queries';
import type { ConflictBlock, ConflictFile, Conflicts, ConflictsAsk } from '@axiboard/shared/remote/dto-conflicts';

// The computer fetches the two branches before it merges them.
const TIMEOUT_MS = 120_000;

const NOTES: Record<NonNullable<ConflictFile['note']>, string> = {
  binary: 'A binary file: there are no lines to show.',
  'too-large': 'The file is too large to show here.',
  'no-text': 'No lines to show for this conflict.',
};

type Props = ConflictsAsk & { projectId: string; folder: string };

/** The button, and what it opens. Nothing when the computer cannot tell. */
export function PullConflicts(props: Props) {
  const can = useCapability('get-pull-conflicts');
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name="git-compare-outline" size={15} color={colors.attention} />
        <Text style={styles.buttonText}>Show conflicts</Text>
      </Pressable>
      {open ? <ConflictSheet {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ConflictSheet({ projectId, folder, forge, remote, number, base, onClose }: Props & { onClose: () => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  const found = useQuery({
    queryKey: ['pull-conflicts', projectId, folder, forge, remote ?? '', number, base],
    queryFn: () => ask<Conflicts & { error?: string }>('get-pull-conflicts', [projectId, folder, { forge, remote: remote ?? null, number, base }], TIMEOUT_MS),
    enabled: online,
    staleTime: 0,
  });
  return (
    <Sheet visible title="Conflicts" closeLabel="Close" onClose={onClose}>
      <View style={styles.body}>
        {found.data?.error ? <Text style={styles.note}>{found.data.error}</Text> : null}
        {found.isPending ? <ActivityIndicator color={colors.accent} /> : null}
        {found.data && !found.data.error ? <Files found={found.data} base={base} /> : null}
      </View>
    </Sheet>
  );
}

function Files({ found, base }: { found: Conflicts; base: string }) {
  const [at, setAt] = useState(0);
  const file = found.files[Math.min(at, found.files.length - 1)];
  if (!file) return <Text style={styles.note}>No conflicts with {base} now.</Text>;
  const step = (by: number) => setAt((found.files.length + at + by) % found.files.length);
  return (
    <>
      <View style={styles.bar}>
        <Arrow icon="chevron-back" label="Previous file" disabled={found.files.length < 2} onPress={() => step(-1)} />
        <View style={styles.title}>
          <Text style={styles.path} numberOfLines={2}>
            {file.path}
          </Text>
          <Text style={styles.note}>{`File ${at + 1} of ${found.files.length}${found.more ? `, ${found.more} more on the computer` : ''}`}</Text>
        </View>
        <Arrow icon="chevron-forward" label="Next file" disabled={found.files.length < 2} onPress={() => step(1)} />
      </View>
      {file.messages.map((message) => (
        <Text key={message} style={styles.note}>
          {message}
        </Text>
      ))}
      {file.note ? <Text style={styles.note}>{NOTES[file.note]}</Text> : null}
      {file.blocks.map((block) => (
        <Block key={block.line} block={block} base={base} />
      ))}
      {file.cut ? <Text style={styles.note}>Not every line is shown here.</Text> : null}
    </>
  );
}

function Arrow({ icon, label, disabled, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.arrow, pressed && styles.pressed, disabled && styles.off]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

function Block({ block, base }: { block: ConflictBlock; base: string }) {
  const lines = (list: string[], tone: object | null, key: string) =>
    list.map((line, i) => (
      <Text key={`${key}${i}`} style={[styles.line, tone]}>
        {line || ' '}
      </Text>
    ));
  return (
    <View style={styles.block}>
      <Text style={[styles.line, LINE_STYLES.hunk]}>{`Line ${block.line}`}</Text>
      <ScrollView horizontal>
        <View>
          {lines(block.before, null, 'before')}
          <Text style={styles.side}>{base}</Text>
          {lines(block.ours, LINE_STYLES.del, 'ours')}
          {block.base ? <Text style={styles.side}>Common ancestor</Text> : null}
          {lines(block.base ?? [], null, 'base')}
          <Text style={styles.side}>This branch</Text>
          {lines(block.theirs, LINE_STYLES.add, 'theirs')}
          <Text style={styles.side}>End of the conflict</Text>
          {lines(block.after, null, 'after')}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md },
  buttonText: { color: colors.attention, fontSize: 13, fontWeight: '600' },
  body: { paddingHorizontal: spacing.lg, gap: spacing.sm, paddingBottom: spacing.md },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, minWidth: 0 },
  path: { color: colors.text, fontSize: 13, fontFamily: mono },
  note: { color: colors.textDim, fontSize: 12 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  block: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  line: { color: colors.text, fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.sm },
  side: { color: colors.textDim, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
  pressed: { backgroundColor: colors.raised },
  off: { opacity: 0.35 },
});
