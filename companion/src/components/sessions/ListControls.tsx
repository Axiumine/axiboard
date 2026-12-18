// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { askToStop, SearchStopBar } from '@/components/SearchStopBar';
import { SIDE_FIELD } from '@/computer/look';
import { Sheet, type SheetOption } from '@/components/Sheet';
import type { ListModel } from '@/sessions/useSessionListModel';
import { choicesOn, cliChoices, countLabel, filterChips, placeChoices } from '@/sessions/view';
import { sortChoices } from '@axiboard/shared/session-view-model';
import { chrome, colors, spacing } from '@/theme';
import { ViewSheet } from './ViewSheet';

/** A pill of the tools row. */
export function Tool({ icon, label, a11y, on, danger, badge, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; label?: string; a11y?: string; on?: boolean; danger?: boolean; badge?: number; onPress: () => void;
}) {
  const color = danger ? colors.danger : on ? colors.accent : colors.textDim;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.tool, on && styles.toolOn, danger && styles.toolDanger, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={a11y || (badge ? `${label}, ${badge} on` : label)}
      accessibilityState={{ selected: !!on }}
    >
      <Ionicons name={icon} size={15} color={color} />
      {label ? <Text style={[styles.toolText, on && styles.toolTextOn, danger && { color }]} numberOfLines={1}>{label}</Text> : null}
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </Pressable>
  );
}

/**
 * What the Sessions list and the Session Overview page both have over their
 * sessions: the search, "Filter & view" (the desktop's panel, as a sheet), the
 * sort and Re-sort, how many sessions and what is filtered, and Stop for what
 * runs in a project. `onShowSession` (a project's cards) goes back to the
 * session the tab was showing; `tools` are more pills for the end of the row.
 */
export function ListControls({ model, onShowSession, tools }: { model: ListModel; onShowSession?: () => void; tools?: ReactNode }) {
  const { prefs, update, applied, data, search, changeQuery, list, sessions, inProject, projectId, resort } = model;
  const { projects, live } = data.facts;
  const [viewOpen, setViewOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  const chips = filterChips(applied.filters, projects);
  const badge = choicesOn(applied, search.searching);
  const sortLabel = sortChoices(inProject).find(([value]) => value === applied.sort.by)?.[1] ?? '';
  const sortOptions: SheetOption[] = sortChoices(inProject).map(([value, label]) => ({
    label,
    hint: value === applied.sort.by ? 'chosen' : undefined,
    onPress: () => update({ sort: { by: value } }),
  }));
  const projectName = projects.find((p) => p.id === projectId)?.name;
  const running = projectId ? sessions.filter((s) => !!live[s.sessionId] && !live[s.sessionId].exited) : [];

  return (
    <View style={styles.controls}>
      <TextInput
        value={search.query}
        onChangeText={changeQuery}
        placeholder="Search sessions…"
        placeholderTextColor={colors.textFaint}
        style={styles.search}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        accessibilityLabel="Search sessions"
      />
      {search.query ? (
        <Pressable
          onPress={() => update({ search: { inMessages: !prefs.search.inMessages } })}
          style={styles.inMessages}
          accessibilityRole="checkbox"
          accessibilityLabel="Search in messages"
          accessibilityState={{ checked: prefs.search.inMessages }}
        >
          <Ionicons name={prefs.search.inMessages ? 'checkbox' : 'square-outline'} size={18} color={prefs.search.inMessages ? colors.accent : colors.textDim} />
          <Text style={styles.inMessagesText}>Search in messages</Text>
        </Pressable>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.bar} keyboardShouldPersistTaps="handled">
        <Tool icon="options-outline" label="Filter & view" badge={badge} on={badge > 0} onPress={() => setViewOpen(true)} />
        <Tool icon="swap-vertical" label={sortLabel} a11y={`Sort by: ${sortLabel}`} onPress={() => setSortOpen(true)} />
        <Tool
          icon={applied.sort.dir === 'asc' ? 'arrow-up' : 'arrow-down'}
          a11y="Reverse order"
          on={applied.sort.dir === 'asc'}
          onPress={() => update({ sort: { dir: applied.sort.dir === 'asc' ? 'desc' : 'asc' } })}
        />
        <Tool icon="refresh" a11y="Re-sort" onPress={resort} />
        {tools}
      </ScrollView>
      {/* A search has its own count and Stop, under here. */}
      <View style={styles.summary}>
        {onShowSession ? <Tool icon="chatbubble-outline" label="Session" onPress={onShowSession} /> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.fillRow} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
          {search.searching ? null : <Text style={styles.count}>{data.ready ? countLabel(list.total, list.running) : ''}</Text>}
          {chips.map((chip) => (
            <Pressable
              key={chip.key}
              onPress={() => update({ filters: chip.clear })}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Remove the filter ${chip.label}`}
            >
              <Text style={styles.chipText} numberOfLines={1}>{chip.label}</Text>
              <Ionicons name="close" size={14} color={colors.textDim} />
            </Pressable>
          ))}
        </ScrollView>
        {running.length && !search.searching ? (
          <Tool icon="stop-circle-outline" label={`Stop ${running.length} running`} danger onPress={() => askToStop(running, '', `in ${projectName}`)} />
        ) : null}
      </View>
      {search.searching ? (
        <SearchStopBar results shown={list.total} running={list.runningSessions} leftOut={search.excluded.size} query={search.search} onRestore={search.restore} />
      ) : null}
      <ViewSheet
        visible={viewOpen}
        view={applied}
        onChange={update}
        onClose={() => setViewOpen(false)}
        inProject={inProject}
        clis={cliChoices(data.clis, applied.filters.clis)}
        places={placeChoices(sessions, projects, applied.filters.place)}
        windows={search.windows}
      />
      <Sheet visible={sortOpen} title="Sort by" options={sortOptions} onClose={() => setSortOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.sm },
  search: {
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    fontSize: 15,
    ...SIDE_FIELD,
  },
  inMessages: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  inMessagesText: { color: colors.textDim, fontSize: 13 },
  // Out to the screen edges (the parent pads by lg), so the pills scroll under them.
  scroll: { marginHorizontal: -spacing.lg, flexGrow: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1, borderColor: colors.border },
  toolOn: { backgroundColor: 'rgba(128,136,255,0.18)', borderColor: colors.accent },
  toolDanger: { borderColor: colors.danger },
  toolText: { color: colors.textDim, fontSize: 13 },
  toolTextOn: { color: colors.text },
  badge: { color: chrome.button.text, backgroundColor: colors.accent, fontSize: 11, fontWeight: '700', minWidth: 18, textAlign: 'center', borderRadius: 9, overflow: 'hidden', paddingHorizontal: 4 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fillRow: { flex: 1 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  count: { color: colors.textFaint, fontSize: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, maxWidth: 220, paddingHorizontal: spacing.sm, borderRadius: 14, backgroundColor: colors.surface },
  chipText: { flexShrink: 1, color: colors.textDim, fontSize: 12 },
  pressed: { backgroundColor: chrome.list.pressed ?? colors.surface },
});
