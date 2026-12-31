// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one row of the Git tab on a computer, as the desktop's: the views, then the branches shown, the current branch,
// Pull, Push, Commit and the commands the desktop keeps in sight.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

type Icon = ComponentProps<typeof Ionicons>['name'];

export type BarBranch = { folder: string; text: string; color?: string; pull: { branch: string; upstream: string; onPress: () => void } | null };

type Props = {
  lead: ReactNode;
  /** How many commits are ticked; null while the selection is off. */
  selected: number | null;
  branches: readonly BarBranch[];
  busy: boolean;
  /** The choice of the branches the history shows. */
  chooser: ReactNode;
  onPush: (() => void) | null;
  changes: number;
  onCommit: (() => void) | null;
  onFind: () => void;
  onSettings: (() => void) | null;
  onFetch: (() => void) | null;
  onRefresh: () => void;
  onTerminal: (() => void) | null;
  onMore: () => void;
};

export function GitBar({ lead, selected, branches, busy, chooser, onPush, changes, onCommit, onFind, onSettings, onFetch, onRefresh, onTerminal, onMore }: Props) {
  return (
    <View style={styles.row}>
      {lead}
      <View style={styles.tools}>
        {selected !== null ? <Text style={styles.selected}>{selected} selected</Text> : null}
        {chooser}
        {branches.map((item) => (
          <View key={item.folder} style={styles.group}>
            <Text style={[styles.branch, item.color ? { color: item.color } : null]} numberOfLines={1} accessibilityLabel={item.text}>
              {item.text.replace(/^On /, '')}
            </Text>
            {item.pull ? <Command icon="arrow-down" text="Pull" label={`Pull ${item.pull.upstream} into ${item.pull.branch}`} disabled={busy} onPress={item.pull.onPress} /> : null}
          </View>
        ))}
        {onPush ? <Command icon="arrow-up" text="Push" label="Push" disabled={busy} onPress={onPush} /> : null}
        {onCommit ? <Command icon="checkmark" text={changes ? `Commit ${changes}` : 'Commit'} label="Commit the uncommitted changes" boxed onPress={onCommit} /> : null}
        <View style={styles.divider} />
        <Command icon="search-outline" label="Find in the history" onPress={onFind} />
        {onSettings ? <Command icon="settings-outline" label="Git Graph settings" onPress={onSettings} /> : null}
        {onFetch ? <Command icon="download-outline" label="Fetch from all remotes" disabled={busy} onPress={onFetch} /> : null}
        <Command icon="refresh-outline" label="Refresh" onPress={onRefresh} />
        {onTerminal ? <Command icon="terminal-outline" label="Open a Terminal for this Repository" onPress={onTerminal} /> : null}
        <Command icon="ellipsis-horizontal" label="Selection and repository actions" onPress={onMore} />
      </View>
    </View>
  );
}

function Command({ icon, text, label, disabled, boxed, onPress }: { icon: Icon; text?: string; label: string; disabled?: boolean; boxed?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={(state) => [styles.command, !text && styles.iconOnly, boxed && styles.boxed, (state as { hovered?: boolean }).hovered && styles.hovered, (disabled || state.pressed) && styles.faded]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      // The name of a command that is an icon alone, under the pointer.
      {...({ title: label } as object)}
    >
      <Ionicons name={icon} size={16} color={colors.textDim} />
      {text ? <Text style={styles.text}>{text}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  tools: { flexDirection: 'row', flexWrap: 'wrap', flexGrow: 1, alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs },
  group: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  selected: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  branch: { color: colors.textDim, fontSize: 12, fontFamily: 'Menlo', paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, maxWidth: 220 },
  command: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 28, paddingHorizontal: spacing.sm, borderRadius: 6 },
  iconOnly: { width: 28, paddingHorizontal: 0 },
  boxed: { borderWidth: 1, borderColor: colors.border },
  hovered: { backgroundColor: colors.surface },
  faded: { opacity: 0.5 },
  text: { color: colors.text, fontSize: 13 },
  divider: { width: 1, height: 16, backgroundColor: colors.border, marginHorizontal: spacing.xs },
});
