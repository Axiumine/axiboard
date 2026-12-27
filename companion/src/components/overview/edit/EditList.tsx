// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { useSwipeHold } from '@/components/project/SwipeTabs';
import { ReorderHandle, ReorderItem, ReorderProvider } from '@/components/reorder/Reorder';
import { widgetNode } from '@/overview/edit/computer';
import { newViewport, useKeepInSight, type Aim } from '@/overview/edit/sight';
import { GAP } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import type { Items } from '@axiboard/shared/overview/edit';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import { sizeText, titleOf } from '@axiboard/shared/overview/edit-words';
import { isWidgetId } from '@axiboard/shared/overview/layout';
import type { Placed } from '@axiboard/shared/overview/types';
import { Empty, StartRow, TOUCH } from './controls';

// Where there is no room for the grid, the widgets are composed in a list: in the order they are read in, which is the one
// they have in the grid too. A place in it is asked of the grid, and the order shown is the one the grid has after that.

const GROUP = 'overview';

type RowProps = {
  item: Placed;
  ids: string[];
  /** It was just added. */
  isNew: boolean;
  onPick: (id: string) => void;
  onRemove: (id: string) => void;
};

function Row({ item, ids, isNew, onPick, onRemove }: RowProps) {
  const { id } = item;
  const title = titleOf(id);
  const size = sizeText(item);
  return (
    <ReorderItem group={GROUP} id={id} ids={ids} rowKey={id}>
      <View style={[styles.row, isNew && styles.isNew]} nativeID={widgetNode(id)}>
        <ReorderHandle label={title} style={styles.handle} />
        <Pressable onPress={() => onPick(id)} style={({ pressed }) => [styles.text, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${title}, ${size}`} accessibilityHint="Changes its size or its place">
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.size} numberOfLines={1}>
            {isWidgetId(id) ? size : 'This version of Axiboard does not have this widget.'}
          </Text>
        </Pressable>
        <Pressable onPress={() => onRemove(id)} style={({ pressed }) => [styles.remove, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Remove ${title}`}>
          <Ionicons name="close" size={20} color={colors.textDim} />
        </Pressable>
      </View>
    </ReorderItem>
  );
}

type EditListProps = {
  store: EditStore;
  items: Items;
  /** The widget that was just added, if any. */
  added: string | null;
  aim: Aim;
  onPick: (id: string) => void;
};

export function EditList({ store, items, added, aim, onPick }: EditListProps) {
  const [isDragging, setIsDragging] = useState(false);
  useSwipeHold(isDragging);
  const scroll = useRef<ScrollViewInstance>(null);
  const view = useRef(newViewport());
  /** Where the rows start, and how high each is: all are as high. */
  const rows = useRef({ top: 0, height: 0 });
  const ids = useMemo(() => items.map(({ id }) => id), [items]);
  useKeepInSight(scroll, view, aim, (id) => {
    const { top, height } = rows.current;
    const index = ids.indexOf(id);
    return index < 0 ? null : { top: top + index * height, height };
  });
  return (
    <ReorderProvider onOrder={(_group, next, moved) => store.order(moved, next.indexOf(moved))} onDragChange={setIsDragging}>
      <ScrollView
        ref={scroll}
        scrollEnabled={!isDragging}
        onLayout={({
          nativeEvent: {
            layout: { height },
          },
        }) => {
          view.current.height = height;
        }}
        onContentSizeChange={(_width, content) => {
          view.current.content = content;
        }}
        onScroll={({
          nativeEvent: {
            contentOffset: { y: offset },
          },
        }) => {
          view.current.offset = offset;
        }}
        scrollEventThrottle={32}
        contentContainerStyle={styles.content}
      >
        <StartRow store={store} />
        <View
          onLayout={({
            nativeEvent: {
              layout: { y: top, height },
            },
          }) => {
            rows.current = { top, height: ids.length ? height / ids.length : 0 };
          }}
        >
          {items.map((item) => (
            <Row key={item.id} item={item} ids={ids} isNew={added === item.id} onPick={onPick} onRemove={(id) => store.remove(id)} />
          ))}
        </View>
        {items.length ? null : <Empty />}
      </ScrollView>
    </ReorderProvider>
  );
}

const styles = StyleSheet.create({
  content: { padding: GAP, paddingBottom: spacing.xl },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  isNew: { backgroundColor: 'rgba(128,136,255,0.12)' },
  handle: { width: TOUCH, height: 56 },
  text: { flex: 1, minHeight: 56, justifyContent: 'center', paddingHorizontal: spacing.xs },
  title: { color: colors.text, fontSize: 15 },
  size: { color: colors.textDim, fontSize: 12, marginTop: 2 },
  remove: { width: TOUCH, height: 56, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
