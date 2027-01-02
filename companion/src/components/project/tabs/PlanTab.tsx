// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import type { Project, ProjectPlan } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { PlanBanners } from '../PlanBanners';
import { PlanSection, type PlanPart } from '../PlanSection';
import { StartSheet, type StartRequest } from '../StartSheet';
import { UndoDelete } from '../UndoDelete';
import { useReveal } from '../useReveal';
import { useTabScroll } from '../useTabScroll';
import type { Deleted } from '../usePlanWrites';

/**
 * The Plan tab (`part` 'plan', the plan's phases) or the Todos tab ('todos'),
 * as on the desktop, with the sheet that starts a session on one of them and
 * the Undo of the last deletion. Both read the same plan data.
 */
export function PlanTab({ project, part, plan, loading, onChanged, onRefresh }: { project: Project; part: PlanPart; plan: (ProjectPlan & { error?: string }) | undefined; loading: boolean; onChanged: () => void; onRefresh: () => unknown }) {
  const pull = usePullRefresh(onRefresh);
  const scroll = useTabScroll(project.id, part);
  const { content, reveal } = useReveal(scroll.ref);
  const [start, setStart] = useState<StartRequest | null>(null);
  const [deleted, setDeleted] = useState<Deleted | null>(null);

  return (
    <>
      <ScrollView {...scroll} refreshControl={pull}>
        {plan && !plan.error ? (
          <View ref={content} collapsable={false}>
            <PlanBanners project={project} plan={plan} onChanged={onChanged} />
            <PlanSection projectId={project.id} data={plan} part={part} onChanged={onChanged} onStart={setStart} onReveal={reveal} onDeleted={setDeleted} />
          </View>
        ) : plan?.error ? (
          <Text style={styles.empty}>{plan.error}</Text>
        ) : loading ? (
          <ActivityIndicator style={{ margin: spacing.lg }} color={colors.accent} />
        ) : null}
      </ScrollView>
      {deleted?.projectId === project.id ? <UndoDelete deleted={deleted} onGone={() => setDeleted(null)} onChanged={onChanged} /> : null}
      <StartSheet project={project} start={start} onClose={() => setStart(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
});
