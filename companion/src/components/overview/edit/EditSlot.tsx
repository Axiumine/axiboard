// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { INERT, WIDGET_ROLE, widgetNode } from '@/overview/edit/computer';
import { widgetGesture, type GridDrag, type Held } from '@/overview/edit/drag';
import { CARD_PADDING } from '@/overview/fit';
import type { CardFrame } from '@/overview/frames';
import type { Sight } from '@/overview/on-screen';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { Direction } from '@axiboard/shared/overview/edit';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import { placeText, sizeText, titleOf } from '@axiboard/shared/overview/edit-words';
import { isWidgetId } from '@axiboard/shared/overview/layout';
import type { Placed } from '@axiboard/shared/overview/types';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { Widget, type RunOf } from '../Widget';
import { TOUCH } from './controls';

// A widget in the grid of an Overview that is composed: the card it is, of which nothing acts, dragged by itself or by its
// corner. A tap opens its size and its place.

/** What the widgets show: the project, its sources and the time. */
export type Shown = { project: Project; sources: WidgetInput['sources']; now: number; sight: Sight };

type EditSlotProps = Shown & {
  isOnScreen: boolean;
  item: Placed;
  frame: CardFrame;
  how: Held['how'] | null;
  /** It was just added. */
  isNew: boolean;
  drag: GridDrag;
  store: EditStore;
  onPick: (id: string) => void;
};

const STEPS: ReadonlyMap<string, Direction> = new Map([
  ['left', 'left'],
  ['right', 'right'],
  ['up', 'up'],
  ['down', 'down'],
]);
const SIZES: ReadonlyMap<string, { w: number; h: number }> = new Map([
  ['wider', { w: 1, h: 0 }],
  ['narrower', { w: -1, h: 0 }],
  ['taller', { w: 0, h: 1 }],
  ['shorter', { w: 0, h: -1 }],
]);

/** What a screen reader does in place of a drag. */
const ACTIONS = [
  { name: 'activate', label: 'Change its size or its place' },
  { name: 'left', label: 'Move left' },
  { name: 'right', label: 'Move right' },
  { name: 'up', label: 'Move up' },
  { name: 'down', label: 'Move down' },
  { name: 'wider', label: 'Make wider' },
  { name: 'narrower', label: 'Make narrower' },
  { name: 'taller', label: 'Make taller' },
  { name: 'shorter', label: 'Make shorter' },
  { name: 'remove', label: 'Remove' },
];

function act(name: string, { id, w, h }: Placed, store: EditStore, onPick: (id: string) => void): void {
  const to = STEPS.get(name);
  const by = SIZES.get(name);
  if (to) store.nudge(id, to);
  else if (by) store.resize(id, w + by.w, h + by.h);
  else if (name === 'remove') store.remove(id);
  else onPick(id);
}

const doNothing: RunOf = () => Promise.resolve(false);

/** One of a newer version of Axiboard: it stays in the layout, and can be moved and taken away. */
const Unknown = ({ id }: { id: string }) => (
  <View style={styles.unknown}>
    <Text style={styles.unknownTitle} numberOfLines={1}>
      {id}
    </Text>
    <Text style={styles.unknownText}>This version of Axiboard does not have this widget.</Text>
  </View>
);

function EditSlotView({ item, frame, how, isNew, drag, store, onPick, ...shown }: EditSlotProps) {
  const { id } = item;
  const { h, left, top, width, height } = frame;
  const title = titleOf(id);
  const gesture = useMemo(() => widgetGesture(id, drag, onPick), [id, drag, onPick]);
  const inside = useMemo<CardFrame>(() => ({ id, h, grows: false, left: 0, top: 0, width, height }), [id, h, width, height]);
  const lifted = how === 'move' ? { transform: drag.shift.getTranslateTransform() } : null;
  return (
    <Animated.View nativeID={widgetNode(id)} style={[styles.slot, { left, top, width, height }, how && styles.held, lifted]}>
      <GestureDetector gesture={gesture} touchAction="pan-y">
        <View
          collapsable={false}
          style={styles.fill}
          accessible
          tabIndex={0}
          {...WIDGET_ROLE}
          accessibilityLabel={`${title}, ${placeText(item)}, ${sizeText(item)}`}
          accessibilityHint="Press and hold to move it, or by its corner to resize it"
          accessibilityActions={ACTIONS}
          onAccessibilityAction={({ nativeEvent: { actionName } }: AccessibilityActionEvent) => act(actionName, item, store, onPick)}
        >
          <View style={styles.fill} pointerEvents="none" {...INERT}>
            {isWidgetId(id) ? <Widget {...shown} id={id} frame={inside} run={doNothing} /> : <Unknown id={id} />}
          </View>
          <View style={styles.cover} pointerEvents="none" />
          <View style={[styles.edge, (how || isNew) && styles.edgeOn]} pointerEvents="none">
            <View style={styles.corner} />
          </View>
        </View>
      </GestureDetector>
      <Pressable onPress={() => store.remove(id)} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove ${title}`}>
        {({ pressed }) => (
          <View style={[styles.removeShape, pressed && styles.pressed]}>
            <Ionicons name="close" size={18} color={colors.text} />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

export const EditSlot = memo(EditSlotView);

const RADIUS = 10;

const styles = StyleSheet.create({
  slot: { position: 'absolute' },
  fill: { flex: 1 },
  held: { zIndex: 10, elevation: 8, opacity: 0.94, borderRadius: RADIUS, boxShadow: '0 6px 20px rgba(0,0,0,0.45)' },
  // Over “Open” at the end of the title, which does nothing here and would come out from under the cross.
  cover: { position: 'absolute', top: 1, right: 1, width: 58, height: 44, borderTopRightRadius: RADIUS, backgroundColor: colors.surface },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: RADIUS, borderWidth: 1, borderColor: colors.border },
  edgeOn: { borderColor: colors.accent },
  corner: { position: 'absolute', right: 6, bottom: 6, width: 14, height: 14, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 5, borderColor: colors.accent },
  remove: { position: 'absolute', top: 1, right: 1, width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  removeShape: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  pressed: { opacity: 0.6 },
  unknown: { flex: 1, padding: CARD_PADDING, gap: spacing.xs, borderRadius: RADIUS, backgroundColor: colors.raised, overflow: 'hidden' },
  unknownTitle: { color: colors.text, fontSize: 14, fontWeight: '600', paddingRight: TOUCH },
  unknownText: { color: colors.textDim, fontSize: 13 },
});
