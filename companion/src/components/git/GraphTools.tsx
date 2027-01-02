// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the desktop's Git Graph bar that stand in sight on a phone (Push, Branches) and the Find field.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { branchesLabel, toggledBranch } from '@/git/history-find';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

type Branches = readonly string[] | 'all';

type ToolsProps = {
  push: (() => void) | null;
  busy: boolean;
  names: readonly string[];
  chosen: Branches;
  onChoose: (next: string[] | 'all') => void;
};

export function GraphTools({ push, busy, names, chosen, onChoose }: ToolsProps) {
  const [open, setOpen] = useState(false);
  const on = (name: string) => chosen !== 'all' && chosen.includes(name);
  return (
    <View style={styles.tools}>
      {push ? <ToolButton icon="arrow-up" text="Push" label="Push" disabled={busy} onPress={push} /> : null}
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.button, pressed && styles.faded]} accessibilityRole="button" accessibilityLabel={`Branches: ${branchesLabel(chosen)}`}>
        <Text style={styles.text} numberOfLines={1}>
          {ON_COMPUTER || chosen !== 'all' ? branchesLabel(chosen) : 'All'}
        </Text>
        <Ionicons name="chevron-down" size={13} color={colors.textDim} />
      </Pressable>
      <Sheet
        visible={open}
        title="Branches"
        closeLabel="Done"
        options={[{ label: 'Show All', hint: chosen === 'all' ? 'shown' : undefined, onPress: () => onChoose('all') }, ...names.map((name) => ({ label: name, hint: on(name) ? 'shown' : undefined, stay: true, onPress: () => onChoose(toggledBranch(chosen, name)) }))]}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

type ButtonProps = { icon: 'arrow-up' | 'arrow-down' | 'ellipsis-horizontal'; text?: string; label: string; disabled?: boolean; onPress: () => void };

/** A button of the row over the history: all of one height. */
function ToolButton({ icon, text, label, disabled, onPress }: ButtonProps) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, !text && styles.square, (disabled || pressed) && styles.faded]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}>
      <Ionicons name={icon} size={15} color={colors.text} />
      {text ? <Text style={styles.text}>{text}</Text> : null}
    </Pressable>
  );
}

type PhoneProps = {
  /** The line over the buttons, for what they cannot say: several repositories, a detached head, the ticked commits. */
  above: ReactNode;
  pull: { branch: string; upstream: string; onPress: () => void } | null;
  busy: boolean;
  tools: ReactNode;
  /** The branch the actions are about: the one checked out in the repository; none with a detached head. */
  branch: string | null;
  onMore: () => void;
};

/** The phone's row of the history in the Git tab: Pull, Push, the branches shown, the other actions, and the branch they are about. */
export function PhoneGitBar({ above, pull, busy, tools, branch, onMore }: PhoneProps) {
  return (
    <View style={styles.phone}>
      {above}
      <View style={styles.tools}>
        {pull ? <ToolButton icon="arrow-down" text="Pull" label={`Pull ${pull.upstream} into ${pull.branch}`} disabled={busy} onPress={pull.onPress} /> : null}
        {tools}
        <ToolButton icon="ellipsis-horizontal" label="Selection and repository actions" onPress={onMore} />
        {branch ? (
          // A long name is cut here and whole in the sheet this opens.
          <Pressable onPress={onMore} style={({ pressed }) => [styles.branch, pressed && styles.faded]} accessibilityRole="button" accessibilityLabel={`On branch ${branch}`}>
            <Ionicons name="git-branch-outline" size={14} color={colors.textDim} />
            <Text style={styles.branchName} numberOfLines={1}>
              {branch}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type FindProps = { query: string; onQuery: (text: string) => void; matches: number; at: number; onStep: (by: number) => void; onClose: () => void };

export function FindBar({ query, onQuery, matches, at, onStep, onClose }: FindProps) {
  const button = (icon: 'chevron-up' | 'chevron-down' | 'close', label: string, press: () => void) => (
    <Pressable onPress={press} style={({ pressed }) => [styles.icon, pressed && styles.faded]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
    </Pressable>
  );
  return (
    <View style={styles.find}>
      <VoiceInput value={query} onChangeText={onQuery} onSubmitEditing={() => onStep(1)} autoFocus placeholder="Find in the history…" placeholderTextColor={colors.textFaint} style={styles.input} autoCorrect={false} autoCapitalize="none" accessibilityLabel="Find in the history" />
      {query.trim() ? <Text style={styles.count}>{matches ? `${at + 1} of ${matches}` : 'No matches'}</Text> : null}
      {button('chevron-up', 'Previous match', () => onStep(-1))}
      {button('chevron-down', 'Next match', () => onStep(1))}
      {button('close', 'Close Find', onClose)}
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  button: { minHeight: ON_COMPUTER ? 28 : 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: ON_COMPUTER ? spacing.md : 10, borderRadius: 6, backgroundColor: colors.surface, ...(ON_COMPUTER ? { flexShrink: 1 } : { maxWidth: 120, borderWidth: 1, borderColor: colors.border }) },
  // What the buttons leave of the row.
  branch: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  branchName: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
  square: { width: 44, justifyContent: 'center', paddingHorizontal: 0, flexShrink: 0 },
  phone: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  faded: { opacity: 0.5 },
  text: { color: colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  find: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  input: { flex: 1, minHeight: 44, color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, fontSize: 15 },
  count: { color: colors.textDim, fontSize: 12 },
  icon: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
});
