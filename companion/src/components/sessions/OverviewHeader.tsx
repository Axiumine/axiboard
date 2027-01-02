// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import type { ListModel } from '@/sessions/useSessionListModel';
import { countLabel } from '@/sessions/view';
import { colors, spacing } from '@/theme';
import { useCanOpenWindows } from '@/windows/open';
import { OPEN_ALL, openSessionWindows, useShownSessions } from '@/windows/session-windows';
import { FilterChips } from './ListControls';

/**
 * The top of the Session Overview page beside the sidebar, as on the desktop:
 * its title over how many sessions there are, what is filtered, New session and
 * the button that opens those shown in windows. The toolbar and the search are
 * under it (ListControls). The count is not in the row that scrolls: beside the
 * buttons that row has little width, and it would cut it.
 */
export function OverviewHeader({ model, shown, view }: { model: ListModel; shown: readonly string[]; view?: ReactNode }) {
  const canOpenWindows = useCanOpenWindows();
  const { toOpen, onShown } = useShownSessions();
  useEffect(() => {
    onShown(shown);
  }, [shown, onShown]);
  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.title} accessibilityRole="header">
          Session Overview
        </Text>
        <Text style={styles.count}>{model.data.ready ? countLabel(model.list.total, model.list.running) : ''}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.middle} contentContainerStyle={styles.chips}>
        <FilterChips model={model} />
      </ScrollView>
      {view}
      <HeaderButton icon="add" label="New session" accessibilityLabel="New session" variant="primary" onPress={() => router.push('/new')} />
      {canOpenWindows && toOpen.length ? <HeaderButton icon="open-outline" accessibilityLabel={OPEN_ALL} onPress={() => openSessionWindows(toOpen)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  middle: { flex: 1 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  count: { color: colors.textFaint, fontSize: 12 },
});
