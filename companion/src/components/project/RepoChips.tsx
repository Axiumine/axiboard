// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { repoLabel, showRepoChips } from '@/git/repo-choice';
import { colors, spacing } from '@/theme';

type Chip = { path: string; label?: string };

/**
 * The Git tab's repository sub-tabs, one chip per repository (the Files tab's
 * folder chips, in the same look). Hidden with one repository or none: there is
 * nothing to choose. A tap on a chip selects that repository.
 *
 * With `onToggle` (History, Pull Requests, Worktrees) several repositories can
 * be shown at once: each chip starts with a small check, always there since a
 * phone has no hover. Tapping the check, or long pressing the chip, adds or
 * removes the repository; tapping the name shows only that one. `checked` are
 * the repositories shown, `selected` the primary one (underlined while several
 * are shown), `repoColors` paint a shown repository's check and name as they
 * are painted on its rows. `label` names a chip that is not a folder (a
 * repository of the Worktrees view). `checkable` says which can be shown beside
 * others (all, unless it is given): the rest have no check.
 */
export function RepoChips({
  repos,
  selected,
  onSelect,
  checked,
  onToggle,
  checkable,
  repoColors,
  segments,
}: {
  repos: readonly Chip[];
  selected: string | null;
  onSelect: (path: string) => void;
  checked?: readonly string[];
  onToggle?: (path: string) => void;
  checkable?: (path: string) => boolean;
  repoColors?: Record<string, string>;
  /** On a computer: one low box of segments, as the desktop's; a check shows under the pointer, or while several are shown. */
  segments?: boolean;
}) {
  const [over, setOver] = useState<string | null>(null);
  if (!showRepoChips(repos)) return null;
  const multi = !!onToggle;
  const shown = checked ?? (selected ? [selected] : []);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={segments ? styles.row : styles.chips} contentContainerStyle={segments ? styles.box : styles.content} accessibilityLabel="Repository" keyboardShouldPersistTaps="handled">
      {repos.map((repo) => {
        const on = multi ? shown.includes(repo.path) : repo.path === selected;
        const tint = multi && on ? repoColors?.[repo.path] : undefined;
        const name = repo.label ?? repoLabel(repo.path);
        const onCheck = onToggle && (!checkable || checkable(repo.path)) ? () => onToggle(repo.path) : undefined;
        return (
          <Pressable
            key={repo.path}
            onPress={() => onSelect(repo.path)}
            onLongPress={onCheck}
            onHoverIn={segments ? () => setOver(repo.path) : undefined}
            onHoverOut={segments ? () => setOver(null) : undefined}
            style={[styles.chip, segments && styles.segment, on && (segments ? styles.segmentActive : styles.chipActive), tint && !segments ? { borderColor: `${tint}99`, backgroundColor: `${tint}1f` } : null]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityHint={onCheck ? 'Shows only this repository. Long press to add or remove it.' : undefined}
          >
            {onCheck && (!segments || shown.length > 1 || over === repo.path) ? (
              <Pressable onPress={onCheck} hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }} style={styles.check} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Show ${name}`}>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={17} color={tint ?? (on ? colors.accent : colors.textFaint)} />
              </Pressable>
            ) : null}
            <Text style={[styles.label, on && styles.labelActive, tint ? { color: tint } : null, multi && shown.length > 1 && repo.path === selected && styles.labelPrimary]} numberOfLines={1}>
              {name}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chips: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  content: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: spacing.md, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, maxWidth: 240 },
  chipActive: { borderColor: 'rgba(128,136,255,0.5)', backgroundColor: 'rgba(128,136,255,0.16)' },
  check: { marginLeft: -4, marginRight: -1 },
  // As wide as its segments, on the left of the page.
  row: { flexGrow: 0, alignSelf: 'flex-start', maxWidth: '100%', marginHorizontal: spacing.lg, marginTop: spacing.sm },
  box: { gap: 2, padding: 3, borderRadius: 10, backgroundColor: colors.surface },
  segment: { height: 26, borderWidth: 0, backgroundColor: 'transparent' },
  segmentActive: { backgroundColor: colors.raised },
  label: { color: colors.textDim, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  labelActive: { color: '#e4e4fa' },
  labelPrimary: { textDecorationLine: 'underline' },
});
