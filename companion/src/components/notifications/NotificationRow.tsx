// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { aboutText, actionsFor, countText, kindLabel, type NotificationAction, type NotificationKind, type UserNotification } from '@axiboard/shared/notifications-model';
import { filesText } from '@axiboard/shared/send-model';

import { NumberIcon } from '@/components/NumberIcon';
import { relativeTime } from '@/sessions/model';
import { colors, spacing } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

const KIND_ICONS: Record<NotificationKind, Icon> = {
  attention: 'alert-circle-outline',
  finished: 'checkmark-circle-outline',
  agent: 'notifications-outline',
  message: 'chatbox-outline',
  sent: 'paper-plane-outline',
};
export const ACTION_ICONS: Record<NotificationAction['to'], Icon> = {
  read: 'mail-open-outline',
  unread: 'mail-unread-outline',
  archived: 'archive-outline',
  deleted: 'trash-outline',
};

/**
 * One notification, as the desktop lists it: its icon, with how many times it
 * was raised in it, what it says, when and from where. A tap opens its session, or what another device sent;
 * the buttons at its right are what its box offers.
 */
export function NotificationRow({ item, now, onOpen, onAction }: { item: UserNotification; now: number; onOpen: (item: UserNotification) => void; onAction: (action: NotificationAction, id: number) => void }) {
  const unread = item.box === 'unread';
  const about = aboutText(item) || filesText(item.files ?? []);
  const when = relativeTime(new Date(item.lastAt).toISOString(), now);
  const times = countText(item.count);
  const color = !unread ? colors.textFaint : item.kind === 'attention' ? colors.attention : colors.accent;
  return (
    <View style={styles.row}>
      <Pressable style={({ pressed }) => [styles.open, pressed && styles.pressed]} onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={[kindLabel(item.kind), times ? `${item.count} times` : '', item.title, item.body, about, when].filter(Boolean).join(', ')}>
        <NumberIcon name={KIND_ICONS[item.kind]} size={24} color={color} lit litColor={color} text={times || undefined} />
        <View style={styles.words}>
          <Text style={[styles.title, unread && styles.unread]} numberOfLines={2}>
            {item.title}
          </Text>
          {item.body ? (
            <Text style={styles.body} numberOfLines={4}>
              {item.body}
            </Text>
          ) : null}
          <Text style={styles.meta} numberOfLines={1}>
            {[when, about].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Pressable>
      {actionsFor(item.box).one.map((action) => (
        <Pressable key={action.to} style={({ pressed }) => [styles.action, pressed && styles.pressed]} hitSlop={4} onPress={() => onAction(action, item.id)} accessibilityRole="button" accessibilityLabel={`${action.label}: ${item.title}`}>
          <Ionicons name={ACTION_ICONS[action.to]} size={19} color={colors.textDim} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.md },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.textDim, fontSize: 15 },
  unread: { color: colors.text, fontWeight: '600' },
  body: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  meta: { color: colors.textFaint, fontSize: 12 },
  action: { width: 38, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { opacity: 0.6 },
});
