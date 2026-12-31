// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A phone's Overview while something waits: what waits as the big cards of Needs you, on top, then Working and the rest.
import { useMemo, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { NeedList } from '@/components/needs/NeedList';
import { GAP } from '@/overview/fit';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { useEverySession } from '@/needs/useEverySession';
import type { WidgetCell } from '@axiboard/shared/overview/cells';

/** The widgets that say what the cards on top say already. */
const SAID = new Set(['needs', 'waiting']);

/** Without what the cards say, and with Working first. */
function behindNeeds(cells: WidgetCell[]): WidgetCell[] {
  const rest = cells.filter(({ id }) => !SAID.has(id));
  return [...rest.filter(({ id }) => id === 'working'), ...rest.filter(({ id }) => id !== 'working')];
}

/** The cells to draw and what goes over them; `phone`: the Overview is one column of a phone. */
export function usePhoneNeeds(projectId: string, cells: WidgetCell[], { phone, inView }: { phone: boolean; inView: boolean }): { cells: WidgetCell[]; top: ReactElement | null } {
  const { needs, projects, refresh } = useEveryNeeds(phone && inView);
  const sessions = useEverySession();
  const mine = phone ? needs.filter((need) => need.projectId === projectId) : [];
  const waiting = mine.length > 0;
  const drawn = useMemo(() => (waiting ? behindNeeds(cells) : cells), [cells, waiting]);
  const top = waiting ? (
    <View style={styles.top}>
      <NeedList inProject needs={mine} projects={projects} sessions={sessions} refresh={refresh} />
    </View>
  ) : null;
  return { cells: drawn, top };
}

const styles = StyleSheet.create({
  top: { gap: GAP, marginBottom: GAP },
});
