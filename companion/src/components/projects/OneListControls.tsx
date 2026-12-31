// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the one list of projects and sessions: one search, the grouping beside it, By project or All sessions, and the projects
// without sessions.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useKnowsPullRequests } from '@/session-extras/list';
import { Segmented } from '@/components/Segmented';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { GROUP_MODES } from '@/projects/drawer';
import { useListUi } from '@/projects/list-ui';
import { useOneList } from '@/projects/one-list';
import { useViewPrefs } from '@/sessions/list-prefs';
import { SIDE_EDGE, SIDE_FIELD } from '@/computer/look';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { EMPTY_LABEL, LIST_VIEWS } from '@axiboard/shared/one-list';
import { groupChoices } from '@axiboard/shared/session-view-model';

/** The grouping of the view on show: the drawers', or that of all the sessions. */
function useGrouping(): { label: string; options: SheetOption[] } {
  const view = useOneList((s) => s.view);
  const mode = useListUi((s) => s.groupMode);
  const setMode = useListUi((s) => s.setGroupMode);
  const by = useViewPrefs((s) => s.all.group.by);
  const change = useViewPrefs((s) => s.change);
  const knowsPullRequests = useKnowsPullRequests();
  const chosen = view === 'projects' ? mode : by;
  const choices: { key: string; label: string; pick: () => void }[] =
    view === 'projects' ? GROUP_MODES.map(({ key, label }) => ({ key, label, pick: () => setMode(key) })) : groupChoices(false, knowsPullRequests).map(([key, label]) => ({ key, label: key === 'none' ? 'No groups' : label, pick: () => change('all', { group: { by: key } }) }));
  return {
    label: choices.find((choice) => choice.key === chosen)?.label ?? 'Group',
    options: choices.map(({ key, label, pick }) => ({ label, hint: key === chosen ? 'current' : undefined, onPress: pick })),
  };
}

export function OneListControls({ query, onQuery, empty, children }: { query: string; onQuery: (text: string) => void; empty: number; children?: ReactNode }) {
  const { view, showsEmpty, choose } = useOneList();
  const grouping = useGrouping();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.controls}>
      <View style={styles.row}>
        <TextInput value={query} onChangeText={onQuery} placeholder="Search projects and sessions…" placeholderTextColor={colors.textFaint} style={styles.search} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" accessibilityLabel="Search projects and sessions" />
        <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.group, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Group sessions by ${grouping.label}`}>
          <Text style={styles.text}>{grouping.label}</Text>
          <Ionicons name="chevron-down" size={13} color={colors.textDim} />
        </Pressable>
      </View>
      <Segmented items={LIST_VIEWS} selected={view} onSelect={(next) => choose({ view: next })} />
      <Pressable onPress={() => choose({ showsEmpty: !showsEmpty })} style={({ pressed }) => [styles.check, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: showsEmpty }} accessibilityLabel={EMPTY_LABEL}>
        <Ionicons name={showsEmpty ? 'checkbox' : 'square-outline'} size={18} color={showsEmpty ? colors.accent : colors.textDim} />
        <Text style={styles.text}>{EMPTY_LABEL}</Text>
        {empty ? <Text style={styles.count}>{empty}</Text> : null}
      </Pressable>
      {children}
      <Sheet visible={open} title="Group sessions by" options={grouping.options} onClose={() => setOpen(false)} />
    </View>
  );
}

// Rows of a finger, lower under a mouse.
const FIELD = ON_COMPUTER ? 36 : 44;

const styles = StyleSheet.create({
  controls: { paddingHorizontal: SIDE_EDGE, paddingTop: spacing.sm, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  search: { flex: 1, minHeight: FIELD, color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, fontSize: 15, ...SIDE_FIELD },
  group: { minHeight: FIELD, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.md, borderRadius: 6, backgroundColor: colors.surface, ...SIDE_FIELD },
  check: { minHeight: ON_COMPUTER ? 24 : 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  count: { color: colors.textFaint, fontSize: 13 },
  pressed: { opacity: 0.6 },
});
