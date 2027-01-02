// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { chrome } from '@/theme';
import { useRevealActive } from './useRevealActive';

const FADE = 28;
// The pop-out button is a small icon: its target grows up, down and into the tab's edge, but never over the word, or a
// tap on a short one ("Git") would open a window.
const POP_OUT_SLOP = { top: 16, bottom: 16, left: 2, right: 14 };

/**
 * A page's tabs (the project page's, Settings'): a row that scrolls sideways when it does not fit,
 * with a fade on the right edge saying so. The active tab is scrolled into
 * view when it is selected or restored. `meta` is a short note after a
 * label (the plan's `3/7`), `dots` a state dot after it (what the Session
 * tab's session is doing). `tabs` leaves some out (Session until one is open).
 * With `onPopOut`, the tabs it takes (`popOut`) have the desktop's button
 * that opens them in a window of their own.
 */
export function TabBar<K extends string>({ tabs, active, onChange, meta, dots, onPopOut, popOut }: { tabs: readonly { key: K; label: string }[]; active: K; onChange: (tab: K) => void; meta?: Partial<Record<K, string>>; dots?: Partial<Record<K, string>>; onPopOut?: (tab: K) => void; popOut?: readonly K[] }) {
  const { more, onBarLayout, onTabLayout, scroll } = useRevealActive(active, FADE);

  return (
    <View style={styles.bar} onLayout={onBarLayout} accessibilityRole="tablist">
      <ScrollView {...scroll}>
        {tabs.map(({ key, label }) => {
          const selected = key === active;
          return (
            <Pressable key={key} onPress={() => onChange(key)} onLayout={onTabLayout(key)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={meta?.[key] ? `${label}, ${meta[key]}` : label}>
              <Text style={[styles.label, selected && styles.labelActive]}>{label}</Text>
              {meta?.[key] ? <Text style={styles.meta}>{meta[key]}</Text> : null}
              {dots?.[key] ? <View style={[styles.dot, { backgroundColor: dots[key] }]} /> : null}
              {onPopOut && popOut?.includes(key) ? (
                <Pressable onPress={() => onPopOut(key)} hitSlop={POP_OUT_SLOP} accessibilityRole="button" accessibilityLabel={`Open ${label} in a window`}>
                  <Ionicons name="open-outline" size={13} color={chrome.pageTabs.meta} />
                </Pressable>
              ) : null}
              {selected ? <View style={styles.underline} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      {more ? (
        <View style={styles.fade} pointerEvents="none">
          <Svg width={FADE} height="100%">
            <Defs>
              <LinearGradient id="tab-fade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={chrome.pageTabs.background} stopOpacity={0} />
                <Stop offset="1" stopColor={chrome.pageTabs.background} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#tab-fade)" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 46, backgroundColor: chrome.pageTabs.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: chrome.pageTabs.border },
  tab: { height: 46, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { color: chrome.pageTabs.inactive, fontSize: 15, fontWeight: '600' },
  labelActive: { color: chrome.pageTabs.active },
  meta: { color: chrome.pageTabs.meta, fontSize: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  underline: { position: 'absolute', left: 10, right: 10, bottom: 0, height: 2, borderRadius: 1, backgroundColor: chrome.pageTabs.underline },
  fade: { position: 'absolute', top: 0, right: 0, bottom: 0, width: FADE },
});
