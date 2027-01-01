// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of a split layout on screen, with their lines, which the mouse drags.
//
//   <PaneBoard tree={tree} front={front} maximized={false} pane={(session) => <…/>} onResize={save} />
//
// A pane is drawn under its session's id: what `pane` draws for a session stays as it is when the layout changes around
// it. A pane that is not on screen (another one is maximized) is taken down, not hidden.
import type { BoxRenderable } from '@opentui/core';
import { setTileRatio, tileIsSplit } from '@axiboard/shared/tile-layout';
import type { TileNode, TileRect } from '@axiboard/shared/tile-layout-types';
import { useRef, useState, type ReactNode } from 'react';
import { draggedRatio, paneRects, type Divider, type Size } from './pane-geometry';
import { useTheme } from './theme';

export interface PaneBoardProps {
  readonly tree: TileNode;
  /** The pane in front: with `maximized`, and with a tree of one pane, it is the only one drawn. */
  readonly front: string;
  readonly maximized: boolean;
  readonly pane: (session: string) => ReactNode;
  /** A line was dragged: the tree with its new share. */
  readonly onResize: (tree: TileNode | null) => void;
  /** What the cards leaf of a tree shows (the Session Overview's dock). */
  readonly cards?: ReactNode;
  /** The room the panes have, each time it is measured. */
  readonly onMeasure?: ((room: Size) => void) | undefined;
}

const FILL = { left: 0, top: 0, width: '100%', height: '100%' } as const;

type Place = { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | typeof FILL;

const placeOf = ({ x, y, width, height }: TileRect): Place => ({ left: x, top: y, width, height });

interface Places {
  readonly panes: { session: string; place: Place }[];
  readonly dividers: readonly Divider[];
  readonly cards: Place | null;
}

function placesOf({ tree, front, maximized }: PaneBoardProps, size: Size): Places {
  if (maximized || !tileIsSplit(tree)) return { panes: [{ session: front, place: FILL }], dividers: [], cards: null };
  const { panes, dividers, cards } = paneRects(tree, { x: 0, y: 0, ...size });
  return { panes: panes.map(({ session, rect }) => ({ session, place: placeOf(rect) })), dividers, cards: cards ? placeOf(cards) : null };
}

function Line({ divider, onDrag }: Readonly<{ divider: Divider; onDrag: (x: number, y: number) => void }>): ReactNode {
  const theme = useTheme();
  const { line, upright } = divider;
  return <box position="absolute" left={line.x} top={line.y} width={line.width} height={line.height} border={upright ? ['left'] : ['top']} borderColor={theme.border} onMouseDrag={(event) => onDrag(event.x, event.y)} />;
}

export function PaneBoard(props: PaneBoardProps): ReactNode {
  const { tree, pane, onResize } = props;
  const board = useRef<BoxRenderable>(null);
  // Measured also while one pane fills the board: a split then knows its room at once.
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const measure = (): void => {
    if (board.current) {
      setWidth(board.current.width);
      setHeight(board.current.height);
      props.onMeasure?.({ width: board.current.width, height: board.current.height });
    }
  };
  const drag = (divider: Divider, x: number, y: number): void => {
    if (board.current) onResize(setTileRatio(tree, divider.path, draggedRatio(divider, x - board.current.screenX, y - board.current.screenY)));
  };
  const { panes, dividers, cards } = placesOf(props, { width, height });
  return (
    <box ref={board} onSizeChange={measure} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {panes.map(({ session, place }) => (
        <box key={session} position="absolute" {...place} flexDirection="column" overflow="hidden">
          {pane(session)}
        </box>
      ))}
      {cards ? (
        <box position="absolute" {...cards} flexDirection="column" overflow="hidden">
          {props.cards}
        </box>
      ) : null}
      {dividers.map((divider) => (
        <Line key={`line ${divider.path.join('')}`} divider={divider} onDrag={(x, y) => drag(divider, x, y)} />
      ))}
    </box>
  );
}
