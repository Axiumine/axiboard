// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { NumberIcon } from '@/components/NumberIcon';
import { useEveryNeeds } from '@/needs/useEveryNeeds';
import { useCapability } from '@/store/connection';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { chrome, colors } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

type Tab = { name: string; label: string; icon: Icon };

/** The tabs of the strip on a computer and on DeX (computer/SideStrip), and the pages the palette goes to, Plans, the Task Manager and Notifications only show when the computer has them. */
export const APP_TABS: readonly Tab[] = [
  { name: 'needs', label: 'Needs you', icon: 'chatbubble-ellipses-outline' },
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

/** The six of the phone's bar. The others are behind the computer's name and the bell on top of each page. */
export const PHONE_TABS: readonly Tab[] = [
  { name: 'needs', label: 'Needs you', icon: 'chatbubble-ellipses-outline' },
  { name: 'projects', label: 'Projects', icon: 'briefcase-outline' },
  { name: 'index', label: 'Terminals', icon: 'terminal-outline' },
  { name: 'roster', label: 'Agents', icon: 'hardware-chip-outline' },
  { name: 'opened', label: 'Files', icon: 'documents-outline' },
  { name: 'settings', label: 'Settings', icon: 'settings-outline' },
];

/** The item of the bar a tab is under: the plans are in Files. */
const barName = (tab: string): string => (tab === 'plans' ? 'opened' : tab);

/** The number in each icon, and how many wait for the user. */
function useBarNumbers(): { numbers: ReturnType<typeof useTabNumbers>; waiting: number } {
  const numbers = useTabNumbers();
  const hasAgents = useCapability('get-agents');
  const agents = useAgentRead('get-agent-profiles', hasAgents ? [] : null).data;
  const active = agents?.filter((agent) => agent.status === 'active').length;
  const waiting = useEveryNeeds().needs.length;
  return { numbers: { ...numbers, needs: undefined, roster: active === undefined ? undefined : String(active) }, waiting };
}

/** The phone's tab bar. `selected` are the tabs on screen (two on a Surface Duo open across both screens). */
export function AppTabBar({ selected, onTab, bottomInset, style }: { selected: readonly string[]; onTab: (name: string) => void; bottomInset: number; style?: StyleProp<ViewStyle> }) {
  const hasAgents = useCapability('get-agents');
  const { numbers, waiting } = useBarNumbers();
  const tabs = PHONE_TABS.filter((tab) => tab.name !== 'roster' || hasAgents);
  const lit = selected.map(barName);
  return (
    <View style={[styles.bar, { paddingBottom: bottomInset }, style]} accessibilityRole="tablist">
      {tabs.map(({ name, label, icon }) => {
        const on = lit.includes(name);
        const color = on ? chrome.tabBar.active : chrome.tabBar.inactive;
        const badge = name === 'needs' && waiting ? String(waiting) : null;
        return (
          <Pressable key={name} style={styles.item} onPress={() => onTab(name)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}>
            <NumberIcon name={icon} size={22} color={color} lit={on} litColor={chrome.tabBar.number} text={numbers[name]} />
            {badge ? (
              <Text style={styles.badge} aria-hidden>
                {badge}
              </Text>
            ) : null}
            <Text style={[styles.label, { color }]} numberOfLines={1} maxFontSizeMultiplier={1.3} adjustsFontSizeToFit>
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
  item: { flex: 1, alignItems: 'center', minHeight: 48, paddingTop: 8, paddingBottom: 6, gap: 2, minWidth: 0 },
  label: { fontSize: 12 },
  badge: { position: 'absolute', top: 2, left: '55%', minWidth: 18, paddingHorizontal: 4, borderRadius: 6, overflow: 'hidden', textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.background, backgroundColor: colors.attention },
});
