// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppTabBar } from '@/components/AppTabBar';
import { HeaderButton, headerEdgeOptions } from '@/components/HeaderButton';
import { SendHeaderButton } from '@/components/notifications/NotificationDialogs';
import { SideTabs } from '@/computer/SideTabs';
import { DuoTabs } from '@/layout/DuoTabs';
import { useTwoPanes } from '@/layout/hinge';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors } from '@/theme';
import { openWindow, useCanOpenWindows } from '@/windows/open';
import type { WindowSpec } from '@/windows/window-spec';

/** The header button that opens Stats, the Task Manager or Notifications in a window of its own, as the desktop's tooltip does. */
const PopOut = ({ spec, label }: { spec: WindowSpec; label: string }) => <HeaderButton icon="open-outline" accessibilityLabel={`Open ${label} in a window`} onPress={() => openWindow(spec)} />;
const popOut = (spec: WindowSpec, label: string) => ({ headerRight: () => <PopOut spec={spec} label={label} /> });

// The app opens on Sessions, though Projects comes first in the bar, as on the desktop.
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The tabs of the desktop's sidebar strip: Projects, Sessions, Plans, Files,
 * Stats, the Task Manager, Notifications and Settings (AppTabBar). On a Surface Duo, and in a wide
 * window (DeX, a tablet) beside the sidebar, side by side: see DuoTabs. On a
 * computer as the desktop has them: see SideTabs.
 */
export default function TabsLayout() {
  const twoPanes = useTwoPanes();
  const TabsNavigator = (ON_COMPUTER ? SideTabs : twoPanes ? DuoTabs : Tabs) as typeof Tabs;
  const canPopOut = useCanOpenWindows();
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
      <TabsNavigator.Screen name="projects" options={{ title: 'Projects' }} />
      <TabsNavigator.Screen name="index" options={{ title: 'Sessions' }} />
      <TabsNavigator.Screen name="plans" options={{ title: 'Plans' }} />
      <TabsNavigator.Screen name="opened" options={{ title: 'Files' }} />
      <TabsNavigator.Screen name="stats" options={{ title: 'Stats', ...(canPopOut ? popOut({ kind: 'stats' }, 'Stats') : {}) }} />
      <TabsNavigator.Screen name="processes" options={{ title: 'Task Manager', ...(canPopOut ? popOut({ kind: 'processes' }, 'the Task Manager') : {}) }} />
      <TabsNavigator.Screen
        name="notifications"
        options={{
          title: 'Notifications',
          // As on the desktop: Send, then the button of its window.
          headerRight: () => (
            <View style={styles.buttons}>
              <SendHeaderButton />
              {canPopOut ? <PopOut spec={{ kind: 'notifications' }} label="Notifications" /> : null}
            </View>
          ),
        }}
      />
      <TabsNavigator.Screen name="settings" options={{ title: 'Settings' }} />
    </TabsNavigator>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
