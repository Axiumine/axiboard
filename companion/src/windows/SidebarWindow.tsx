// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import OpenedScreen from '@/app/(tabs)/opened';
import ProjectsScreen from '@/app/(tabs)/projects';
import { isSideTab, SIDE_BACKGROUND } from '@/computer/look';
import { SideStrip } from '@/computer/SideStrip';
import { TabShown } from '@/layout/shown';
import { InSidebar } from './in-sidebar';
import { useSidebarWindow } from './sidebar-window';

/** The sidebar in a window of its own: its strip and its lists. What is picked opens in the main window, and so do the strip's pages. */
export function SidebarWindow() {
  const [side, setSide] = useState('projects');
  useSidebarWindow();
  const pick = (name: string) => {
    if (isSideTab(name)) setSide(name);
    else router.navigate((name === 'index' ? '/' : `/${name}`) as Href);
  };
  return (
    <InSidebar.Provider value>
      <View style={styles.fill}>
        <SideStrip side={side} main={null} onTab={pick} />
        <TabShown.Provider value>{side === 'projects' ? <ProjectsScreen /> : <OpenedScreen />}</TabShown.Provider>
      </View>
    </InSidebar.Provider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: SIDE_BACKGROUND } });
