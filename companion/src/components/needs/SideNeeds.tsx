// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Needs you on top of the Projects list of a sidebar (a computer, DeX, a tablet): nothing waits, nothing shows.
import { ScrollView, StyleSheet, View } from 'react-native';

import { SIDE_EDGE } from '@/computer/look';
import { useShown } from '@/layout/shown';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { useEverySession } from '@/needs/useEverySession';
import { useNeedsFold } from '@/needs/needs-fold';
import { spacing } from '@/theme';
import { NeedList } from './NeedList';
import { NeedsHead } from './NeedsHead';

export function SideNeeds() {
  const { needs, projects, refresh } = useEveryNeeds(useShown());
  const sessions = useEverySession();
  const isFolded = useNeedsFold((s) => s.isFolded);
  if (!needs.length) return null;
  return (
    <View style={styles.block}>
      <NeedsHead needs={needs} />
      {/* The list under it keeps half of the sidebar, however much waits. */}
      {isFolded ? null : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.cards}>
          <NeedList compact needs={needs} projects={projects} sessions={sessions} refresh={refresh} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { maxHeight: '50%', paddingTop: spacing.sm },
  scroll: { flexGrow: 0 },
  cards: { gap: 6, paddingHorizontal: SIDE_EDGE },
});
