// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { usePullRefresh } from '@/components/PullRefresh';
import type { Project, ProjectPlan } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { PlanSection, type PlanPart } from '../PlanSection';
import { StartSheet, type StartRequest } from '../StartSheet';
import { useTabScroll } from '../useTabScroll';

/**
 * The Plan tab (`part` 'plan', the plan's phases) or the Todos tab ('todos'),
 * as on the desktop, with the sheet that starts a session on one of them.
 * Both read the same plan data.
 */
export function PlanTab({ project, part, plan, loading, onChanged, onRefresh }: {
  project: Project;
  part: PlanPart;
  plan: (ProjectPlan & { error?: string }) | undefined;
  loading: boolean;
  onChanged: () => void;
  onRefresh: () => unknown;
}) {
  const pull = usePullRefresh(onRefresh);
  const scroll = useTabScroll(project.id, part);
  const content = useRef<ViewInstance>(null);
  const [start, setStart] = useState<StartRequest | null>(null);
  const reveal = (row: ViewInstance) => {
    if (content.current) row.measureLayout(content.current, (_x, y) => scroll.ref.current?.scrollTo({ y: Math.max(0, y - spacing.xl), animated: false }));
  };

  return (
    <>
      <ScrollView {...scroll} refreshControl={pull}>
        {plan && !plan.error ? (
          // What a phase is measured against: react-native-web's ScrollView knows no innerViewRef.
          <View ref={content} collapsable={false}>
            <PlanSection projectId={project.id} data={plan} part={part} onChanged={onChanged} onStart={setStart} onReveal={reveal} />
          </View>
        ) : plan?.error ? <Text style={styles.empty}>{plan.error}</Text>
          : loading ? <ActivityIndicator style={{ margin: spacing.lg }} color={colors.accent} /> : null}
      </ScrollView>
      <StartSheet project={project} start={start} onClose={() => setStart(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
});
