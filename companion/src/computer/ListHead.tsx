// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What brings the whole sidebar back from a list open over the workspace, and the head it is in on a computer, with the
// list's name. On DeX and on a tablet the list has a head of its own (PageHeader), which takes the button.
import { createContext, useContext, type Ref } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { tabGlyph } from '@/components/tab-glyphs';
import { useSidebar } from '@/layout/sidebar';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { inSidebar } from './list-over';

/** The tab whose list this is, while it is over the workspace; null anywhere else. */
export const ListOverTab = createContext<string | null>(null);

const NAMES: Readonly<Record<string, string>> = { projects: 'Projects', opened: 'Files' };

/** Nothing out of a list over the workspace. */
export function WholeSidebarButton() {
  const tab = useContext(ListOverTab);
  if (!tab) return null;
  const showWhole = () => {
    useSidebar.getState().setCompact(false);
    // On a computer the sidebar stays on this list; elsewhere it has the projects alone.
    if (ON_COMPUTER) inSidebar.show(tab);
  };
  return (
    <Pressable onPress={showWhole} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Show the whole sidebar">
      {tabGlyph('sidebar-open')?.(ON_COMPUTER ? 18 : 22, colors.textDim)}
    </Pressable>
  );
}

export function ListHead({ tab, at }: { tab: string; at: Ref<ViewInstance> }) {
  const name = NAMES[tab] ?? tab;
  return (
    <View ref={at} style={styles.head} accessibilityLabel={name} tabIndex={-1}>
      <Text style={styles.name} numberOfLines={1} accessibilityRole="header">
        {name}
      </Text>
      <WholeSidebarButton />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingTop: 4, paddingLeft: spacing.lg },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  button: { width: 44, height: ON_COMPUTER ? 40 : 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.5 },
});
