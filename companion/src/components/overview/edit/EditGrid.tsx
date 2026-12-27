// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ViewInstance } from 'react-native';

import { useSwipeHold } from '@/components/project/SwipeTabs';
import { useTabScroll } from '@/components/project/useTabScroll';
import type { GridDrag, Held } from '@/overview/edit/drag';
import { newViewport, useKeepInSight, type Aim } from '@/overview/edit/sight';
import { useGridDrag } from '@/overview/edit/useGridDrag';
import { GAP, useCardScale } from '@/overview/fit';
import { framesOf, heightOfAll, type CardFrame } from '@/overview/frames';
import { useOnScreen } from '@/overview/on-screen';
import { useSources } from '@/overview/queries';
import { colors } from '@/theme';
import { cellsOf } from '@axiboard/shared/overview/cells';
import { dropWidget, type Items } from '@axiboard/shared/overview/edit';
import type { EditStore } from '@axiboard/shared/overview/edit-store';
import type { CardFit } from '@axiboard/shared/overview/fit';
import { COLUMNS } from '@axiboard/shared/overview/layout';
import { sourcesOf } from '@axiboard/shared/overview/registry';
import { Empty, StartRow } from './controls';
import { EditSlot, type Shown } from './EditSlot';

// The grid of 12 columns of an Overview that is composed. While a widget is held the others are where they would be if it were
// let go, and it follows the finger; the page scrolls when it comes near an edge.

/** Room under the last widget while one is held, to put it there. */
const SPARE = 160;

const heightOf = (frames: readonly CardFrame[]): number => heightOfAll(frames) ?? 0;

type Grid = { items: Items; frames: readonly CardFrame[]; byId: ReadonlyMap<string, CardFrame> };

/** The frames of all the widgets, the ones this version does not have too. */
function useGrid(items: Items, width: number, fit: CardFit): Grid {
  return useMemo(() => {
    const frames = framesOf(cellsOf(items, 'grid'), width, fit);
    return { items, frames, byId: new Map(frames.map((frame) => [frame.id, frame])) };
  }, [items, width, fit]);
}

/** The widgets as they would be if what is held were let go now. */
const usePreview = (items: Items, held: Held | null): Items => useMemo(() => (held ? dropWidget(items, held.id, held.to) : items), [items, held]);

type BoardProps = Shown & {
  store: EditStore;
  /** The widgets as they are, and as they would be if what is held were let go now. */
  home: Grid;
  preview: Grid;
  held: Held | null;
  onScreen: ReadonlySet<string>;
  drag: GridDrag;
  /** The widget that was just added, if any. */
  added: string | null;
  onPick: (id: string) => void;
  /** Where it starts in what scrolls. */
  onTop: (top: number) => void;
};

function Board({ store, home, preview, held, onScreen, drag, added, onPick, onTop, ...shown }: BoardProps) {
  // One by its corner has its new size at once; one that is moved follows the finger from where it was, over the place it would have.
  const landing = held?.how === 'move' ? preview.byId.get(held.id) : undefined;
  const placed = new Map(preview.items.map((item) => [item.id, item]));
  const height = Math.max(heightOf(preview.frames), heightOf(home.frames)) + (held ? SPARE : 0);
  return (
    <View
      style={{ height }}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.height) onTop(layout.y);
      }}
    >
      {landing ? <View style={[styles.landing, { left: landing.left, top: landing.top, width: landing.width, height: landing.height }]} /> : null}
      {/* In one order while one is held: moved in the page, it would lose the finger. */}
      {home.items.map((item) => {
        const how = held?.id === item.id ? held.how : null;
        const frame = (how === 'move' ? home : preview).byId.get(item.id);
        return frame && <EditSlot key={item.id} {...shown} isOnScreen={onScreen.has(item.id)} item={placed.get(item.id) ?? item} frame={frame} how={how} isNew={added === item.id} drag={drag} store={store} onPick={onPick} />;
      })}
    </View>
  );
}

type EditGridProps = Pick<BoardProps, 'store' | 'project' | 'now' | 'added' | 'onPick'> & {
  items: Items;
  inView: boolean;
  /** The width inside the edges, in dp. */
  area: number;
  aim: Aim;
};

export function EditGrid({ store, items, project, inView, now, area, added, aim, onPick }: EditGridProps) {
  const { fit } = useCardScale();
  const [inside, setInside] = useState(area);
  const width = Math.min(area, inside);
  const scroll = useTabScroll(project.id, 'overview');
  const frame = useRef<ViewInstance>(null);
  const view = useRef(newViewport());
  const { drag, held } = useGridDrag({ store, pitch: { column: (width + GAP) / COLUMNS, row: fit.heightOf(2) - fit.heightOf(1) }, scroll: scroll.ref, frame, view });
  useSwipeHold(held !== null);

  const home = useGrid(items, width, fit);
  const preview = useGrid(usePreview(items, held), width, fit);
  const [onScreen, sight] = useOnScreen(preview.frames, fit);
  const names = useMemo(() => [...new Set([...onScreen].flatMap(sourcesOf))], [onScreen]);
  const sources = useSources(project.id, names, inView);
  const start = useRef(0);
  useKeepInSight(scroll.ref, view, aim, (id) => {
    const place = home.byId.get(id);
    return place?.top === undefined || place.height === undefined ? null : { top: start.current + place.top, height: place.height };
  });
  const onTop = (top: number) => {
    start.current = top;
    sight.started(top);
  };
  const onLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    scroll.onLayout(event);
    sight.sized(height);
    if (height) view.current.height = height;
  };
  const onContentSizeChange = (content: number, height: number) => {
    scroll.onContentSizeChange(content, height);
    view.current.content = height;
    if (content) setInside(content - 2 * GAP);
  };
  const onScroll = ({
    nativeEvent: {
      contentOffset: { y },
    },
  }: NativeSyntheticEvent<NativeScrollEvent>) => {
    view.current.offset = y;
    sight.scrolled(y);
  };
  const board = { store, home, preview, held, onScreen, drag, added, onPick, onTop, project, sources, now, sight };
  return (
    <View ref={frame} collapsable={false} style={styles.fill}>
      <ScrollView {...scroll} scrollEnabled={!held} onLayout={onLayout} onContentSizeChange={onContentSizeChange} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content}>
        <StartRow store={store} />
        <Board {...board} />
        {items.length ? null : <Empty />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: GAP },
  landing: { position: 'absolute', borderRadius: 10, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.accent, backgroundColor: 'rgba(128,136,255,0.12)' },
});
