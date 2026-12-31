// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type Ref } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { useAppTabs } from '@/components/AppTabBar';
import { NumberIcon } from '@/components/NumberIcon';
import { ON_COMPUTER } from '@/shell/words';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { chrome, colors } from '@/theme';
import type { Area } from './bubble-place';
import { SIDE_BACKGROUND, isSideTab } from './look';
import { NotificationsBubble } from './NotificationsBubble';
import { SideComputer } from './SideComputer';

/** The upper row: the tabs that are pages, in the desktop's order. The lists are the lower one. */
const PAGES = ['processes', 'stats', 'notifications', 'settings'];
const LIST_ICON = 21;
/** The desktop's 15 beside its 18. */
const PAGE_ICON = 17.5;

type Tab = ReturnType<typeof useAppTabs>[number];
type TabProps = { tab: Tab; number?: string; lit: boolean; onPress: () => void };

/** A page of the upper row: smaller, its number beside the icon, lit by its colour alone. */
function PageTab({ tab, number, lit, onPress, at }: TabProps & { at?: Ref<ViewInstance> }) {
  const color = lit ? colors.text : chrome.tabBar.inactive;
  return (
    <Pressable ref={at} style={styles.page} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: lit }} accessibilityLabel={tab.label}>
      <Ionicons name={tab.icon} size={PAGE_ICON} color={color} />
      {number ? (
        <Text style={[styles.number, { color }]} aria-hidden>
          {number}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** A list of the lower row: its number in the icon, underlined while it is the one on show. */
function ListTab({ tab, number, lit, here, onPress }: TabProps & { here: boolean }) {
  return (
    <Pressable style={styles.list} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: lit }} accessibilityLabel={tab.label}>
      <NumberIcon name={tab.icon} size={LIST_ICON} color={lit ? colors.text : chrome.tabBar.inactive} lit={lit} litColor={colors.text} text={number} />
      <View style={[styles.line, here && styles.here]} />
    </Pressable>
  );
}

/**
 * The tabs beside a workspace, on a computer and on DeX: the desktop's strip,
 * icons alone in two rows as wide as the sidebar. Above, smaller, the pages
 * (the Task Manager, Stats, Notifications, Settings), lit while the workspace
 * shows them (`main`); under them the lists, the one on show underlined
 * (`side`). On a computer it tops the sidebar, their names come up under the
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
  const pages = PAGES.flatMap((name) => tabs.filter((tab) => tab.name === name));
  const isLit = (name: string) => name === side || name === main;
  return (
    <View style={[styles.strip, bottomInset === undefined ? styles.above : [styles.below, { paddingBottom: bottomInset }]]} accessibilityRole="tablist" ref={strip}>
      {ON_COMPUTER ? <SideComputer /> : null}
      <View style={styles.row}>
        {pages.map((tab) => {
          const isBell = ON_COMPUTER && tab.name === 'notifications';
          return <PageTab key={tab.name} at={isBell ? bell : undefined} tab={tab} number={numbers[tab.name]} lit={isLit(tab.name) || (isBell && !!bubble)} onPress={isBell ? openBubble : () => onTab(tab.name)} />;
        })}
      </View>
      <View style={styles.row}>
        {tabs
          .filter((tab) => isSideTab(tab.name))
          .map((tab) => (
            <ListTab key={tab.name} tab={tab} number={numbers[tab.name]} lit={isLit(tab.name)} here={tab.name === side} onPress={() => onTab(tab.name)} />
          ))}
      </View>
      {bubble ? <NotificationsBubble {...bubble} onClose={() => setBubble(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { paddingTop: 8, paddingHorizontal: 14, gap: 2, backgroundColor: SIDE_BACKGROUND },
  above: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  below: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  // From one edge of the sidebar to the other.
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  page: { height: 28, minWidth: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 6 },
  number: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  list: { height: 42, width: 40, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 2, right: 2, bottom: 0, height: 2, borderRadius: 1 },
  here: { backgroundColor: colors.accent },
});
