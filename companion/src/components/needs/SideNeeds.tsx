// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Needs you on top of the Projects list of a sidebar (a computer, DeX, a tablet): nothing waits, nothing shows.
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { SIDE_EDGE } from '@/computer/look';
import { useShown } from '@/layout/shown';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { useEverySession } from '@/needs/useEverySession';
import { useAsItWasAt } from '@/store/last-online';
import { colors, spacing } from '@/theme';
import { NeedList } from './NeedList';

export function SideNeeds() {
  const { needs, projects, refresh } = useEveryNeeds(useShown());
  const sessions = useEverySession();
  const at = useAsItWasAt();
  if (!needs.length) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading} accessibilityRole="header">
        Needs you <Text style={styles.count}>{at ? `${needs.length} at ${at}` : needs.length}</Text>
      </Text>
      {/* The list under it keeps half of the sidebar, however much waits. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.cards}>
        <NeedList compact needs={needs} projects={projects} sessions={sessions} refresh={refresh} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { maxHeight: '50%', paddingTop: spacing.sm },
  heading: { color: colors.attention, fontSize: 13, fontWeight: '600', paddingHorizontal: SIDE_EDGE, paddingBottom: spacing.sm },
  count: { color: colors.textFaint, fontWeight: '400' },
  scroll: { flexGrow: 0 },
  cards: { gap: 6, paddingHorizontal: SIDE_EDGE },
});
