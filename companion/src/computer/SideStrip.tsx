// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useContext, useRef, useState, type Ref } from 'react';
import { Pressable, StyleSheet, View, type ViewInstance } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { barName, useAppTabs } from '@/components/AppTabBar';
import { NumberIcon } from '@/components/NumberIcon';
import { tabGlyph } from '@/components/tab-glyphs';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability } from '@/store/connection';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { chrome, colors } from '@/theme';
import { InSidebar } from '@/windows/in-sidebar';
import { useCanOpenWindows } from '@/windows/open';
import { attachSidebar, detachSidebar } from '@/windows/sidebar-window';
import type { Area } from './bubble-place';
import { SIDE_BACKGROUND } from './look';
import { NotificationsBubble } from './NotificationsBubble';
import { SideComputer } from './SideComputer';

const AGENTS = { name: 'agents', label: 'Agents', icon: 'people-outline' } as const;

/** The desktop's one row, in its order: the lists and Agents, then, after the divider, Terminals and the pages. */
const BEFORE = ['projects', 'agents', 'opened'];
const AFTER = ['index', 'processes', 'stats', 'notifications', 'settings'];
const ICON = 20;

type Tab = ReturnType<typeof useAppTabs>[number];

/** A tab of the row: its number in the icon, lit while its list or page shows, underlined while it is the list in the sidebar. */
function StripTab({ tab, number, lit, here, onPress, at }: { tab: Tab; number?: string; lit: boolean; here: boolean; onPress: () => void; at?: Ref<ViewInstance> }) {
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
  const tabs = useAppTabs();
  const numbers = useTabNumbers();
  const strip = useRef<ViewInstance>(null);
  const bell = useRef<ViewInstance>(null);
  const [bubble, setBubble] = useState<{ bell: Area; strip: Area } | null>(null);
  const openBubble = () => {
    strip.current?.measureInWindow((x, y, width, height) => {
      const around = { x, y, width, height };
      bell.current?.measureInWindow((bellX, bellY, bellWidth, bellHeight) => setBubble({ strip: around, bell: { x: bellX, y: bellY, width: bellWidth, height: bellHeight } }));
    });
  };
  // The plans are in Files.
  const here = barName(side);
  const isLit = (name: string) => name === here || (!!main && name === barName(main));
  const agents = useCapability('get-agent-profiles');
  const active = useAgentRead('get-agent-profiles', agents ? [] : null).data?.filter((agent) => agent.status === 'active').length;
  // Agents is a screen of its own, over the workspace, where the tabs have none for it.
  const all: readonly Tab[] = agents && !tabs.some((tab) => tab.name === 'agents') ? [...tabs, AGENTS] : tabs;
  const inOrder = (names: readonly string[]) => names.flatMap((name) => all.filter((tab) => tab.name === name));
  const drawn = (tab: Tab) => {
    const isBell = ON_COMPUTER && tab.name === 'notifications';
    const press = () => {
      if (isBell) openBubble();
      else if (tab === AGENTS) router.push('/agents');
      else onTab(tab.name);
    };
    return <StripTab key={tab.name} at={isBell ? bell : undefined} tab={tab} number={tab === AGENTS ? active?.toString() : numbers[tab.name]} lit={isLit(tab.name) || (isBell && !!bubble)} here={tab.name === here} onPress={press} />;
  };
  return (
    <View style={[styles.strip, bottomInset === undefined ? styles.above : [styles.below, { paddingBottom: bottomInset }]]} accessibilityRole="tablist" ref={strip}>
      {ON_COMPUTER ? <SideComputer /> : null}
      <View style={styles.row}>
        {inOrder(BEFORE).map(drawn)}
        <View style={styles.divider} />
        {inOrder(AFTER).map(drawn)}
        <DetachButton />
      </View>
      {bubble ? <NotificationsBubble {...bubble} onClose={() => setBubble(null)} /> : null}
    </View>
  );
}

/** The sidebar into a window of its own, as from the desktop's strip, and back from there. */
function DetachButton() {
  const canOpen = useCanOpenWindows();
  const isOut = useContext(InSidebar);
  if (!canOpen) return null;
  return (
    <Pressable onPress={isOut ? attachSidebar : detachSidebar} style={styles.tab} accessibilityRole="button" accessibilityLabel={isOut ? 'Attach the sidebar to the main window' : 'Detach the sidebar into its own window'}>
      <Ionicons name={isOut ? 'enter-outline' : 'open-outline'} size={ICON - 2} color={chrome.tabBar.inactive} />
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
