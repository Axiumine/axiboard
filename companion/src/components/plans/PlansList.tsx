// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import { Sheet } from '@/components/Sheet';
import { useShown } from '@/layout/shown';
import { useContentMatches } from '@/files/content-search';
import { noPlans, PLAN_MENUS, planChip, planOptions } from '@/plans/plan-menus';
import { planStorage } from '@/plans/plan-prefs';
import { act, useProjectTree } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';
import { SIDE_BACKGROUND, SIDE_EDGE } from '@/computer/look';
import { colors, spacing } from '@/theme';
import { activePlanFilterCount, filterPlans, groupPlans, loadPlanListPrefs, planFilterChoices, planKey, planPlaceLabel, prunePlanFilters, savePlanListPrefs, sortPlans, type Plan, type PlanListKind, type PlanListPrefs } from '@axiboard/shared/plans-list-model';
import type { LocatedFile } from '@axiboard/shared/remote/dto-files';

/** The plans are found by their text too, not by their name alone. */
const IN_PLANS = ['plan'] as const;
const NO_FILTERS = { project: 'all', folder: 'all', date: 'all', session: 'all' };

/**
 * The plans, as the desktop sidebar's: the plans Claude Code wrote on the
 * computer (~/.claude/plans, and those of its other Claude accounts), grouped, sorted, filtered and searched with
 * the desktop's own rules (shared/src/plans-list-model). A plan opens in the
 * file viewer, formatted, where it can be edited and saved.
 */
export function PlansList({ query = '' }: { query?: string }) {
  const online = useConnection((s) => s.status.state === 'online');
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => request('get-plans'), enabled: online });
  const [saved, setSaved] = useState<PlanListPrefs>(() => loadPlanListPrefs(planStorage));
  const choices = useMemo(() => planFilterChoices(plans.data), [plans.data]);
  // A project or a folder that has no plan any more hides nothing.
  const prefs = useMemo(() => (plans.data ? prunePlanFilters(saved, choices).prefs : saved), [plans.data, saved, choices]);
  const [menu, setMenu] = useState<PlanListKind | null>(null);
  const matches = useContentMatches(IN_PLANS, query);
  // The plan being adopted into a project.
  const [adopting, setAdopting] = useState<Plan | null>(null);
  const canAdopt = useCapability('adopt-plan');
  const tree = useProjectTree();
  const targets = (tree.data?.projects || []).filter((p) => p.status === 'active');

  // Plans are written as sessions run: read them again each time the tab comes into sight.
  const shown = useShown();
  const { refetch } = plans;
  useEffect(() => {
    if (shown && online) refetch();
  }, [shown, online, refetch]);
  const pull = usePullRefresh(() => plans.refetch());

  const groups = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const found = (plans.data || []).filter((plan) => !wanted || matches?.has(planKey(plan)) || `${plan.title ?? ''} ${plan.filename}`.toLowerCase().includes(wanted));
    const sorted = sortPlans(filterPlans(found, prefs), prefs.sort);
    return groupPlans(sorted, prefs.group, prefs.sort).map((group) => ({ ...group, data: group.plans }));
  }, [plans.data, prefs, query, matches]);

  const choose = (patch: Partial<PlanListPrefs>) => {
    const next = { ...prefs, ...patch };
    setSaved(next);
    savePlanListPrefs(planStorage, next);
  };

  const open = async (plan: Plan) => {
    try {
      const place = await act<LocatedFile>('locate-file', [`${plan.dir || '~/.claude/plans'}/${plan.filename}`]);
      router.push({ pathname: '/file', params: { root: place.root, path: place.relativePath } });
    } catch (err: any) {
      Alert.alert(`Could not open ${plan.title || plan.filename}`, err?.message || String(err));
    }
  };

  // The plan's phases are added at the end of the project's plan, as on the desktop.
  const adopt = async (plan: Plan, project: { id: string; name: string }) => {
    try {
      const { phases = 0 } = await act<{ phases?: number }>('adopt-plan', [project.id, plan.filename, ...(plan.dir ? [{ dir: plan.dir }] : [])]);
      tree.refetch();
      Alert.alert(`Adopted into ${project.name}`, `${phases} ${phases === 1 ? 'phase' : 'phases'} added to its plan.`, [
        { text: 'Stay', style: 'cancel' },
        { text: 'Open the project', onPress: () => router.push({ pathname: '/project/[id]', params: { id: project.id, tab: 'plan' } }) },
      ]);
    } catch (err: any) {
      Alert.alert('Could not adopt the plan', err?.message || String(err));
    }
  };

  const isFiltered = activePlanFilterCount(prefs) > 0;
  const clear = () => choose(NO_FILTERS);
  const chip = (key: string, text: string, isOn: boolean, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} style={[styles.chip, isOn && styles.chipOn]} accessibilityRole="button">
      <Text style={styles.chipText} numberOfLines={1}>
        {text}
      </Text>
    </Pressable>
  );

  let empty: string | null = null;
  if (!online) empty = 'The computer is not connected.';
  else if (!plans.isLoading && !groups.length) empty = noPlans(isFiltered && !!plans.data?.length, !!query.trim());

  return (
    <View style={styles.screen}>
      <ScrollView horizontal style={styles.chips} contentContainerStyle={styles.chipsContent} showsHorizontalScrollIndicator={false}>
        {PLAN_MENUS.map(([kind]) => {
          const { text, hides } = planChip(kind, prefs, choices);
          return chip(kind, text, hides, () => setMenu(kind));
        })}
        {isFiltered ? chip('clear', 'Clear filters', false, clear) : null}
      </ScrollView>
      {online && plans.isLoading ? <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} /> : null}
      <SectionList
        sections={groups}
        keyExtractor={(plan) => `${plan.dir || ''}/${plan.filename}`}
        refreshControl={pull}
        stickySectionHeadersEnabled={false}
        ListEmptyComponent={
          empty ? (
            <View>
              <Text style={styles.empty}>{empty}</Text>
              {isFiltered && online ? (
                <Pressable onPress={clear} style={styles.clear} accessibilityRole="button">
                  <Text style={styles.clearText}>Clear filters</Text>
                </Pressable>
              ) : null}
            </View>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (section.title ? <Text style={styles.sectionTitle}>{section.title}</Text> : null)}
        renderItem={({ item }) => (
          <View style={styles.line}>
            <Pressable onPress={() => open(item)} onLongPress={canAdopt ? () => setAdopting(item) : undefined} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={item.title || item.filename}>
              <Text style={styles.title} numberOfLines={2}>
                {item.title || item.filename}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[planPlaceLabel(item, prefs.group), item.modified ? new Date(item.modified).toLocaleDateString() : null].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
            {canAdopt ? (
              <Pressable onPress={() => setAdopting(item)} hitSlop={10} style={styles.more} accessibilityRole="button" accessibilityLabel={`Adopt ${item.title || item.filename} into a project`}>
                <Ionicons name="ellipsis-horizontal" size={18} color={colors.textDim} />
              </Pressable>
            ) : null}
          </View>
        )}
      />
      <Sheet
        visible={!!adopting}
        title="Adopt into project"
        options={targets.map((p) => ({
          label: p.name,
          onPress: () => {
            if (adopting) adopt(adopting, p);
          },
        }))}
        onClose={() => setAdopting(null)}
      />
      <Sheet visible={!!menu} title={PLAN_MENUS.find(([kind]) => kind === menu)?.[1]} options={menu ? planOptions(menu, choices).map(({ value, ...option }) => ({ ...option, onPress: () => choose({ [menu]: value }) })) : []} onClose={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: SIDE_BACKGROUND },
  chips: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  chipsContent: { gap: spacing.sm, paddingHorizontal: SIDE_EDGE, paddingVertical: spacing.sm },
  chip: { height: 32, maxWidth: 220, paddingHorizontal: spacing.md, borderRadius: 16, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', backgroundColor: colors.surface },
  chipOn: { borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13 },
  sectionTitle: { color: colors.textFaint, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  line: { flexDirection: 'row', alignItems: 'center' },
  more: { paddingHorizontal: spacing.lg },
  row: { flex: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, minHeight: 52, justifyContent: 'center' },
  pressed: { backgroundColor: colors.raised },
  title: { color: colors.text, fontSize: 15 },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  clear: { alignSelf: 'center', padding: spacing.md },
  clearText: { color: colors.accent, fontSize: 15 },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
