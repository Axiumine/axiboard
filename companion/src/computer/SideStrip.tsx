// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useContext, type Ref } from 'react';
import { Pressable, StyleSheet, View, type ViewInstance } from 'react-native';

import { barName } from '@/components/AppTabBar';
import { NumberIcon } from '@/components/NumberIcon';
import { tabGlyph } from '@/components/tab-glyphs';
import { useHinge } from '@/layout/hinge';
import { canCompact, useSidebar } from '@/layout/sidebar';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors } from '@/theme';
import { InSidebar } from '@/windows/in-sidebar';
import { useCanOpenWindows } from '@/windows/open';
import { attachSidebar, detachSidebar } from '@/windows/sidebar-window';
import { SIDE_BACKGROUND } from './look';
import { NotificationsBubble } from './NotificationsBubble';
import { SideComputer } from './SideComputer';
import { useBellBubble, useStripItems, type StripItem } from './strip-items';

const ICON = 20;

/** A tab of the row: its number in the icon, lit while its list or page shows, underlined while it is the list in the sidebar. */
function StripTab({ item: { tab, number }, lit, here, onPress, at }: { item: StripItem; lit: boolean; here: boolean; onPress: () => void; at?: Ref<ViewInstance> | undefined }) {
  return (
    <Pressable ref={at} style={styles.tab} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: lit }} accessibilityLabel={tab.label}>
      <NumberIcon name={tab.icon} size={ICON} color={lit ? colors.text : chrome.tabBar.inactive} lit={lit} litColor={colors.text} text={number} glyph={tabGlyph(tab.name)} />
      <View style={[styles.line, here && styles.here]} />
    </Pressable>
  );
}

/**
 * The tabs beside a workspace, on a computer and on DeX: the desktop's strip,
 * icons alone in one row as wide as the sidebar, a divider before Terminals.
 * The pages (the Task Manager, Stats, Notifications, Settings) are lit while
 * the workspace shows them (`main`); the list on show is underlined (`side`).
 * On a computer the computer in use tops it, the icons' names come up under the
 * mouse (page-look.ts), and Notifications is not a page, as on the desktop: its
 * bell opens a bubble over the sidebar. `bottomInset`: it is at the bottom of
 * the sidebar instead (DeX), and leaves that room under it.
 */
export function SideStrip({ side, main, onTab, bottomInset }: { side: string; main: string | null; onTab: (name: string) => void; bottomInset?: number }) {
  const { before, after } = useStripItems(onTab);
  const { strip, bell, bubble, open, close } = useBellBubble();
  // The plans are in Files.
  const here = barName(side);
  const isLit = (name: string) => name === here || (!!main && name === barName(main));
  const drawn = (item: StripItem) => {
    const { name } = item.tab;
    return <StripTab key={name} at={item.isBell ? bell : undefined} item={item} lit={isLit(name) || (item.isBell && !!bubble)} here={name === here} onPress={item.isBell ? open : item.open} />;
  };
  return (
    <View style={[styles.strip, bottomInset === undefined ? styles.above : [styles.below, { paddingBottom: bottomInset }]]} accessibilityRole="tablist" ref={strip}>
      {ON_COMPUTER ? <SideComputer /> : null}
      <View style={styles.row}>
        {before.map(drawn)}
        <View style={styles.divider} />
        {after.map(drawn)}
        <DetachButton style={styles.tab} />
        <CompactButton />
      </View>
      {bubble ? <NotificationsBubble {...bubble} onClose={close} /> : null}
    </View>
  );
}

/** The sidebar into a window of its own, as from the desktop's strip, and back from there. */
export function DetachButton({ style }: { style: object }) {
  const canOpen = useCanOpenWindows();
  const isOut = useContext(InSidebar);
  if (!canOpen) return null;
  return (
    <Pressable onPress={isOut ? attachSidebar : detachSidebar} style={style} accessibilityRole="button" accessibilityLabel={isOut ? 'Attach the sidebar to the main window' : 'Detach the sidebar into its own window'}>
      <Ionicons name={isOut ? 'enter-outline' : 'open-outline'} size={ICON - 2} color={chrome.tabBar.inactive} />
    </Pressable>
  );
}

/** Leaves of the sidebar its buttons alone, in a column (SideColumn). Not in a window of its own, nor in one with no room for two panes. */
function CompactButton() {
  const isOut = useContext(InSidebar);
  const hinge = useHinge();
  if (isOut || !hinge || !canCompact()) return null;
  return (
    <Pressable onPress={() => useSidebar.getState().setCompact(true)} style={styles.tab} accessibilityRole="button" accessibilityLabel="Hide sidebar">
      {tabGlyph('sidebar-close')?.(ICON - 2, chrome.tabBar.inactive)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: { paddingTop: 8, paddingHorizontal: 10, gap: 2, backgroundColor: SIDE_BACKGROUND },
  above: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  below: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  // From one edge of the sidebar to the other.
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  divider: { width: StyleSheet.hairlineWidth, height: 20, backgroundColor: colors.border },
  tab: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 4, right: 4, bottom: 0, height: 2, borderRadius: 1 },
  here: { backgroundColor: colors.accent },
});
