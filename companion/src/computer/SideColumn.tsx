// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar while it is compact: the buttons of its strip in a column, in the same order, as on the desktop. The ones
// with a list open it over the workspace (ListOver), under the mouse or with a press; the others do what they do in the row.
import { useNavigation } from 'expo-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { barName } from '@/components/AppTabBar';
import { NumberIcon } from '@/components/NumberIcon';
import { tabGlyph } from '@/components/tab-glyphs';
import { COLUMN, useSidebar } from '@/layout/sidebar';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors } from '@/theme';
import { Hover } from './Hover';
import { closeList, inSidebar, leaveList, overButton, overOther, pressButton, useListOver } from './list-over';
import { isSideTab, SIDE_BACKGROUND } from './look';
import { NotificationsBubble } from './NotificationsBubble';
import { SideComputer } from './SideComputer';
import { DetachButton } from './SideStrip';
import { useBellBubble, useStripItems, type StripItem } from './strip-items';

const ICON = 20;

/** The list goes with the column: none is left open, or drawn, when the sidebar is whole. It opens things as from the tabs, whose navigation it takes. */
function useListOfTabs(onTab: (name: string) => void): void {
  const navigation = useNavigation();
  useEffect(() => {
    inSidebar.show = onTab;
  }, [onTab]);
  useEffect(() => {
    useListOver.setState({ navigation });
  }, [navigation]);
  useEffect(
    () => () => {
      closeList();
      useListOver.setState({ drawn: null, tip: null });
    },
    [],
  );
}

/** A button with no list: under the mouse it says its name beside the column. On a computer the page says it (page-look.ts). */
function Named({ label, children }: { label: string; children: ReactNode }) {
  const at = useRef<ViewInstance>(null);
  const enter = () => {
    overOther();
    if (ON_COMPUTER) return;
    at.current?.measureInWindow((_x, y, _width, height) => {
      // Pressed in the meantime, it may be gone.
      if (at.current) useListOver.setState({ tip: { label, y: y + height / 2 } });
    });
  };
  return (
    <Hover onEnter={enter} onLeave={() => useListOver.setState({ tip: null })}>
      <View ref={at} collapsable={false}>
        {children}
      </View>
    </Hover>
  );
}

function Lit({ item, isLit }: { item: StripItem; isLit: boolean }) {
  return <NumberIcon name={item.tab.icon} size={ICON} color={isLit ? colors.text : chrome.tabBar.inactive} lit={isLit} litColor={colors.text} text={item.number} glyph={tabGlyph(item.tab.name)} />;
}

/** The button of a list: lit by a line at its edge while it is the sidebar's, marked when something in it waits for the user. */
function ListButton({ item, isHere, isWaiting }: { item: StripItem; isHere: boolean; isWaiting: boolean }) {
  const { name, label } = item.tab;
  const isOpen = useListOver((s) => s.tab === name);
  return (
    <Hover onEnter={() => overButton(name)} onLeave={leaveList}>
      <Pressable style={[styles.button, isOpen && styles.open]} onPress={() => pressButton(name)} accessibilityRole="button" accessibilityState={{ selected: isHere }} aria-expanded={isOpen} accessibilityLabel={isWaiting ? `${label}, something needs you` : label}>
        {isHere ? <View style={styles.here} /> : null}
        <Lit item={item} isLit={isHere || isOpen} />
        {isWaiting ? <View style={styles.dot} /> : null}
      </Pressable>
    </Hover>
  );
}

export function SideColumn({ side, main, onTab }: { side: string; main: string | null; onTab: (name: string) => void }) {
  const { top, bottom } = useSafeAreaInsets();
  const { before, after } = useStripItems(onTab);
  const { strip, bell, bubble, open, close } = useBellBubble();
  const isWaiting = useEveryNeeds().needs.length > 0;
  const width = useSidebar((s) => s.width);
  useListOfTabs(onTab);
  const here = barName(side);
  const drawn = (item: StripItem) => {
    const { name, label } = item.tab;
    if (isSideTab(name)) return <ListButton key={name} item={item} isHere={name === here} isWaiting={isWaiting && name === 'projects'} />;
    const isLit = (!!main && name === barName(main)) || (item.isBell && !!bubble);
    const press = () => {
      closeList();
      useListOver.setState({ tip: null });
      if (item.isBell) open();
      else item.open();
    };
    return (
      <Named key={name} label={label}>
        <Pressable ref={item.isBell ? bell : undefined} style={styles.button} onPress={press} accessibilityRole="tab" accessibilityState={{ selected: isLit }} accessibilityLabel={label}>
          <Lit item={item} isLit={isLit} />
        </Pressable>
      </Named>
    );
  };
  return (
    <View style={styles.column} ref={strip} accessibilityLabel="Sidebar">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.buttons, { paddingTop: top + 6, paddingBottom: bottom + 6 }]}>
        <Named label="Show sidebar">
          <Pressable style={styles.button} onPress={() => useSidebar.getState().setCompact(false)} accessibilityRole="button" accessibilityLabel="Show sidebar">
            {tabGlyph('sidebar-open')?.(ICON, chrome.tabBar.inactive)}
          </Pressable>
        </Named>
        {ON_COMPUTER ? <SideComputer isIcon /> : null}
        <View style={styles.divider} />
        {before.map(drawn)}
        <View style={styles.divider} />
        {after.map(drawn)}
        <View style={styles.room} />
        <Named label="Detach the sidebar">
          <DetachButton style={styles.button} />
        </Named>
      </ScrollView>
      {bubble ? <NotificationsBubble {...bubble} beside={width} onClose={close} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1, backgroundColor: SIDE_BACKGROUND, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  buttons: { flexGrow: 1, alignItems: 'center' },
  button: { width: COLUMN, height: ON_COMPUTER ? 38 : 48, alignItems: 'center', justifyContent: 'center' },
  open: { backgroundColor: colors.raised },
  here: { position: 'absolute', left: 0, top: 8, bottom: 8, width: 2, borderRadius: 1, backgroundColor: colors.accent },
  dot: { position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.attention },
  divider: { width: 20, height: StyleSheet.hairlineWidth, marginVertical: 6, backgroundColor: colors.border },
  room: { flex: 1 },
});
