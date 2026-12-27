// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';
import type { Direction, Items } from '@axiboard/shared/overview/edit';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import { titleOf } from '@axiboard/shared/overview/edit-words';
import { COLUMNS, minOf } from '@axiboard/shared/overview/layout';
import type { Placed } from '@axiboard/shared/overview/types';
import { Choice, Heading, Tool } from './controls';

/** The widths to choose from, in columns. */
const WIDTHS = [4, 6, 8, COLUMNS];

/** Those the widget can have, with the one it has now, whatever it is. */
const widthsFor = ({ id, w }: Placed): number[] => [...new Set([...WIDTHS.filter((width) => width >= minOf(id).w), w])].sort((a, b) => a - b);

const GRID_MOVES: readonly (readonly [Direction, string])[] = [
  ['left', 'Move left'],
  ['right', 'Move right'],
  ['up', 'Move up'],
  ['down', 'Move down'],
];

type MovesProps = { item: Placed; items: Items; store: EditStore; isGrid: boolean };

/** The place of a widget, for who does not drag it. */
function Moves({ item: { id }, items, store, isGrid }: MovesProps) {
  if (isGrid)
    return (
      <View style={styles.line}>
        {GRID_MOVES.map(([to, label]) => (
          <Tool key={to} label={label} onPress={() => store.nudge(id, to)} />
        ))}
      </View>
    );
  const at = items.findIndex((item) => item.id === id);
  const end = items.length - 1;
  return (
    <View style={styles.line}>
      <Tool label="Move up" icon="arrow-up" isOff={at <= 0} onPress={() => store.order(id, at - 1)} />
      <Tool label="Move down" icon="arrow-down" isOff={at >= end} onPress={() => store.order(id, at + 1)} />
      <Tool label="To the top" isOff={at <= 0} onPress={() => store.order(id, 0)} />
      <Tool label="To the end" isOff={at >= end} onPress={() => store.order(id, end)} />
    </View>
  );
}

function Size({ item, store }: Pick<MovesProps, 'item' | 'store'>) {
  const { id, w, h } = item;
  return (
    <>
      <View style={styles.part} role="radiogroup" aria-label="Width">
        <Heading>Width, in columns of {COLUMNS}</Heading>
        <View style={styles.line}>
          {widthsFor(item).map((width) => (
            <Choice key={width} label={String(width)} name={`${width} columns`} isOn={width === w} onPress={() => store.setSize(id, width, h)} />
          ))}
        </View>
      </View>
      <View style={styles.part}>
        <Heading>Height, in rows</Heading>
        <View style={styles.line}>
          <Tool label="One row less" icon="remove" iconOnly isOff={h <= minOf(id).h} onPress={() => store.setSize(id, w, h - 1)} />
          <Text style={styles.height}>{h}</Text>
          <Tool label="One row more" icon="add" iconOnly onPress={() => store.setSize(id, w, h + 1)} />
        </View>
      </View>
    </>
  );
}

type SizeSheetProps = {
  store: EditStore;
  items: Items;
  /** The widget it is for; null when it is closed. */
  id: string | null;
  isGrid: boolean;
  onClose: () => void;
};

/** The size of a widget, and its place: with buttons, where the corner or a drag would do in the grid. */
export function SizeSheet({ store, items, id, isGrid, onClose }: SizeSheetProps) {
  const item = items.find((one) => one.id === id);
  // The one it was for stays drawn while the sheet closes.
  const [last, setLast] = useState(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  return (
    <Sheet visible={item !== undefined} title={shown && titleOf(shown.id)} closeLabel="Close" onClose={onClose}>
      {shown ? (
        <View style={styles.content}>
          <Size item={shown} store={store} />
          <View style={styles.part}>
            <Heading>Place</Heading>
            <Moves item={shown} items={items} store={store} isGrid={isGrid} />
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, gap: spacing.lg },
  part: { gap: spacing.sm },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  height: { color: colors.text, fontSize: 17, fontWeight: '600', minWidth: 40, textAlign: 'center' },
});
