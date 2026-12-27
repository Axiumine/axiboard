// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { NumberIcon } from '@/components/NumberIcon';
import { useCapability } from '@/store/connection';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { chrome } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

/** The tabs, in the desktop sidebar strip's order. Plans, the Task Manager and Notifications only show when the computer has them. */
export const APP_TABS: readonly { name: string; label: string; icon: Icon }[] = [
  { name: 'projects', label: 'Projects', icon: 'briefcase-outline' },
  { name: 'index', label: 'Sessions', icon: 'terminal-outline' },
  { name: 'plans', label: 'Plans', icon: 'list-outline' },
  { name: 'opened', label: 'Files', icon: 'document-text-outline' },
  { name: 'stats', label: 'Stats', icon: 'bar-chart-outline' },
  { name: 'processes', label: 'Task Manager', icon: 'hardware-chip-outline' },
  { name: 'notifications', label: 'Notifications', icon: 'notifications-outline' },
  { name: 'settings', label: 'Settings', icon: 'settings-outline' },
];

/** The tabs the computer in use has. */
export function useAppTabs() {
  const taskManager = useCapability('get-process-usage');
  const plans = useCapability('get-plans');
  const notifications = useCapability('get-notifications');
  const has: Record<string, boolean> = { processes: taskManager, plans, notifications };
  return APP_TABS.filter((tab) => has[tab.name] ?? true);
}

/**
 * The tab bar, as the desktop's sidebar strip: Projects, Sessions, Plans,
 * Files, Stats, the Task Manager, Notifications and Settings. `selected` are the tabs on screen (two on a
 * Surface Duo open across both screens: Projects, and the one on the right).
 * Each icon has its number in its lower part, as there.
 */
export function AppTabBar({ selected, onTab, bottomInset, style }: { selected: readonly string[]; onTab: (name: string) => void; bottomInset: number; style?: StyleProp<ViewStyle> }) {
  const tabs = useAppTabs();
  const numbers = useTabNumbers();
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset }, style]} accessibilityRole="tablist">
      {tabs.map(({ name, label, icon }) => {
        const on = selected.includes(name);
        const color = on ? chrome.tabBar.active : chrome.tabBar.inactive;
        return (
          <Pressable key={name} style={styles.item} onPress={() => onTab(name)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
            <NumberIcon name={icon} size={22} color={color} lit={on} litColor={chrome.tabBar.number} text={numbers[name]} />
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: chrome.tabBar.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: chrome.tabBar.border },
  item: { flex: 1, alignItems: 'center', paddingTop: 8, paddingBottom: 6, gap: 2, minWidth: 0 },
  label: { fontSize: 11 },
});
