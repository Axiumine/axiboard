// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, StyleSheet, View, type FlatListProps, type LayoutChangeEvent, type RefreshControlProps } from 'react-native';

import { CARD_GAP } from '@/sessions/overview-layout';
import { sharedLength } from '@/sessions/overview-view';
import type { Card } from '@/sessions/view';
import { spacing } from '@/theme';

/** A group: its heading, its cards, and what comes after them. */
export type CardColumn = { key: string; header: ReactNode; cards: readonly Card[]; footer: ReactNode };

const VIEWABILITY = { itemVisiblePercentThreshold: 10 };
type OnViewable<T> = NonNullable<FlatListProps<T>['onViewableItemsChanged']>;

/** The cards in sight: those in sight in their column, of the columns in sight. */
function createSight(tell: (ids: ReadonlySet<string>) => void) {
  const columns = new Set<string>();
  const cards = new Map<string, readonly string[]>();
  const say = () => tell(new Set([...columns].flatMap((key) => cards.get(key) ?? [])));
  return {
    columns: (keys: readonly string[]) => {
      columns.clear();
      for (const key of keys) columns.add(key);
      say();
    },
    cards: (key: string, ids: readonly string[]) => {
      cards.set(key, ids);
      say();
    },
  };
}

type Sight = ReturnType<typeof createSight>;
type CardsProps = { cardHeight: number; fit: boolean; renderCard: (card: Card, height: number) => ReactElement; refreshControl: ReactElement<RefreshControlProps> };

function Column({ column, width, sight, cardHeight, fit, renderCard, refreshControl }: CardsProps & { column: CardColumn; width: number; sight: Sight }) {
  const [room, setRoom] = useState(0);
  // One function for the list's life: React Native refuses a new one later.
  const [onViewable] = useState(
    (): OnViewable<Card> =>
      ({ viewableItems }) =>
        sight.cards(
          column.key,
          viewableItems.map(({ item }) => (item as Card).id),
        ),
  );
  const height = fit && room > 0 ? sharedLength(room, column.cards.length, 'down') : cardHeight;
  return (
    <View style={[styles.column, { width }]}>
      {column.header}
      <FlatList
        data={column.cards}
        keyExtractor={(card) => card.id}
        renderItem={({ item }) => renderCard(item, height)}
        extraData={renderCard}
        onLayout={({ nativeEvent }: LayoutChangeEvent) => setRoom(nativeEvent.layout.height)}
        contentContainerStyle={styles.cards}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
        ListFooterComponent={<>{column.footer}</>}
      />
    </View>
  );
}

/** The groups side by side, each a carousel that goes down; the page goes across when they do not fit. */
export function OverviewColumns({ columns, width, onInView, ...cards }: CardsProps & { columns: readonly CardColumn[]; width: number; /** Told of the cards in sight; the same function at each render. */ onInView: (ids: ReadonlySet<string>) => void }) {
  const [sight] = useState(() => createSight(onInView));
  const [onViewable] = useState(
    (): OnViewable<CardColumn> =>
      ({ viewableItems }) =>
        sight.columns(viewableItems.map(({ item }) => (item as CardColumn).key)),
  );
  return (
    <FlatList
      horizontal
      style={styles.page}
      data={columns}
      keyExtractor={({ key }) => key}
      renderItem={({ item }) => <Column column={item} width={width} sight={sight} {...cards} />}
      extraData={cards}
      contentContainerStyle={styles.columns}
      onViewableItemsChanged={onViewable}
      viewabilityConfig={VIEWABILITY}
      keyboardShouldPersistTaps="handled"
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  columns: { paddingHorizontal: spacing.lg, gap: CARD_GAP },
  column: { height: '100%' },
  cards: { gap: CARD_GAP, paddingBottom: CARD_GAP },
});
