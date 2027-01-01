// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is on top of the six pages of the phone's bar: the page's name with its own buttons, search and commands, and the
// notifications; then a thin line with the computer in use (a tap opens its sheet) and its figures.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHasNotifications, useNotificationCounts } from '@/notifications/queries';
import { showPalette } from '@/palette/store';
import { useGlobalSettings } from '@/settings/queries';
import { useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { unreadText } from '@axiboard/shared/notifications-model';
import { ComputerSheet } from './ComputerSheet';
import { HeaderFigures } from './HeaderFigures';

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

/** The computer's name and whether it is connected. */
function ComputerName() {
  const desktop = useConnection((s) => s.desktop);
  const online = useConnection((s) => s.status.state === 'online');
  const [open, setOpen] = useState(false);
  if (!desktop) return null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={{ bottom: 12 }}
        style={({ pressed }) => [styles.computer, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Computer: ${desktop.name}, ${online ? 'connected' : 'not connected'}`}
        accessibilityHint="Task Manager, Stats and the other computers"
      >
        <View style={[styles.dot, { backgroundColor: online ? colors.running : colors.danger }]} />
        <Text style={styles.name} numberOfLines={1}>
          {online ? desktop.name : `${desktop.name} · not connected`}
        </Text>
        <Ionicons name="chevron-down" size={13} color={colors.textDim} />
      </Pressable>
      <ComputerSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top + spacing.xs }]}>
      <View style={styles.bar}>
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.4} accessibilityRole="header">
          {title}
        </Text>
        {children}
        <PageButton icon="search" label="Search and commands" onPress={showPalette} />
        <Bell />
      </View>
      <View style={styles.line}>
        <ComputerName />
        <HeaderFigures />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: chrome.header.background },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingStart: spacing.lg, paddingEnd: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 32, gap: 10, marginTop: -4, paddingHorizontal: spacing.lg },
  title: { flex: 1, minWidth: 0, color: chrome.header.text, fontSize: 28, fontWeight: '700' },
  computer: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, minHeight: 32, gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 16, paddingHorizontal: 3, borderRadius: 6, overflow: 'hidden', textAlign: 'center', fontSize: 12, fontWeight: '700', color: chrome.button.text, backgroundColor: colors.accent },
  pressed: { opacity: 0.5 },
});
