// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { useSwipeHold } from '@/components/project/SwipeTabs';
import { SessionActions } from '@/components/SessionActions';
import { setTileRatio, tileIds } from '@axiboard/shared/tile-layout';
import type { TileLayout, TileNode, TileRect, TileSide } from '@axiboard/shared/tile-layout-types';
import { sideOfKey } from './arrows';
import { dividersOf, paneRects, type PaneDivider } from './geometry';
import { usePaneKeys } from './keys';
import { SplitDivider } from './SplitDivider';
import { SplitPane, type PaneActions } from './SplitPane';
import { neighborPane, removePane, resizeSplit, splitPane, useSplitState, zoom } from './store';
import { useGonePanes, useSessionsById } from './useSessionsById';
import { useSplitMenu } from './useSplitMenu';

type Props = {
  scope: string;
  layout: TileLayout;
  /** The pane with the keyboard: the session of the page around. */
  focused: string;
  /** The page is to show another session of the split. */
  onShow: (id: string) => void;
  /** Whether the split is on screen: no terminal is live out of sight. */
  visible: boolean;
  findOpen?: boolean;
  onFindOpen?: (open: boolean) => void;
};

type Size = { width: number; height: number };

const placed = ({ x, y, width, height }: TileRect) => ({ position: 'absolute' as const, left: x, top: y, width, height });

/** Where each pane and divider goes, a maximized pane alone over the whole. */
function arrange(tree: TileNode, size: Size, zoomed: string | null): { rects: Map<string, TileRect>; dividers: PaneDivider[] } {
  const area = { x: 0, y: 0, ...size };
  if (zoomed && tileIds(tree).includes(zoomed)) return { rects: new Map([[zoomed, area]]), dividers: [] };
  return { rects: paneRects(tree, area), dividers: dividersOf(tree, area) };
}

/**
 * The split of a session's page, as on the desktop: its panes, each a session's live terminal under its header, and the
 * dividers between them. A click in a pane, or Cmd or Ctrl with Alt and an arrow, gives it the keyboard and the page.
 */
export function SplitView({ scope, layout, focused, onShow, visible, findOpen, onFindOpen }: Props) {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  // The divider being dragged, shown where the pointer is before it is kept.
  const [drag, setDrag] = useState<{ path: ('a' | 'b')[]; ratio: number } | null>(null);
  const zoomed = useSplitState((s) => s.zoomed);
  const sessions = useSessionsById();
  useGonePanes(scope, layout);
  // A sideways drag here moves a line: it must not turn the project's tabs.
  useSwipeHold(true);

  // The pane whose menu was asked for.
  const [menuFor, setMenuFor] = useState(focused);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useSplitMenu({ scope, sessionId: menuFor, onShow });
  const menuSession = menuOpen ? (sessions.get(menuFor) ?? null) : null;

  const move = (side: TileSide) => {
    const next = neighborPane(scope, focused, side);
    if (!next) return;
    zoom(null);
    onShow(next);
  };
  usePaneKeys(visible ? move : null);

  const actionsOf = (id: string): PaneActions => ({
    focus: () => {
      if (id !== focused) onShow(id);
    },
    menu: () => {
      setMenuFor(id);
      setMenuOpen(true);
    },
    zoom: () => {
      zoom(zoomed === id ? null : id);
      if (id !== focused) onShow(id);
    },
    close: () => {
      const next = removePane(scope, id);
      if (next && (id === focused || !tileIds(layout.tree).includes(focused))) onShow(next);
    },
    forked: (added) => {
      splitPane(scope, id, added);
      onShow(added);
    },
    move: (key) => {
      const side = sideOfKey(key);
      if (side) move(side);
    },
  });

  const tree = drag ? (setTileRatio(layout.tree, drag.path, drag.ratio) ?? layout.tree) : layout.tree;
  const { rects, dividers } = arrange(tree, size, zoomed);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };
  return (
    <View style={styles.area} onLayout={onLayout}>
      {size.width
        ? [...rects].map(([id, rect]) => (
            <View key={id} style={placed(rect)}>
              <SplitPane sessionId={id} session={sessions.get(id)} focused={id === focused} zoomed={id === zoomed} visible={visible} findOpen={findOpen} onFindOpen={onFindOpen} actions={actionsOf(id)} />
            </View>
          ))
        : null}
      {dividers.map((divider) => (
        <SplitDivider key={divider.path.join('') || 'root'} divider={divider} onDrag={(ratio) => setDrag(ratio === null ? null : { path: divider.path, ratio })} onSet={(ratio) => resizeSplit(scope, layout, divider.path, ratio)} />
      ))}
      {/* A terminal is a page of its own: while a line is dragged, this takes the pointer from it. */}
      {drag ? <View style={styles.cover} /> : null}
      <SessionActions session={menuSession} onClose={() => setMenuOpen(false)} extra={menu.options} />
      {menu.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden' },
  cover: { ...StyleSheet.absoluteFill },
});
