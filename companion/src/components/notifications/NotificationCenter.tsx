// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { BOXES, actionsFor, deleteAllQuestion, type NotificationAction, type NotificationBox, type UserNotification } from '@axiboard/shared/notifications-model';

import { usePullRefresh } from '@/components/PullRefresh';
import { TabBar } from '@/components/TabBar';
import { actOnAll, actOnOne, openNotification, useNotificationCounts, useNotifications } from '@/notifications/queries';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

import { NotificationRow } from './NotificationRow';
import { OpenQuestions } from './OpenQuestions';
import { SwipeRow } from './SwipeRow';

const MINUTE_MS = 60_000;

/** The time, again every minute, for "5m ago" to stay true. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Deleting a whole box asks first, as on the desktop. */
function askOrAct(action: NotificationAction, box: NotificationBox, count: number, upTo: number): void {
  if (action.to !== 'deleted') {
    void actOnAll(action, box, upTo);
    return;
  }
  Alert.alert('Are you sure?', deleteAllQuestion(box, count), [
    { text: 'Cancel', style: 'cancel' },
    {
      text: action.label,
      style: 'destructive',
      onPress: () => {
        void actOnAll(action, box, upTo);
      },
    },
  ]);
}

/**
 * The computer's notification center: what is unread, read and archived, each
 * box with what can be done with one notification and with all of them, by the
 * desktop's own rules (@axiboard/shared/notifications-model). `fitted` is as
 * tall as its list (the bubble of a computer), instead of filling the screen.
 * `onOpened` runs once a tap has opened one.
 */
export function NotificationCenter({ fitted, onOpened }: { fitted?: boolean; onOpened?: () => void }) {
  const [box, setBox] = useState<NotificationBox>('unread');
  const online = useConnection((s) => s.status.state === 'online');
  const counts = useNotificationCounts();
  const list = useNotifications(box);
  const pull = usePullRefresh(() => list.refetch());
  const now = useNow();

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const newest = items[0];
  const open = (item: UserNotification) => {
    openNotification(item);
    onOpened?.();
  };

  let empty: string | null = null;
  if (!online) empty = 'The computer is not connected.';
  else if (list.isError) empty = (list.error as Error).message || 'The computer did not answer.';
  else if (list.data) empty = BOXES.find((one) => one.key === box)?.empty ?? null;

  return (
    <GestureHandlerRootView style={fitted ? styles.fitted : styles.screen}>
      <TabBar tabs={BOXES} active={box} onChange={setBox} meta={counts && { unread: String(counts.unread), read: String(counts.read), archived: String(counts.archived) }} />
      <OpenQuestions now={now} onOpened={onOpened} />
      {newest ? (
        <View style={styles.all}>
          {actionsFor(box).all.map((action) => (
            <Pressable key={action.to} style={({ pressed }) => [styles.allButton, pressed && styles.pressed]} onPress={() => askOrAct(action, box, counts?.[box] ?? items.length, newest.lastAt)} accessibilityRole="button">
              <Text style={[styles.allText, action.to === 'deleted' && styles.danger]}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {online && list.isLoading ? <ActivityIndicator style={styles.loading} color={colors.accent} /> : null}
      <FlatList
        style={fitted ? styles.fittedList : styles.list}
        data={items}
        keyExtractor={(item) => String(item.id)}
        refreshControl={pull}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListEmptyComponent={empty ? <Text style={styles.empty}>{empty}</Text> : undefined}
        renderItem={({ item }) => {
          const row = <NotificationRow item={item} now={now} onOpen={open} onAction={(action, id) => void actOnOne(action, id)} />;
          // With a mouse the buttons of the row are enough, and a drag selects text.
          if (ON_COMPUTER) return row;
          return (
            <SwipeRow box={item.box} onMove={(action) => actOnOne(action, item.id)}>
              {row}
            </SwipeRow>
          );
        }}
      />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  fitted: { flexShrink: 1, minHeight: 0 },
  list: { flex: 1 },
  fittedList: { flexGrow: 0, flexShrink: 1 },
  all: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
  allButton: { paddingHorizontal: spacing.sm, paddingVertical: 10 },
  allText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  danger: { color: colors.danger },
  pressed: { opacity: 0.6 },
  loading: { margin: spacing.xl },
  empty: { color: colors.textFaint, fontSize: 15, textAlign: 'center', paddingHorizontal: spacing.xl, paddingVertical: 40 },
});
