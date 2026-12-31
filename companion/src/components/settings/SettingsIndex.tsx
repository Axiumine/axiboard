// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings on a computer: the pages in groups on the left, the one in use beside them under its name, the search on the right.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAreaWidth } from '@/layout/size';
import type { IndexGroup, IndexKey } from '@/settings/index-groups';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

/** The page's text column is no wider than this. */
const COLUMN = 720;
/** The narrowest page the index fits in beside a page. */
const INDEX_FROM = 640;

/** Whether Settings are an index with a page beside it: on a computer with the room for both. */
export function useSettingsIndexed(): boolean {
  return useAreaWidth() >= INDEX_FROM && ON_COMPUTER;
}

export function SettingsIndex({ groups, active, onChoose, computer, search, children }: { groups: readonly IndexGroup[]; active: IndexKey | null; onChoose: (key: IndexKey) => void; computer: string; search: ReactNode; children: ReactNode }) {
  const title = groups.flatMap((group) => group.items).find((item) => item.key === active)?.label ?? 'Search';
  return (
    <View style={styles.screen}>
      <ScrollView style={styles.index} contentContainerStyle={styles.indexContent} accessibilityRole="tablist" accessibilityLabel="Settings">
        {groups.map((group) => (
          <View key={group.name} style={styles.group}>
            <Text style={styles.groupName}>{group.name}</Text>
            {group.items.map((item) => {
              const on = item.key === active;
              return (
                <Pressable key={item.key} onPress={() => onChoose(item.key)} style={(state) => [styles.item, (state as { hovered?: boolean }).hovered && styles.hovered, on && styles.on]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Text style={[styles.label, on && styles.labelOn]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
      <View style={styles.page}>
        <View style={styles.head}>
          <View style={styles.titles}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            <Text style={styles.sub}>{`These are the settings of ${computer}.`}</Text>
          </View>
          <View style={styles.search}>{search}</View>
        </View>
        <View style={styles.body}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: colors.background },
  index: { flexGrow: 0, width: 190, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  indexContent: { paddingVertical: spacing.md, paddingHorizontal: 10, gap: spacing.md },
  group: { gap: 2 },
  groupName: { color: colors.textDim, fontSize: 12, fontWeight: '600', paddingHorizontal: 10, paddingVertical: spacing.xs },
  item: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 6 },
  hovered: { backgroundColor: colors.surface },
  on: { backgroundColor: 'rgba(122,132,255,0.16)' },
  label: { color: colors.textDim, fontSize: 13 },
  labelOn: { color: colors.text, fontWeight: '600' },
  page: { flex: 1, minWidth: 0 },
  head: { width: '100%', maxWidth: COLUMN + spacing.xl + spacing.sm, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  titles: { gap: spacing.xs },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  sub: { color: colors.textDim, fontSize: 13 },
  search: { width: 260 },
  body: { flex: 1, width: '100%', maxWidth: COLUMN + spacing.xl, paddingLeft: spacing.sm },
});
