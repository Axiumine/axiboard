// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Tabs, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppTabBar } from '@/components/AppTabBar';
import { HeaderButton, headerEdgeOptions } from '@/components/HeaderButton';
import { SendHeaderButton } from '@/components/notifications/NotificationDialogs';
import { SideTabs } from '@/computer/SideTabs';
import { DuoTabs } from '@/layout/DuoTabs';
import { useTwoPanes } from '@/layout/hinge';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors } from '@/theme';
import { openWindow, useBesideSidebar, useCanOpenWindows } from '@/windows/open';
import type { WindowSpec } from '@/windows/window-spec';

/** The header button that opens Stats, the Task Manager or Notifications in a window of its own, as the desktop's tooltip does. */
const PopOut = ({ spec, label }: { spec: WindowSpec; label: string }) => <HeaderButton icon="open-outline" accessibilityLabel={`Open ${label} in a window`} onPress={() => openWindow(spec)} />;
const popOut = (spec: WindowSpec, label: string) => ({ headerRight: () => <PopOut spec={spec} label={label} /> });

// A phone opens on Needs you, the first of its bar; a computer goes on from the Terminals to its last list (SideTabs).
export const unstable_settings = { initialRouteName: ON_COMPUTER ? 'index' : 'needs' };

/** The app starts at `/`, which is the Terminals: a phone goes on to Needs you, once. */
let started = false;
function useStartOnNeeds(windows: boolean): void {
  const path = usePathname();
  useEffect(() => {
    if (started) return;
    started = true;
    if (!ON_COMPUTER && !windows && path === '/') router.navigate('/needs' as Href);
  }, [path, windows]);
}

/** A page with no place in the bar leads back from its own header. */
const back = () => <HeaderButton icon="chevron-back" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/needs' as Href))} />;

/**
 * The tabs. On a phone the bar has six (AppTabBar): Needs you, Projects, Terminals, Agents, Files and Settings; the
 * plans are in Files, the Task Manager and Stats under each page's title with their figures (HeaderFigures), the notifications behind the bell. On a
 * Surface Duo, and in a wide window (DeX, a tablet) beside the sidebar, side by side: see DuoTabs. On a
 * computer as the desktop has them: see SideTabs.
 */
export default function TabsLayout() {
  const twoPanes = useTwoPanes();
  const TabsNavigator = (ON_COMPUTER ? SideTabs : twoPanes ? DuoTabs : Tabs) as typeof Tabs;
  const canPopOut = useCanOpenWindows();
  const beside = useBesideSidebar();
  useStartOnNeeds(beside);
  // The six of the phone's bar have a header of their own (PageHeader).
  const own = ON_COMPUTER ? {} : { headerShown: false };
  const aside = ON_COMPUTER || beside ? {} : { headerLeft: back };
  return (
    <TabsNavigator
      tabBar={({ state, navigateToTab, insets }) => (
        <AppTabBar
          selected={[state.routes[state.index].name]}
          onTab={(name) => {
            const route = state.routes.find((r) => r.name === name);
            if (route) navigateToTab(route.key);
          }}
          bottomInset={insets.bottom}
        />
      )}
      screenOptions={{
        headerStyle: { backgroundColor: chrome.header.background, ...(ON_COMPUTER ? { borderBottomColor: colors.border } : {}) },
        headerTintColor: chrome.header.text,
        headerTitleStyle: { color: chrome.header.text },
        ...headerEdgeOptions,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <TabsNavigator.Screen name="needs" options={{ title: 'Needs you', ...own }} />
      <TabsNavigator.Screen name="projects" options={{ title: 'Projects', ...own }} />
      <TabsNavigator.Screen name="index" options={{ title: 'Terminals', headerShown: false }} />
      <TabsNavigator.Screen name="roster" options={{ title: 'Agents', ...own }} />
      <TabsNavigator.Screen name="plans" options={{ title: 'Plans', ...own }} />
      <TabsNavigator.Screen name="opened" options={{ title: 'Files', ...own }} />
      <TabsNavigator.Screen name="stats" options={{ title: 'Stats', ...aside, ...(canPopOut ? popOut({ kind: 'stats' }, 'Stats') : {}) }} />
      <TabsNavigator.Screen name="processes" options={{ title: 'Task Manager', ...aside, ...(canPopOut ? popOut({ kind: 'processes' }, 'the Task Manager') : {}) }} />
      <TabsNavigator.Screen
        name="notifications"
        options={{
          title: 'Notifications',
          ...aside,
          // As on the desktop: Send, then the button of its window.
          headerRight: () => (
            <View style={styles.buttons}>
              <SendHeaderButton />
              {canPopOut ? <PopOut spec={{ kind: 'notifications' }} label="Notifications" /> : null}
            </View>
          ),
        }}
      />
      {/* On a computer the page of the Settings names itself, beside its index. */}
      <TabsNavigator.Screen name="settings" options={{ title: 'Settings', ...own, ...(ON_COMPUTER ? { headerShown: false } : {}) }} />
    </TabsNavigator>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
