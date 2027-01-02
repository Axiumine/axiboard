// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One closed line on the page of an open pull request (GitLab: merge request): how many other open ones change the same
// files, and, opened, which ones and which files. It draws nothing while there is nothing to say: none shared, the
// setting off at the computer, a failure (the computer logs it).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { mono } from '@/components/git/diff-style';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { ask } from '@/worktrees/queries';
import type { Overlap, OverlapAsk, OverlapsAnswer } from '@axiboard/shared/remote/dto-pulls';

// The computer reads the files of the open ones from the service, and keeps the answer some minutes.
const TIMEOUT_MS = 75_000;

const WORDS = { github: { noun: 'pull request', sign: '#' }, gitlab: { noun: 'merge request', sign: '!' } };

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

type Props = OverlapAsk & { projectId: string; folder: string; onOpen: (item: Overlap) => void };

export function PullOverlap({ projectId, folder, forge, remote, number, onOpen }: Props) {
  const can = useCapability('get-overlapping-pulls');
  const online = useConnection((s) => s.status.state === 'online');
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['overlapping-pulls', projectId, folder, forge, remote ?? '', number],
    queryFn: () => ask<OverlapsAnswer>('get-overlapping-pulls', [projectId, folder, { forge, remote: remote ?? null, number }], TIMEOUT_MS),
    enabled: can && online,
    staleTime: 0,
  });
  if (!data?.ok || !data.items.length) return null;
  const { noun, sign } = WORDS[forge];
  const count = data.items.length;
  return (
    <View style={styles.box}>
      <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [styles.head, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={colors.textDim} />
        <Text style={styles.headline}>{`${plural(count, `open ${noun}`)} ${count === 1 ? 'changes' : 'change'} the same files`}</Text>
      </Pressable>
      {open ? data.items.map((item) => <Item key={item.number} item={item} sign={sign} onOpen={onOpen} />) : null}
      {open && data.incomplete ? <Text style={styles.muted}>{`Not every open ${noun} and file was compared.`}</Text> : null}
    </View>
  );
}

function Item({ item, sign, onOpen }: { item: Overlap; sign: string; onOpen: (item: Overlap) => void }) {
  return (
    <View style={styles.item}>
      <Pressable onPress={() => onOpen(item)} accessibilityRole="link">
        <Text style={styles.link}>{`${sign}${item.number} ${item.title}`}</Text>
      </Pressable>
      <Text style={styles.muted}>{plural(item.files.length, 'shared file')}</Text>
      {item.files.map((path) => (
        <Text key={path} style={styles.path}>
          {path}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginTop: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40, borderRadius: 6 },
  headline: { flex: 1, minWidth: 0, color: colors.text, fontSize: 13 },
  item: { paddingBottom: spacing.sm, gap: 2 },
  link: { color: colors.accent, fontSize: 14, paddingVertical: spacing.xs },
  muted: { color: colors.textFaint, fontSize: 12 },
  path: { color: colors.textDim, fontSize: 12, fontFamily: mono },
  pressed: { backgroundColor: colors.raised },
});
