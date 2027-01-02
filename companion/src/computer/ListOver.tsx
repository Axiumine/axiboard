// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of the compact sidebar over the workspace, as wide as the sidebar is when it is whole. It is over every screen,
// as the divider of the sidebar is: what is open beside the sidebar lies over the tabs. While the sidebar is compact the
// tabs draw no list: this is the only one.
import { usePathname } from 'expo-router';
import { NavigationContext } from 'expo-router/react-navigation';
import { useEffect, useRef, type ReactElement } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';

import OpenedScreen from '@/app/(tabs)/opened';
import ProjectsScreen from '@/app/(tabs)/projects';
import { useHinge } from '@/layout/hinge';
import { TabShown } from '@/layout/shown';
import { clampSidebar, useSidebar } from '@/layout/sidebar';
import { AreaWidth, useWindowWidth } from '@/layout/size';
import { useListUi } from '@/projects/list-ui';
import { onTouch } from '@/shell/touch';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors } from '@/theme';
import { Hover } from './Hover';
import { useKeysInList } from './keys-in-list';
import { ListHead, ListOverTab } from './ListHead';
import { closeList, keepList, leaveList, overList, useListOver } from './list-over';
import { SIDE_BACKGROUND } from './look';

/** Closes it once something was chosen in it: a session, or a page that opened. */
function useClosedByChoice(): void {
  const path = usePathname();
  const chosen = useListUi((s) => s.revealCount);
  const last = useRef({ path, chosen });
  useEffect(() => {
    if (last.current.path !== path || last.current.chosen !== chosen) closeList();
    last.current = { path, chosen };
  }, [path, chosen]);
}

/** Android's back button, and Escape on a computer. */
function useClosedByBack(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      closeList();
      return true;
    });
    return () => back.remove();
  }, [isOpen]);
}

/** The name of a button of the column, beside it. */
function Tip({ left }: { left: number }) {
  const tip = useListOver((s) => s.tip);
  if (!tip) return null;
  return (
    <View style={[styles.tip, { left: left + 8, top: tip.y - TIP / 2 }]} pointerEvents="none">
      <Text style={styles.tipText}>{tip.label}</Text>
    </View>
  );
}

export function ListOver(): ReactElement | null {
  const { tab, drawn, isPinned, navigation } = useListOver();
  const hinge = useHinge();
  const windowWidth = useWindowWidth();
  const width = clampSidebar(
    useSidebar((s) => s.width),
    windowWidth,
  );
  const head = useKeysInList(tab, isPinned);
  useClosedByChoice();
  useClosedByBack(tab !== null);
  if (!hinge) return null;
  const left = hinge.x;
  const isOpen = tab !== null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {isOpen && isPinned ? <Pressable style={[styles.outside, { left }]} onPress={closeList} accessibilityLabel="Close the list" /> : null}
      {drawn ? (
        <Hover fills onEnter={overList} onLeave={leaveList} style={[styles.list, { left, width }, !isOpen && styles.closed]}>
          <View style={styles.fill} {...onTouch(keepList)}>
            <AreaWidth.Provider value={width}>
              <NavigationContext.Provider value={navigation as never}>
                <TabShown.Provider value={isOpen}>
                  <ListOverTab.Provider value={drawn}>
                    {ON_COMPUTER ? <ListHead tab={drawn} at={head} /> : null}
                    {drawn === 'projects' ? <ProjectsScreen /> : <OpenedScreen />}
                  </ListOverTab.Provider>
                </TabShown.Provider>
              </NavigationContext.Provider>
            </AreaWidth.Provider>
          </View>
        </Hover>
      ) : null}
      <Tip left={left} />
    </View>
  );
}

const TIP = 32;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  outside: { position: 'absolute', top: 0, right: 0, bottom: 0 },
  list: { position: 'absolute', top: 0, bottom: 0, backgroundColor: SIDE_BACKGROUND, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border, boxShadow: '18px 0 40px rgba(0,0,0,0.45)' },
  closed: { display: 'none' },
  tip: { position: 'absolute', height: TIP, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: chrome.pageTabs.background },
  tipText: { color: colors.text, fontSize: 13 },
});
