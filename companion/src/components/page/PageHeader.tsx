// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is on top of the six pages of the phone's bar: the page's name with its own buttons, search and commands, and the
// notifications; then the thin line of the computer in use (ComputerLine).
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WholeSidebarButton } from '@/computer/ListHead';
import { useHasNotifications, useNotificationCounts } from '@/notifications/queries';
import { showPalette } from '@/palette/store';
import { useGlobalSettings } from '@/settings/queries';
import { chrome, colors, spacing } from '@/theme';
import { unreadText } from '@axiboard/shared/notifications-model';
import { ComputerLine } from './ComputerLine';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** An icon button of the header, 44 points across. */
export function PageButton({ icon, label, onPress, disabled, badge }: { icon: Icon; label: string; onPress: () => void; disabled?: boolean; badge?: string | undefined }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, (pressed || disabled) && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}>
      <Ionicons name={icon} size={22} color={chrome.header.text} />
      {badge ? (
        <Text style={styles.badge} aria-hidden>
          {badge}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Bell() {
  const has = useHasNotifications();
  const unread = useNotificationCounts()?.unread;
  const numberShown = useGlobalSettings().data?.values.notificationsNumber !== false;
  if (!has) return null;
  const badge = numberShown && unread ? unreadText(unread) : undefined;
  return <PageButton icon="notifications-outline" label={badge ? `Notifications, ${badge} unread` : 'Notifications'} badge={badge} onPress={() => router.push('/notifications')} />;
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top + spacing.xs }]}>
      <View style={styles.bar}>
        {/* Smaller rather than cut: a narrow sidebar's header can have five buttons. */}
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.4} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header">
          {title}
        </Text>
        {children}
        <PageButton icon="search" label="Search and commands" onPress={showPalette} />
        <Bell />
        <WholeSidebarButton />
      </View>
      <ComputerLine style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: chrome.header.background },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingStart: spacing.lg, paddingEnd: spacing.sm },
  // The room the buttons leave under the title: the line goes up into it.
  line: { marginTop: -8, paddingBottom: spacing.xs },
  title: { flex: 1, minWidth: 0, color: chrome.header.text, fontSize: 28, lineHeight: 32, fontWeight: '700', includeFontPadding: false },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 16, paddingHorizontal: 3, borderRadius: 6, overflow: 'hidden', textAlign: 'center', fontSize: 12, fontWeight: '700', color: chrome.button.text, backgroundColor: colors.accent },
  pressed: { opacity: 0.5 },
});
